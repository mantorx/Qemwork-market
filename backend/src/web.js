import {adminRead,decision} from './admin.js';
import {uploads,sanitize} from './attachments.js';
import {z} from 'zod';
import nodemailer from 'nodemailer';
import {OAuth2Client} from 'google-auth-library';
import {randomBytes,createHash,createHmac,createCipheriv,createDecipheriv,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import sharp from 'sharp';

const env=process.env, hash=x=>createHash('sha256').update(x).digest();
const random=()=>randomBytes(32).toString('hex');
const derive=(pw,salt)=>promisify(scrypt)(pw,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024});
const text=max=>z.string().trim().min(1).max(max).regex(/^[^<>\x00-\x08\x0b-\x1f]+$/u);
const email=z.email().max(254).toLowerCase();
const name=text(60).regex(/^[\p{L}\p{M} .’'-]+$/u);
const phone=z.string().regex(/^\+?[0-9][0-9 ()-]{6,20}$/).refine(v=>/^\d{8,15}$/.test(v.replace(/\D/g,'')));
export const reasons=['Vente directe','Enchère','Publication','Paiement','Partenariat','Confidentialité','Signaler une fraude','Autre'];
const personal={first:name,last:name,phone:phone.optional(),reason:z.enum(reasons)};
export const contact=z.discriminatedUnion('channel',[
 z.strictObject({channel:z.literal('qemat'),reason:z.enum(['Assistance','Publicité']),email:email.optional(),message:text(1500),files:uploads}),
 z.strictObject({...personal,channel:z.literal('contact'),email,message:text(1500)}),
 z.strictObject({...personal,phone,channel:z.literal('callback'),area:text(100).optional()})
]);
const credentials=z.strictObject({email,password:z.string().min(12).max(128)});
const listing=z.strictObject({title:text(100),description:text(1200),category:text(50),city:text(60),
 condition:z.enum(['NEW','USED']),quantity:z.number().positive().max(1e8),unit:text(24),mode:z.enum(['DIRECT','AUCTION']),
 price:z.number().int().min(20).max(1e12),lat:z.number().min(1).max(14),lng:z.number().min(8).max(17),
 photo:z.string().max(2700000).regex(/^[A-Za-z0-9+/]+=*$/)});
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const one=async(db,sql,args)=>(await db.query(sql,args)).rows[0];
async function transaction(pool,fn){
 const db=await pool.connect();
 try{await db.query('BEGIN');const value=await fn(db);await db.query('COMMIT');return value}
 catch(e){await db.query('ROLLBACK');throw e}finally{db.release()}
}
export function vault(key){
 if(!/^[a-f0-9]{64}$/i.test(key||'')) throw Error('DATA_KEY invalide');
 const secret=Buffer.from(key,'hex');
 return {
  lookup:s=>createHmac('sha256',secret).update(s).digest(),
  seal(s){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',secret,iv);
   return Buffer.concat([iv,c.update(s,'utf8'),c.final(),c.getAuthTag()])},
  open(b){const c=createDecipheriv('aes-256-gcm',secret,b.subarray(0,12));c.setAuthTag(b.subarray(-16));
   return Buffer.concat([c.update(b.subarray(12,-16)),c.final()]).toString()}
 };
}
const buckets=new Map();
function limit(key,max){
 const now=Date.now();
 if(buckets.size>5000) for(const [k,v] of buckets) if(v.end<now) buckets.delete(k);
 let b=buckets.get(key);
 if(!b||b.end<now){b={count:0,end:now+600000};buckets.set(key,b)}
 if(++b.count>max) fail(429,'Trop de tentatives. Réessayez dans dix minutes.');
}
async function read(req,max){
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) fail(415,'JSON requis.');
 let size=0;const chunks=[];
 for await(const chunk of req){size+=chunk.length;if(size>max)fail(413,'Envoi trop volumineux.');chunks.push(chunk)}
 try{return JSON.parse(Buffer.concat(chunks).toString())}catch{fail(400,'JSON invalide.')}
}
export function web(pool){
 const {seal,lookup,open}=vault(env.DATA_KEY);
 const origin=new URL(env.APP_ORIGIN).origin;
 const google=env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET;
 const oauth=()=>new OAuth2Client(env.GOOGLE_CLIENT_ID,env.GOOGLE_CLIENT_SECRET,origin+'/auth/callback');
 const gmail=env.GMAIL_USER&&env.GMAIL_APP_PASSWORD;
 const smtp=gmail?nodemailer.createTransport({service:'gmail',auth:{user:env.GMAIL_USER,pass:env.GMAIL_APP_PASSWORD},connectionTimeout:5000,socketTimeout:8000}):env.SMTP_HOST&&env.SMTP_USER&&env.SMTP_PASS&&env.MAIL_FROM&&nodemailer.createTransport({
  host:env.SMTP_HOST,port:Number(env.SMTP_PORT||465),secure:Number(env.SMTP_PORT||465)===465,requireTLS:true,
  connectionTimeout:5000,greetingTimeout:5000,socketTimeout:8000,auth:{user:env.SMTP_USER,pass:env.SMTP_PASS}});
 async function create(db,address,passwordHash,sub,number){
  const {id}=await one(db,'INSERT INTO market.users DEFAULT VALUES RETURNING id');
  await db.query('INSERT INTO market_private.credentials VALUES ($1,$2,$3)',[id,passwordHash,sub]);
  await db.query(`INSERT INTO market_private.user_contacts(user_id,email_ciphertext,email_lookup_hmac,key_version,email_verified_at,phone_ciphertext,phone_lookup_hmac)
    VALUES($1,$2,$3,'1',CASE WHEN $4 THEN now() END,$5,$6)`,[id,seal(address),lookup(address),!!sub,number?seal(number):null,number?lookup(number):null]);
  return id;
 }
 return async(req,res,url,json)=>{
  const path=url.pathname,ip=req.socket.remoteAddress;
  const cookies=Object.fromEntries((req.headers.cookie||'').split('; ').map(v=>v.split('=')));
  const cookie=(name,value,ttl)=>name+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+ttl+(origin.startsWith('https:')?'; Secure':'');
  async function session(id){
   const token=random();
   await pool.query("INSERT INTO market_private.auth_sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '12 hours')",[id,hash(token)]);
   res.setHeader('Set-Cookie',[cookie('sid',token,43200),cookie('state','',0)]);
  }
  const redirect=location=>{res.writeHead(303,{Location:location});res.end()};
  try{
   if(req.method==='GET'&&path.startsWith('/auth/')){
    if(!google) fail(503,'Google non configuré.');
    limit(ip+'oauth',25);
    if(path==='/auth/google'){
     const state=random();res.setHeader('Set-Cookie',cookie('state',state,300));
     return redirect(oauth().generateAuthUrl({scope:['openid','email'],state}));
    }
    if(path!=='/auth/callback'||!cookies.state||cookies.state!==url.searchParams.get('state'))fail(403,'Session Google expirée.');
    const client=oauth();
    try{
     const {tokens}=await client.getToken(url.searchParams.get('code'));
     const profile=(await client.verifyIdToken({idToken:tokens.id_token,audience:env.GOOGLE_CLIENT_ID})).getPayload();
     if(!profile.email_verified||!profile.sub)throw Error();
     const found=await one(pool,'SELECT user_id FROM market_private.credentials WHERE google_sub=$1',[profile.sub]);
     const id=found?.user_id||await transaction(pool,db=>create(db,email.parse(profile.email),null,profile.sub));
     await session(id);return redirect('/');
    }catch{return redirect('/?auth=failed')}
   }
   if(req.method==='GET'&&path==='/api/locations'){
    return json(200,(await pool.query(`SELECT l.id,w.lat,w.lng,w.photo IS NOT NULL AS photo,a.id AS auction,a.ends_at,a.increment_xaf,
     COALESCE(b.top,a.starting_price_xaf) AS current_price,COALESCE(b.top+a.increment_xaf,a.starting_price_xaf) AS minimum
     FROM market.public_listings l JOIN market.web_lots w ON w.listing_id=l.id
     LEFT JOIN market.auctions a ON a.listing_id=l.id AND a.status='OPEN' AND now() BETWEEN a.starts_at AND a.ends_at
     LEFT JOIN LATERAL (SELECT max(amount_xaf) AS top FROM market.bids WHERE auction_id=a.id) b ON true
     WHERE l.mode='DIRECT' OR a.id IS NOT NULL`)).rows);
   }
   if(req.method==='GET'&&path.startsWith('/api/photo/')){
    const id=z.uuid().parse(path.slice(11));
    const row=await one(pool,'SELECT photo FROM market.web_lots JOIN market.public_listings ON id=listing_id WHERE id=$1',[id]);
    if(!row?.photo)fail(404,'Photo introuvable.');
    res.writeHead(200,{'Content-Type':'image/webp'});return res.end(row.photo);
   }
   const digest=hash(cookies.sid||'');
   const user=cookies.sid&&await one(pool,`SELECT u.id,c.email_ciphertext,c.phone_ciphertext,EXISTS(SELECT FROM market.user_roles WHERE user_id=u.id AND role='ADMIN') AS admin FROM market_private.auth_sessions s
     JOIN market.users u ON s.user_id=u.id JOIN market_private.user_contacts c ON c.user_id=u.id
     WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now() AND u.status='ACTIVE'`,[digest]);
   if(req.method==='GET'&&path==='/api/session')return json(200,{email:user?open(user.email_ciphertext):null,google:!!google,admin:!!user?.admin,reference:user?.id});
   if(path.startsWith('/api/admin')&&!user?.admin)return json(user?403:401,{error:'Accès réservé à l’administration.'});
   if(req.method==='GET'&&['/api/admin','/api/admin/photo','/api/admin/request','/api/banner','/api/banners'].includes(path))
    return await adminRead(pool,url,json,res,open);
   if(path==='/api/messages'&&req.method==='GET'){
    if(!user)fail(401,'Connexion requise.');
    const id=url.searchParams.get('id');
    if(id===null)return json(200,(await pool.query(`
     SELECT t.id,l.title,(t.buyer=$1) AS buying,max(m.sent_at) AS latest
     FROM market_private.threads t JOIN market.listings l ON l.id=t.listing
     JOIN market_private.messages m ON m.thread=t.id
     WHERE $1 IN(t.buyer,l.seller_id) GROUP BY t.id,l.title ORDER BY latest DESC`,[user.id])).rows);
    const rows=(await pool.query(`SELECT m.payload,m.sent_at,m.sender=$1 AS mine
     FROM market_private.messages m JOIN market_private.threads t ON t.id=m.thread
     JOIN market.listings l ON l.id=t.listing
     WHERE t.id=$2 AND $1 IN(t.buyer,l.seller_id) ORDER BY m.id DESC LIMIT 100`,[user.id,z.uuid().parse(id)])).rows;
    if(!rows.length)fail(404,'Conversation indisponible.');
    return json(200,rows.reverse().map(({payload,...rest})=>({...rest,body:open(payload)})));
   }
   if(req.method==='GET'&&path==='/api/activity'&&user)return json(200,(await pool.query(`
    SELECT title,status::text AS state,created_at FROM market.listings WHERE seller_id=$1
    UNION ALL SELECT l.title,'Offre : '||b.amount_xaf||' FCFA',b.accepted_at FROM market.bids b JOIN market.auctions a ON b.auction_id=a.id JOIN market.listings l ON a.listing_id=l.id WHERE b.bidder_id=$1
    ORDER BY created_at DESC LIMIT 50`,[user.id])).rows);
   if(req.method!=='POST')fail(404,'Route indisponible.');
   if(req.headers.origin!==origin)fail(403,'Origine non autorisée.');
   limit(ip+'write',50);
   if(path==='/api/contact')limit(ip+'contact',6);
   const data=await read(req,path==='/api/contact'?8020000:path==='/api/publish'&&user?2800000:10000);
   if(path==='/api/admin')return json(200,await transaction(pool,db=>decision(db,user,data,open)));
   if(path==='/api/contact'){
    const input=contact.parse(data);
    if(input.channel==='qemat'){
     if(user)input.email=open(user.email_ciphertext);
     if(!input.email)fail(400,'Une adresse de réponse est nécessaire.');
     if(/(?:\d[ -]*){13,19}|(?:mot de passe|code pin|otp)\s*[:=]/i.test(input.message))fail(400,'Retirez les données sensibles.');
     input.files=await sanitize(input.files);
    }
    const {id}=await one(pool,'INSERT INTO market_private.inquiries(payload,kind) VALUES($1,$2) RETURNING id',[seal(JSON.stringify(input)),input.reason==='Publicité'?'Publicité':'Assistance']);
    let mailed=false;
    if(input.email&&smtp){
     try{
      const info=await smtp.sendMail({from:gmail?env.GMAIL_USER:env.MAIL_FROM,to:input.email,subject:'QemWork Market — Demande reçue',
       text:'Merci de votre message. Notre équipe vous recontactera. Référence : '+id});
      mailed=info.accepted.length>0;
      if(mailed)await pool.query('UPDATE market_private.inquiries SET mailed_at=now() WHERE id=$1',[id]);
     }catch{console.warn('Accusé SMTP indisponible.')}
    }
    return json(201,{id,mailed});
   }
   if(path==='/api/register'||path==='/api/login'){
    limit(ip+'auth',12);
    const register=path.endsWith('register');
    const input=(register?credentials.extend({phone:phone.optional()}):credentials).parse(data);
    const address=input.email;
    limit(lookup(address).toString('hex'),8);
    let id;
    if(register){
     const salt=random(),encoded=salt+':'+(await derive(input.password,salt)).toString('hex');
     id=await transaction(pool,db=>create(db,address,encoded,null,input.phone?.replace(/[^+0-9]/g,'')));
    }else{
     const row=await one(pool,`SELECT c.user_id,password_hash FROM market_private.credentials c JOIN market_private.user_contacts USING(user_id)
       JOIN market.users u ON c.user_id=u.id WHERE email_lookup_hmac=$1 AND u.status='ACTIVE'`,[lookup(address)]);
     const [salt,h]=(row?.password_hash||random()+':'+random()+random()).split(':');
     if(!timingSafeEqual(await derive(input.password,salt),Buffer.from(h,'hex'))||!row?.password_hash)fail(401,'Identifiants incorrects.');
     id=row.user_id;
    }
    await session(id);return json(200,{ok:true});
   }
   if(!user)fail(401,'Connectez-vous pour continuer.');
   if(path==='/api/messages'){
    const message=z.union([z.strictObject({listing:z.uuid(),body:text(1200)}),z.strictObject({thread:z.uuid(),body:text(1200)})]).parse(data);
    if(/@|(?:\d[ .()+-]*){8}|https?:|www\./i.test(message.body))fail(400,'Ne partagez pas de coordonnées, de lien ni de code de paiement.');
    const thread=await transaction(pool,async db=>{
     let id=message.thread;
     if(message.listing){
      const params=[message.listing,user.id];
      const lot=await one(db,'SELECT id FROM market.public_listings WHERE id=$1 AND seller_id<>$2',params);
      if(!lot)fail(409,'Ce lot est indisponible ou vous appartient.');
      await db.query('INSERT INTO market_private.threads(listing,buyer) VALUES($1,$2) ON CONFLICT DO NOTHING',params);
      id=(await one(db,'SELECT id FROM market_private.threads WHERE listing=$1 AND buyer=$2',params)).id;
     }
     const saved=await one(db,`INSERT INTO market_private.messages(thread,sender,payload)
      SELECT t.id,$1,$3 FROM market_private.threads t JOIN market.listings l ON l.id=t.listing
      WHERE t.id=$2 AND $1 IN(t.buyer,l.seller_id) AND l.status NOT IN ('RETIRED','REJECTED') RETURNING id`,[user.id,id,seal(message.body)]);
     if(!saved)fail(404,'Conversation indisponible.');
     return id;
    });
    return json(201,{thread});
   }
   if(path==='/api/logout'){
    await pool.query('UPDATE market_private.auth_sessions SET revoked_at=now() WHERE token_hash=$1',[digest]);
    res.setHeader('Set-Cookie',cookie('sid','',0));return json(200,{ok:true});
   }
   if(path==='/api/publish'){
    limit(ip+'publish',8);
    const v=listing.parse(data);
    const image=sharp(Buffer.from(v.photo,'base64'),{limitInputPixels:24000000});
    const meta=await image.metadata().catch(()=>null);
    if(!['jpeg','png','webp'].includes(meta?.format))fail(400,'Image JPG, PNG ou WebP requise.');
    const photo=await image.resize({width:1400,withoutEnlargement:true}).webp({quality:78}).toBuffer();
    if(photo.length>1500000)fail(413,'Photo trop volumineuse.');
    const id=await transaction(pool,async db=>{
     const lot=await one(db,`INSERT INTO market.listings(seller_id,category_id,city_id,title,description,condition,quantity,unit,mode,direct_price_xaf,status)
      SELECT $1,c.id,t.id,$4,$5,$6,$7,$8,$9,$10,'REVIEW' FROM market.categories c CROSS JOIN market.cities t WHERE c.slug=$2 AND c.active AND t.name=$3 RETURNING id`,
      [user.id,v.category,v.city,v.title,v.description,v.condition,v.quantity,v.unit,v.mode,v.mode==='DIRECT'?v.price:null]);
     if(!lot)fail(400,'Ville ou catégorie invalide.');
     await db.query('INSERT INTO market.web_lots VALUES($1,$2,$3,$4,$5)',[lot.id,v.lat,v.lng,v.price,photo]);
     return lot.id;
    });
    return json(201,{id});
   }
   if(path==='/api/bid'){
    const v=z.strictObject({auction:z.uuid(),amount:z.number().int().positive().max(1e12),key:z.uuid(),accepted:z.literal(true)}).parse(data);
    await transaction(pool,async db=>{
     await db.query('INSERT INTO market.policy_acceptances(user_id,policy_id) SELECT $1,policy_id FROM market.auctions WHERE id=$2 ON CONFLICT DO NOTHING',[user.id,v.auction]);
     await db.query('SELECT market.place_bid($1,$2,$3,$4)',[v.auction,user.id,v.amount,v.key]);
    });
    return json(201,{ok:true});
   }
   fail(404,'Route inconnue.');
  }catch(e){
   if(e instanceof z.ZodError)return json(400,{error:'Vérifiez les champs et leur format.'});
   if(e.status&&e.status<600)return json(e.status,{error:e.message});
   if(['23505','P0001','P0002'].includes(e.code))return json(409,{error:'Opération refusée. Vérifiez le compte ou les conditions du lot.'});
   console.error('Erreur web',e.code||e.name);return json(500,{error:'Service temporairement indisponible.'});
  }
 };
}
