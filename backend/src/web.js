// Frontière métier : lire la session, valider le corps HTTP et appeler les opérations autorisées.
import { adminRead, decision } from './admin.js';
import { gallery, prepareImage, changeGallery } from './gallery.js';
import { phoneRoutes, smsProvider } from './phone.js';
import { contactQuote, paymentPolicy, requestPayment } from './payments.js';
import { uploads, sanitize } from './attachments.js';
import { z } from 'zod';
import nodemailer from 'nodemailer';
import { OAuth2Client } from 'google-auth-library';
import {
  randomBytes,
  randomInt,
  createHash,
  createHmac,
  createCipheriv,
  createDecipheriv,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { isIP } from 'node:net';

const env = process.env,
  hash = (x) => createHash('sha256').update(x).digest();
const random = () => randomBytes(32).toString('hex');
// OWASP A04 : scrypt produit une empreinte lente et salée ; il ne permet pas de déchiffrer le mot de passe.
// Borner aussi le nombre de calculs simultanés : les quotas IP ne bornent pas la mémoire globale.
const scryptAsync = promisify(scrypt);
let deriving = 0;
async function derive(pw, salt) {
  if (deriving >= 4) fail(429, 'Authentification occupée. Réessayez plus tard.');
  deriving++;
  try {
    return await scryptAsync(pw, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  } finally {
    deriving--;
  }
}
// Les limites de longueur réduisent les entrées incohérentes, sans remplacer le paramétrage SQL.
const text = (max) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^<>\x00-\x08\x0b-\x1f]+$/u);
const email = z.email().max(254).toLowerCase();
const name = text(60).regex(/^[\p{L}\p{M} .’'-]+$/u);
const phone = z
  .string()
  .regex(/^\+?[0-9][0-9 ()-]{6,20}$/)
  .refine((v) => /^\d{8,15}$/.test(v.replace(/\D/g, '')));
export const reasons = [
  'Vente directe',
  'Enchère',
  'Publication',
  'Paiement',
  'Partenariat',
  'Confidentialité',
  'Signaler une fraude',
  'Autre',
];
const personal = { first: name, last: name, phone: phone.optional(), reason: z.enum(reasons) };
// Le discriminant channel impose les champs permis pour chaque type de prise de contact.
export const contact = z.discriminatedUnion('channel', [
  z.strictObject({
    channel: z.literal('qemat'),
    reason: z.enum(['Assistance', 'Publicité']),
    email: email.optional(),
    message: text(1500),
    files: uploads,
  }),
  z.strictObject({ ...personal, channel: z.literal('contact'), email, message: text(1500) }),
  z.strictObject({
    ...personal,
    phone,
    channel: z.literal('callback'),
    area: text(100).optional(),
  }),
]);
// La même contrainte de longueur s’applique à l’inscription et à la connexion.
const credentials = z.strictObject({ email, password: z.string().min(12).max(128) });
// Le serveur borne quantité, montant et coordonnées ; ni vendeur ni statut ne sont acceptés dans le JSON.
const listing = z.strictObject({
  title: text(100),
  description: text(1200),
  category: text(50),
  city: text(60),
  condition: z.enum(['NEW', 'USED']),
  quantity: z.number().positive().max(1e8),
  unit: text(24),
  mode: z.enum(['DIRECT', 'AUCTION']),
  price: z.number().int().min(20).max(1e12),
  lat: z.number().min(1).max(14),
  lng: z.number().min(8).max(17),
  photo: z
    .string()
    .max(2700000)
    .regex(/^[A-Za-z0-9+/]+=*$/),
});
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const one = async (db, sql, args) => (await db.query(sql, args)).rows[0];
// OWASP A10 : BEGIN, écritures et COMMIT doivent utiliser la même connexion. ROLLBACK annule une opération incomplète.
async function transaction(pool, fn) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const value = await fn(db);
    await db.query('COMMIT');
    return value;
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    db.release();
  }
}
// OWASP A04 : les coordonnées doivent rester récupérables, contrairement aux mots de passe. La clé reste hors base.
export function vault(key) {
  if (!/^[a-f0-9]{64}$/i.test(key || '')) throw Error('DATA_KEY invalide');
  const secret = Buffer.from(key, 'hex');
  return {
    // L’empreinte HMAC permet une recherche exacte sans stocker l’adresse en clair.
    lookup: (s) => createHmac('sha256', secret).update(s).digest(),
    // OWASP A08 : conserver le vecteur aléatoire et le tag GCM avec le chiffré pour pouvoir vérifier son intégrité.
    seal(s) {
      const iv = randomBytes(12),
        c = createCipheriv('aes-256-gcm', secret, iv);
      return Buffer.concat([iv, c.update(s, 'utf8'), c.final(), c.getAuthTag()]);
    },
    // La vérification du tag doit réussir avant de restituer le contenu déchiffré.
    open(b) {
      const c = createDecipheriv('aes-256-gcm', secret, b.subarray(0, 12));
      c.setAuthTag(b.subarray(-16));
      return Buffer.concat([c.update(b.subarray(12, -16)), c.final()]).toString();
    },
  };
}
// OWASP A06 : les quotas limitent les abus sur cette instance ; plusieurs serveurs nécessitent un compteur partagé.
const buckets = new Map();
function limit(key, max) {
  const now = Date.now();
  if (buckets.size > 5000) for (const [k, v] of buckets) if (v.end < now) buckets.delete(k);
  let b = buckets.get(key);
  if (!b || b.end < now) {
    b = { count: 0, end: now + 600000 };
    buckets.set(key, b);
  }
  if (++b.count > max) fail(429, 'Trop de tentatives. Réessayez dans dix minutes.');
}
// Compter les octets reçus avant le décodage JSON, même sans Content-Length.
async function read(req, max) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
    fail(415, 'JSON requis.');
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) fail(413, 'Envoi trop volumineux.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    fail(400, 'JSON invalide.');
  }
}
export function web(pool, provider = smsProvider(env)) {
  const { seal, lookup, open } = vault(env.DATA_KEY);
  const verifyPhone = phoneRoutes({ provider, pool, limit, fail, lookup, seal, open });
  // Origine de confiance définie par configuration, pas déduite des en-têtes du demandeur.
  const configured = new URL(env.APP_ORIGIN);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(configured.hostname);
  if (
    configured.username ||
    configured.password ||
    !(configured.protocol === 'https:' || (local && configured.protocol === 'http:'))
  )
    throw Error('APP_ORIGIN exige HTTPS hors boucle locale.');
  const origin = configured.origin;
  // Activer Google uniquement si les paramètres OAuth sont fournis.
  const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET;
  const oauth = () =>
    new OAuth2Client(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, origin + '/auth/callback');
  const gmail = env.GMAIL_USER && env.GMAIL_APP_PASSWORD;
  // Configurer le transport ne prouve pas qu’un courriel a été livré.
  const smtp = gmail
    ? nodemailer.createTransport({
        service: 'gmail',
        auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD },
        connectionTimeout: 5000,
        socketTimeout: 8000,
      })
    : env.SMTP_HOST &&
      env.SMTP_USER &&
      env.SMTP_PASS &&
      env.MAIL_FROM &&
      nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: Number(env.SMTP_PORT || 465),
        secure: Number(env.SMTP_PORT || 465) === 465,
        requireTLS: true,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 8000,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      });
  // Ne jamais inclure les données de l’acheteur dans une alerte destinée au vendeur.
  async function deliver(to, subject, text) {
    try {
      const result = await smtp.sendMail({
        from: gmail ? env.GMAIL_USER : env.MAIL_FROM,
        to,
        subject,
        text,
      });
      return result.accepted?.length === 1;
    } catch {
      console.warn('Courriel transactionnel indisponible.');
      return false;
    }
  }
  async function issue(id, address, purpose) {
    const code = String(randomInt(10000000, 100000000));
    const result = await pool.query(
      `INSERT INTO market_private.email_codes(user_id,purpose,digest,expires_at)
      VALUES($1,$2,$3,now()+interval '10 minutes')
      ON CONFLICT(user_id,purpose) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at,attempts=0
      WHERE email_codes.expires_at <= now()+interval '9 minutes'`,
      [id, purpose, lookup([id, purpose, code].join(':'))],
    );
    if (!result.rowCount) return false;
    return deliver(
      address,
      purpose === 'reset'
        ? 'QemWork — Nouveau mot de passe'
        : 'QemWork — Confirmation de votre adresse',
      'Votre code QemWork : ' +
        code +
        '. Valable 10 minutes. Ne le communiquez à personne. Si vous n’avez pas demandé ce code, ignorez ce message.',
    );
  }
  // Créer le compte, ses identifiants et ses coordonnées dans la transaction fournie.
  async function create(db, address, passwordHash, sub, number) {
    const { id } = await one(db, 'INSERT INTO market.users DEFAULT VALUES RETURNING id');
    await db.query('INSERT INTO market_private.credentials VALUES ($1,$2,$3)', [
      id,
      passwordHash,
      sub,
    ]);
    await db.query(
      `INSERT INTO market_private.user_contacts(user_id,email_ciphertext,email_lookup_hmac,key_version,email_verified_at,phone_ciphertext,phone_lookup_hmac)
    VALUES($1,$2,$3,'1',CASE WHEN $4 THEN now() END,$5,$6)`,
      [
        id,
        seal(address),
        lookup(address),
        !!sub,
        number ? seal(number) : null,
        number ? lookup(number) : null,
      ],
    );
    return id;
  }
  return async (req, res, url, json) => {
    const path = url.pathname,
      // L’en-tête est réécrit par Caddy ; le serveur local ne lui fait jamais confiance.
      ip = env.CONTAINER_PROXY === 'caddy' && isIP(req.headers['x-qem-client'])
        ? req.headers['x-qem-client'] : req.socket.remoteAddress;
    const cookies = Object.fromEntries(
      (req.headers.cookie || '').split('; ').map((v) => v.split('=')),
    );
    // OWASP A07 : HttpOnly réduit l’exposition au JavaScript. Secure dépend de l’origine HTTPS configurée.
    const cookie = (name, value, ttl) =>
      name +
      '=' +
      value +
      '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
      ttl +
      (origin.startsWith('https:') ? '; Secure' : '');
    // Créer un jeton opaque temporaire et ne stocker en base que son empreinte.
    async function session(id) {
      const token = random();
      await pool.query(
        "INSERT INTO market_private.auth_sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '12 hours')",
        [id, hash(token)],
      );
      res.setHeader('Set-Cookie', [cookie('sid', token, 43200), cookie('state', '', 0)]);
    }
    const redirect = (location) => {
      res.writeHead(303, { Location: location });
      res.end();
    };
    try {
      if (req.method === 'GET' && path.startsWith('/auth/')) {
        if (!google) fail(503, 'Google non configuré.');
        limit(ip + 'oauth', 25);
        if (path === '/auth/google') {
          // Associer le retour Google au navigateur qui a initié cette demande.
          const state = random();
          res.setHeader('Set-Cookie', cookie('state', state, 300));
          return redirect(oauth().generateAuthUrl({ scope: ['openid', 'email'], state }));
        }
        if (
          path !== '/auth/callback' ||
          !cookies.state ||
          cookies.state !== url.searchParams.get('state')
        )
          fail(403, 'Session Google expirée.');
        // Consommer l’état même en cas de refus chez Google.
        res.setHeader('Set-Cookie', cookie('state', '', 0));
        if (!url.searchParams.get('code')) return redirect('/?auth=failed');
        const client = oauth();
        try {
          const { tokens } = await client.getToken(url.searchParams.get('code'));
          // OWASP A07 : valider le jeton pour ce client OAuth avant de lire l’identité vérifiée.
          const profile = (
            await client.verifyIdToken({ idToken: tokens.id_token, audience: env.GOOGLE_CLIENT_ID })
          ).getPayload();
          if (!profile.email_verified || !profile.sub) throw Error();
          // Le sujet Google identifie le compte ; une adresse similaire ne suffit pas pour fusionner les accès.
          const found = await one(
            pool,
            'SELECT c.user_id,u.status FROM market_private.credentials c JOIN market.users u ON u.id=c.user_id WHERE google_sub=$1',
            [profile.sub],
          );
          if (found && found.status !== 'ACTIVE') return redirect('/?auth=failed');
          const id =
            found?.user_id ||
            (await transaction(pool, (db) =>
              create(db, email.parse(profile.email), null, profile.sub),
            ));
          await session(id);
          return redirect('/');
        } catch {
          return redirect('/?auth=failed');
        }
      }
      // La carte ne doit montrer que les lots publics et les enchères actuellement ouvertes.
      if (req.method === 'GET' && ['/api/gallery', '/api/visual'].includes(path))
        return await gallery(pool, url, res, json);
      if (req.method === 'GET' && path === '/api/locations') {
        return json(
          200,
          (
            await pool.query(`SELECT l.id,w.lat,w.lng,w.photo IS NOT NULL AS photo,a.id AS auction,a.ends_at,a.increment_xaf,
     (l.direct_price_xaf*500+5000)/10000 AS estimated_fee,
     COALESCE(b.top,a.starting_price_xaf) AS current_price,COALESCE(b.top+a.increment_xaf,a.starting_price_xaf) AS minimum
     FROM market.public_listings l JOIN market.web_lots w ON w.listing_id=l.id
     LEFT JOIN market.auctions a ON a.listing_id=l.id AND a.status='OPEN' AND now() BETWEEN a.starts_at AND a.ends_at
     LEFT JOIN LATERAL (SELECT max(amount_xaf) AS top FROM market.bids WHERE auction_id=a.id) b ON true
     WHERE l.mode='DIRECT' OR a.id IS NOT NULL`)
          ).rows,
        );
      }
      if (req.method === 'GET' && path.startsWith('/api/photo/')) {
        const id = z.uuid().parse(path.slice(11));
        const row = await one(
          pool,
          'SELECT photo FROM market.web_lots JOIN market.public_listings ON id=listing_id WHERE id=$1',
          [id],
        );
        if (!row?.photo) fail(404, 'Photo introuvable.');
        res.writeHead(200, { 'Content-Type': 'image/webp' });
        return res.end(row.photo);
      }
      // Rechercher la session par empreinte puis vérifier révocation, expiration et état actif du compte.
      const digest = hash(cookies.sid || '');
      const user =
        cookies.sid &&
        (await one(
          pool,
          `SELECT u.id,c.email_verified_at,c.email_ciphertext,c.phone_verified_at,
          (SELECT count(*)::int FROM market.notifications n WHERE n.user_id=u.id AND channel='IN_APP'
            AND due_at<=now() AND read_at IS NULL AND state IN ('PENDING','DONE')) AS unread,
          EXISTS(SELECT FROM market.user_roles WHERE user_id=u.id AND role='ADMIN') AS admin FROM market_private.auth_sessions s
     JOIN market.users u ON s.user_id=u.id JOIN market_private.user_contacts c ON c.user_id=u.id
     WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now() AND u.status='ACTIVE'`,
          [digest],
        ));
      if (req.method === 'GET' && path === '/api/session')
        return json(200, {
          email: user ? open(user.email_ciphertext) : null,
          google: !!google,
          mail: !!smtp,
          verified: !!user?.email_verified_at,
          phoneVerified: !!user?.phone_verified_at,
          payments: paymentPolicy,
          sms: !!provider,
          admin: !!user?.admin,
          unread: user?.unread ?? 0,
          reference: user?.id,
        });
      if (req.method === 'GET' && ['/api/notifications', '/api/reports'].includes(path)) {
        if (!user) fail(401, 'Connexion requise.');
        const sql =
          path === '/api/notifications'
            ? `SELECT id,event_type,due_at,read_at FROM market.notifications WHERE user_id=$1
           AND channel='IN_APP' AND due_at<=now() AND state IN ('PENDING','DONE')
           ORDER BY (read_at IS NULL) DESC,due_at DESC LIMIT 50`
            : `SELECT r.id,l.title,r.reason_code,r.status,r.created_at FROM market.reports r
            JOIN market.listings l ON l.id=r.listing_id WHERE r.reporter_id=$1 ORDER BY r.created_at DESC LIMIT 50`;
        return json(200, (await pool.query(sql, [user.id])).rows);
      }
      if (req.method === 'GET' && path === '/api/payments/quote') {
        if (!user) fail(401, 'Connexion requise.');
        return json(200, await contactQuote(pool, user.id, url.searchParams.get('reservation')));
      }
      // Lecture seule : vérifier le lot à nouveau, sans bloquer le stock ni créer de devis contractuel.
      if (req.method === 'GET' && path === '/api/direct-summary') {
        if (!user) fail(401, 'Connexion requise.');
        const id = z.uuid().parse(url.searchParams.get('id'));
        const summary = await one(
          pool,
          `SELECT l.title,l.quantity,l.unit,l.version,
          l.direct_price_xaf AS price,(l.direct_price_xaf*500+5000)/10000 AS fee,
          l.direct_price_xaf+(l.direct_price_xaf*500+5000)/10000 AS total
          FROM market.public_listings l JOIN market.users u ON u.id=l.seller_id
          WHERE l.id=$1 AND l.mode='DIRECT' AND u.status='ACTIVE' AND l.seller_id<>$2`,
          [id, user.id],
        );
        if (!summary)
          fail(409, 'Ce lot n’est plus disponible à l’achat ou vous en êtes le vendeur.');
        return json(200, summary);
      }
      // OWASP A01 : le rôle vient de PostgreSQL, jamais du bouton affiché dans le navigateur.
      if (path.startsWith('/api/admin') && !user?.admin)
        return json(user ? 403 : 401, { error: 'Accès réservé à l’administration.' });
      if (req.method === 'GET' && path === '/api/admin/report') {
        const row = await one(
          pool,
          `SELECT r.details FROM market.reports r JOIN market.listings l ON l.id=r.listing_id
          WHERE r.id=$1 AND r.reporter_id<>$2 AND l.seller_id<>$2`,
          [z.uuid().parse(url.searchParams.get('id')), user.id],
        );
        if (!row) fail(404, 'Dossier indisponible.');
        return json(200, { details: row.details ? open(row.details) : 'Sans commentaire.' });
      }
      if (
        req.method === 'GET' &&
        [
          '/api/admin',
          '/api/admin/photo',
          '/api/admin/request',
          '/api/banner',
          '/api/banners',
        ].includes(path)
      )
        return await adminRead(pool, url, json, res, open);
      // OWASP A01 : même avec l’identifiant du fil, seuls vendeur et acheteur peuvent lire son contenu.
      if (path === '/api/messages' && req.method === 'GET') {
        if (!user) fail(401, 'Connexion requise.');
        const id = url.searchParams.get('id');
        if (id === null)
          return json(
            200,
            (
              await pool.query(
                `
     SELECT t.id,l.title,(t.buyer=$1) AS buying,max(m.sent_at) AS latest
     FROM market_private.threads t JOIN market.listings l ON l.id=t.listing
     JOIN market_private.messages m ON m.thread=t.id
     WHERE $1 IN(t.buyer,l.seller_id) GROUP BY t.id,l.title ORDER BY latest DESC`,
                [user.id],
              )
            ).rows,
          );
        const rows = (
          await pool.query(
            `SELECT m.payload,m.sent_at,m.sender=$1 AS mine
     FROM market_private.messages m JOIN market_private.threads t ON t.id=m.thread
     JOIN market.listings l ON l.id=t.listing
     WHERE t.id=$2 AND $1 IN(t.buyer,l.seller_id) ORDER BY m.id DESC LIMIT 100`,
            [user.id, z.uuid().parse(id)],
          )
        ).rows;
        if (!rows.length) fail(404, 'Conversation indisponible.');
        return json(
          200,
          rows.reverse().map(({ payload, ...rest }) => ({ ...rest, body: open(payload) })),
        );
      }
      // OWASP A01 : le rôle filtre les résultats, mais seul le cookie détermine le membre.
      if (req.method === 'GET' && path === '/api/portfolio') {
        if (!user) fail(401, 'Connexion requise.');
        const side = z.enum(['buy', 'sell']).parse(url.searchParams.get('side'));
        const { rows } = await pool.query(
          `
          WITH involved AS (
            SELECT id FROM market.listings WHERE seller_id=$1 AND $2='sell'
            UNION SELECT listing FROM market_private.threads WHERE buyer=$1 AND $2='buy'
            UNION SELECT a.listing_id FROM market.bids b JOIN market.auctions a ON a.id=b.auction_id
              WHERE b.bidder_id=$1 AND $2='buy'
            UNION SELECT listing_id FROM market.reservations WHERE buyer_id=$1 AND $2='buy'
          )
          SELECT l.id,l.title,l.mode,l.status,l.direct_price_xaf,l.quantity,l.unit,
            CASE WHEN l.seller_id=$1 THEN l.version END AS version,
            CASE WHEN l.seller_id=$1 THEN l.description END AS description,
            CASE WHEN l.seller_id=$1 THEN w.asking_price END AS asking_price,
            a.ends_at,a.status AS auction_state,
            b.best,b.mine,t.thread,t.discussions,r.state AS reservation,r.deadline_at,r.fee_xaf,
            CASE WHEN $2='buy' THEN r.id END AS reservation_id
          FROM involved i JOIN market.listings l ON l.id=i.id
          LEFT JOIN market.web_lots w ON w.listing_id=l.id
          LEFT JOIN LATERAL (
            SELECT id,ends_at,status FROM market.auctions WHERE listing_id=l.id
            ORDER BY starts_at DESC,id LIMIT 1
          ) a ON true
          LEFT JOIN LATERAL (
            SELECT max(amount_xaf) AS best,max(amount_xaf) FILTER(WHERE bidder_id=$1) AS mine,
              max(accepted_at) AS latest FROM market.bids WHERE auction_id=a.id
          ) b ON true
          LEFT JOIN LATERAL (
            SELECT count(DISTINCT h.id)::int AS discussions,max(h.id::text) AS thread,max(m.sent_at) AS latest
            FROM market_private.threads h JOIN market_private.messages m ON m.thread=h.id
            WHERE h.listing=l.id AND (h.buyer=$1 OR l.seller_id=$1)
          ) t ON true
          LEFT JOIN LATERAL (
            SELECT x.id,x.state,x.deadline_at,x.created_at,q.fee_xaf FROM market.reservations x
            JOIN market.fee_quotes q ON q.reservation_id=x.id
            WHERE x.listing_id=l.id AND $1 IN (x.buyer_id,x.seller_id)
            ORDER BY x.created_at DESC LIMIT 1
          ) r ON true
          ORDER BY greatest(l.created_at,b.latest,t.latest,r.created_at) DESC,l.id LIMIT 50
        `,
          [user.id, side],
        );
        return json(200, rows);
      }
      if (req.method === 'GET' && path === '/api/listing-history') {
        if (!user) fail(401, 'Connexion requise.');
        const id = z.uuid().parse(url.searchParams.get('id'));
        const { rows } = await pool.query(
          `SELECT e.version,e.status,e.quantity,e.unit,e.recorded_at
          FROM market_private.listing_events e JOIN market.listings l ON l.id=e.listing_id
          WHERE l.id=$1 AND l.seller_id=$2 ORDER BY e.id DESC LIMIT 50`,
          [id, user.id],
        );
        if (!rows.length) fail(404, 'Annonce introuvable.');
        return json(200, rows);
      }
      if (req.method === 'GET' && path === '/api/activity' && user)
        return json(
          200,
          (
            await pool.query(
              `
    SELECT title,status::text AS state,created_at FROM market.listings WHERE seller_id=$1
    UNION ALL SELECT l.title,'Offre : '||b.amount_xaf||' FCFA',b.accepted_at FROM market.bids b JOIN market.auctions a ON b.auction_id=a.id JOIN market.listings l ON a.listing_id=l.id WHERE b.bidder_id=$1
    ORDER BY created_at DESC LIMIT 50`,
              [user.id],
            )
          ).rows,
        );
      if (req.method !== 'POST') fail(404, 'Route indisponible.');
      // Refuser les écritures issues d’une autre origine avant de traiter leur contenu.
      if (req.headers.origin !== origin) fail(403, 'Origine non autorisée.');
      limit(ip + 'write', 50);
      if (path === '/api/contact') limit(ip + 'contact', 6);
      // Le budget de lecture tient compte des images encodées en base64, plus volumineuses que les octets d’origine.
      const data = await read(
        req,
        path === '/api/admin/gallery'
          ? 4010000
          : path === '/api/contact'
            ? 8020000
            : path === '/api/publish' && user
              ? 2800000
              : 10000,
      );
      if (path === '/api/admin/gallery') {
        limit('gallery:' + user.id, 30);
        const input = await prepareImage(data, fail);
        return json(200, await transaction(pool, (db) => changeGallery(db, user, input, fail)));
      }
      if (path === '/api/admin')
        return json(200, await transaction(pool, (db) => decision(db, user, data, open)));
      if (path === '/api/contact') {
        // Valider le type de demande avant de traiter les fichiers et de chiffrer le dossier.
        const input = contact.parse(data);
        if (input.channel === 'qemat') {
          if (user) input.email = open(user.email_ciphertext);
          if (!input.email) fail(400, 'Une adresse de réponse est nécessaire.');
          if (/(?:\d[ -]*){13,19}|(?:mot de passe|code pin|otp)\s*[:=]/i.test(input.message))
            fail(400, 'Retirez les données sensibles.');
          input.files = await sanitize(input.files);
        }
        // Enregistrer le dossier avant le courriel : une panne SMTP ne doit pas faire perdre la demande.
        const { id } = await one(
          pool,
          'INSERT INTO market_private.inquiries(payload,kind) VALUES($1,$2) RETURNING id',
          [seal(JSON.stringify(input)), input.reason === 'Publicité' ? 'Publicité' : 'Assistance'],
        );
        let mailed = false;
        if (input.email && smtp) {
          try {
            // Le booléen mailed décrit l’acceptation par le transport, pas la réception finale.
            const info = await smtp.sendMail({
              from: gmail ? env.GMAIL_USER : env.MAIL_FROM,
              to: input.email,
              subject: 'QemWork Market — Demande reçue',
              text: 'Merci de votre message. Notre équipe vous recontactera. Référence : ' + id,
            });
            mailed = info.accepted.length > 0;
            if (mailed)
              await pool.query('UPDATE market_private.inquiries SET mailed_at=now() WHERE id=$1', [
                id,
              ]);
          } catch {
            console.warn('Accusé SMTP indisponible.');
          }
        }
        return json(201, { id, mailed });
      }
      if (path === '/api/forgot' || path === '/api/resend') {
        if (!smtp) fail(503, 'Envoi de courriels indisponible.');
        limit(ip + 'mail', 8);
        if (path === '/api/resend') {
          z.strictObject({}).parse(data);
          if (!user || user.email_verified_at) fail(403, 'Confirmation indisponible.');
          if (!(await issue(user.id, open(user.email_ciphertext), 'verify')))
            fail(503, 'Envoi indisponible. Attendez une minute avant de réessayer.');
        } else {
          const address = z.strictObject({ email }).parse(data).email;
          limit('forgot' + lookup(address).toString('hex'), 4);
          // Même réponse et pas d’attente SMTP permettant de déduire l’existence du compte.
          const row = await one(
            pool,
            `SELECT c.user_id FROM market_private.credentials c
            JOIN market_private.user_contacts USING(user_id) JOIN market.users u ON u.id=c.user_id
            WHERE email_lookup_hmac=$1 AND password_hash IS NOT NULL AND u.status='ACTIVE'`,
            [lookup(address)],
          );
          if (row)
            void issue(row.user_id, address, 'reset').catch(() =>
              console.warn('Demande de récupération non traitée.'),
            );
        }
        return json(202, { ok: true });
      }
      if (path === '/api/verify' || path === '/api/reset') {
        limit(ip + 'code', 12);
        const reset = path === '/api/reset',
          purpose = reset ? 'reset' : 'verify';
        if (!reset && !user) fail(401, 'Connexion requise.');
        const code = z.string().regex(/^[0-9]{8}$/);
        const input = (reset ? credentials.extend({ code }) : z.strictObject({ code })).parse(data);
        const address = reset ? input.email : open(user.email_ciphertext);
        const ok = await transaction(pool, async (db) => {
          // Le verrou empêche deux validations simultanées ; les échecs sont comptés même sans succès.
          const row = await one(
            db,
            `SELECT e.user_id,e.digest FROM market_private.email_codes e
            JOIN market_private.user_contacts c USING(user_id) JOIN market.users u ON u.id=e.user_id
            WHERE c.email_lookup_hmac=$1 AND e.purpose=$2 AND e.expires_at>now() AND e.attempts<5
            AND u.status='ACTIVE' FOR UPDATE OF e`,
            [lookup(address), purpose],
          );
          if (!row || (!reset && row.user_id !== user.id)) return false;
          const id = row.user_id;
          if (!timingSafeEqual(row.digest, lookup([id, purpose, input.code].join(':')))) {
            await db.query(
              'UPDATE market_private.email_codes SET attempts=attempts+1 WHERE user_id=$1 AND purpose=$2',
              [id, purpose],
            );
            return false;
          }
          if (reset) {
            const salt = random(),
              encoded = salt + ':' + (await derive(input.password, salt)).toString('hex');
            await db.query(
              'UPDATE market_private.credentials SET password_hash=$2 WHERE user_id=$1 AND password_hash IS NOT NULL',
              [id, encoded],
            );
            await db.query(
              'UPDATE market_private.auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
              [id],
            );
          }
          await db.query(
            'UPDATE market_private.user_contacts SET email_verified_at=coalesce(email_verified_at,now()) WHERE user_id=$1',
            [id],
          );
          await db.query('DELETE FROM market_private.email_codes WHERE user_id=$1 AND purpose=$2', [
            id,
            purpose,
          ]);
          return true;
        });
        if (!ok) fail(400, 'Code incorrect ou expiré.');
        return json(200, { ok: true });
      }
      if (path === '/api/register' || path === '/api/login') {
        limit(ip + 'auth', 12);
        const register = path.endsWith('register');
        const input = (
          register ? credentials.extend({ phone: phone.optional() }) : credentials
        ).parse(data);
        const address = input.email;
        limit(lookup(address).toString('hex'), 8);
        let id;
        if (register) {
          // Une valeur aléatoire propre à chaque compte empêche deux mots de passe identiques de partager leur empreinte.
          const salt = random(),
            encoded = salt + ':' + (await derive(input.password, salt)).toString('hex');
          id = await transaction(pool, (db) =>
            create(db, address, encoded, null, input.phone?.replace(/[^+0-9]/g, '')),
          );
        } else {
          const row = await one(
            pool,
            `SELECT c.user_id,password_hash FROM market_private.credentials c JOIN market_private.user_contacts USING(user_id)
       JOIN market.users u ON c.user_id=u.id WHERE email_lookup_hmac=$1 AND u.status='ACTIVE'`,
            [lookup(address)],
          );
          // Même en cas de compte absent, effectuer le calcul et renvoyer un refus générique.
          const [salt, h] = (row?.password_hash || random() + ':' + random() + random()).split(':');
          if (
            !timingSafeEqual(await derive(input.password, salt), Buffer.from(h, 'hex')) ||
            !row?.password_hash
          )
            fail(401, 'Identifiants incorrects.');
          id = row.user_id;
        }
        await session(id);
        const mailed =
          register && !!smtp && (await issue(id, address, 'verify').catch(() => false));
        return json(200, { ok: true, mailed });
      }
      if (!user) fail(401, 'Connectez-vous pour continuer.');
      if (path === '/api/notifications/read') {
        const { ids } = z.strictObject({ ids: z.array(z.uuid()).min(1).max(50) }).parse(data);
        await pool.query(
          `UPDATE market.notifications SET read_at=now() WHERE user_id=$1 AND id=ANY($2::uuid[])
          AND channel='IN_APP' AND due_at<=now() AND read_at IS NULL AND state IN ('PENDING','DONE')`,
          [user.id, ids],
        );
        return json(200, { ok: true });
      }
      if (path === '/api/reports') {
        limit('reports:' + user.id, 5);
        const v = z
          .strictObject({
            listing: z.uuid(),
            reason: z.enum(['Fraude', 'Annonce trompeuse', 'Produit dangereux', 'Litige', 'Autre']),
            details: text(1200),
          })
          .parse(data);
        await transaction(pool, async (db) => {
          // Une plainte privée sur un lot retiré exige un lien réel avec le lot.
          const target = await one(
            db,
            `SELECT id FROM market.listings l WHERE id=$1 AND (
            (status='PUBLISHED' AND seller_id<>$2) OR EXISTS(SELECT FROM market_private.threads t
              WHERE t.listing=l.id AND $2 IN(t.buyer,l.seller_id)) OR EXISTS(SELECT FROM market.reservations r
              WHERE r.listing_id=l.id AND $2 IN(r.buyer_id,r.seller_id))) FOR UPDATE`,
            [v.listing, user.id],
          );
          if (!target) fail(404, 'Lot indisponible.');
          if (
            await one(
              db,
              "SELECT id FROM market.reports WHERE listing_id=$1 AND reporter_id=$2 AND status IN ('OPEN','IN_REVIEW')",
              [v.listing, user.id],
            )
          )
            fail(409, 'Un dossier est déjà ouvert pour ce lot.');
          await db.query(
            'INSERT INTO market.reports(listing_id,reporter_id,reason_code,details) VALUES($1,$2,$3,$4)',
            [v.listing, user.id, v.reason, seal(v.details)],
          );
        });
        return json(201, { ok: true });
      }
      if (path === '/api/payments/attempts') {
        limit(ip + 'payment', 8);
        return json(201, await requestPayment(pool, user.id, data));
      }
      if (path === '/api/phone/start' || path === '/api/phone/check')
        return json(200, await verifyPhone(path, data, user, digest, ip));
      if (path === '/api/messages') {
        const message = z
          .union([
            z.strictObject({ listing: z.uuid(), body: text(1200) }),
            z.strictObject({ thread: z.uuid(), body: text(1200) }),
          ])
          .parse(data);
        if (/@|(?:\d[ .()+-]*){8}|https?:|www\./i.test(message.body))
          fail(400, 'Ne partagez pas de coordonnées, de lien ni de code de paiement.');
        // Créer ou retrouver le fil et enregistrer le premier message de manière atomique.
        const thread = await transaction(pool, async (db) => {
          let id = message.thread;
          if (message.listing) {
            const params = [message.listing, user.id];
            const lot = await one(
              db,
              'SELECT id FROM market.public_listings WHERE id=$1 AND seller_id<>$2',
              params,
            );
            if (!lot) fail(409, 'Ce lot est indisponible ou vous appartient.');
            await db.query(
              'INSERT INTO market_private.threads(listing,buyer) VALUES($1,$2) ON CONFLICT DO NOTHING',
              params,
            );
            id = (
              await one(
                db,
                'SELECT id FROM market_private.threads WHERE listing=$1 AND buyer=$2',
                params,
              )
            ).id;
          }
          // Le filtre de participation protège aussi les écritures dans un fil existant.
          const saved = await one(
            db,
            `INSERT INTO market_private.messages(thread,sender,payload)
      SELECT t.id,$1,$3 FROM market_private.threads t JOIN market.listings l ON l.id=t.listing
      WHERE t.id=$2 AND $1 IN(t.buyer,l.seller_id) AND l.status NOT IN ('RETIRED','REJECTED') RETURNING id`,
            [user.id, id, seal(message.body)],
          );
          if (!saved) fail(404, 'Conversation indisponible.');
          return id;
        });
        return json(201, { thread });
      }
      // Révoquer côté serveur ; effacer le cookie seul ne suffirait pas.
      if (path === '/api/logout') {
        await pool.query(
          'UPDATE market_private.auth_sessions SET revoked_at=now() WHERE token_hash=$1',
          [digest],
        );
        res.setHeader('Set-Cookie', cookie('sid', '', 0));
        return json(200, { ok: true });
      }
      // Parcours vendeur : valider, convertir la photo et enregistrer un lot en attente de modération.
      if (path === '/api/manage-listing') {
        const base = {
          id: z.uuid(),
          version: z.number().int().positive(),
          status: z.enum(['PUBLISHED', 'REVIEW', 'REJECTED', 'RETIRED']),
        };
        const v = z
          .discriminatedUnion('action', [
            z.strictObject({ ...base, action: z.literal('retire') }),
            listing
              .pick({ title: true, description: true, unit: true, price: true, quantity: true })
              .extend({
                ...base,
                action: z.literal('edit'),
                quantity: listing.shape.quantity.multipleOf(0.001),
              }),
          ])
          .parse(data);
        await transaction(pool, async (db) => {
          // Même verrou que place_bid et reserve_direct. Relire les offres après son acquisition.
          const lot = await one(
            db,
            `SELECT l.status,l.version,l.mode FROM market.listings l
            JOIN market.web_lots w ON w.listing_id=l.id WHERE l.id=$1 AND l.seller_id=$2 FOR UPDATE OF l`,
            [v.id, user.id],
          );
          if (!lot) fail(404, 'Annonce introuvable.');
          if (
            lot.status !== v.status ||
            lot.version !== v.version ||
            (lot.status === 'RETIRED' && v.action === 'retire')
          )
            fail(409, 'Annonce modifiée ou indisponible. Actualisez vos ventes.');
          if (lot.mode === 'AUCTION') {
            if (
              await one(
                db,
                `SELECT 1 FROM market.auctions a JOIN market.bids b ON b.auction_id=a.id
              WHERE a.listing_id=$1 AND a.status IN ('OPEN','SCHEDULED','WINNER_RESERVED','FEE_PAID') LIMIT 1`,
                [v.id],
              )
            )
              fail(409, 'Une offre engage déjà ce lot.');
            await db.query(
              "UPDATE market.auctions SET status='CANCELLED' WHERE listing_id=$1 AND status IN ('OPEN','SCHEDULED')",
              [v.id],
            );
          }
          if (v.action === 'retire') {
            await db.query(
              "UPDATE market.listings SET status='RETIRED',version=version+1,updated_at=now() WHERE id=$1",
              [v.id],
            );
          } else {
            // Le prix de départ d’une enchère vit uniquement dans web_lots.
            await db.query('UPDATE market.web_lots SET asking_price=$2 WHERE listing_id=$1', [
              v.id,
              v.price,
            ]);
            await db.query(
              `UPDATE market.listings SET title=$2,description=$3,quantity=$4,unit=$5,
              direct_price_xaf=CASE WHEN mode='DIRECT' THEN $6::bigint END,
              status='REVIEW',published_at=NULL,version=version+1,updated_at=now() WHERE id=$1`,
              [v.id, v.title, v.description, v.quantity, v.unit, v.price],
            );
          }
        });
        return json(200, { ok: true });
      }
      if (path === '/api/publish') {
        limit(ip + 'publish', 8);
        const v = listing.parse(data);
        const image = sharp(Buffer.from(v.photo, 'base64'), { limitInputPixels: 24000000 });
        // Vérifier le format décodé et non la seule extension du fichier.
        const meta = await image.metadata().catch(() => null);
        if (!['jpeg', 'png', 'webp'].includes(meta?.format) || meta.pages > 1)
          fail(400, 'Image JPG, PNG ou WebP requise.');
        const photo = await image
          .resize({ width: 1400, withoutEnlargement: true })
          .webp({ quality: 78 })
          .toBuffer();
        if (photo.length > 1500000) fail(413, 'Photo trop volumineuse.');
        const id = await transaction(pool, async (db) => {
          // OWASP A05 : les champs passent par les paramètres pg. Le vendeur provient de la session.
          const lot = await one(
            db,
            `INSERT INTO market.listings(seller_id,category_id,city_id,title,description,condition,quantity,unit,mode,direct_price_xaf,status)
      SELECT $1,c.id,t.id,$4,$5,$6,$7,$8,$9,$10,'REVIEW' FROM market.categories c CROSS JOIN market.cities t WHERE c.slug=$2 AND c.active AND t.name=$3 RETURNING id`,
            [
              user.id,
              v.category,
              v.city,
              v.title,
              v.description,
              v.condition,
              v.quantity,
              v.unit,
              v.mode,
              v.mode === 'DIRECT' ? v.price : null,
            ],
          );
          if (!lot) fail(400, 'Ville ou catégorie invalide.');
          await db.query('INSERT INTO market.web_lots VALUES($1,$2,$3,$4,$5)', [
            lot.id,
            v.lat,
            v.lng,
            v.price,
            photo,
          ]);
          return lot.id;
        });
        return json(201, { id });
      }
      // OWASP A06 : accepter les règles et soumettre l’offre ensemble ; la fonction SQL vérifie le minimum sous verrou.
      if (path === '/api/bid') {
        const v = z
          .strictObject({
            auction: z.uuid(),
            amount: z.number().int().positive().max(1e12),
            key: z.uuid(),
            accepted: z.literal(true),
          })
          .parse(data);
        const recipient = await transaction(pool, async (db) => {
          // Même ordre de verrouillage que place_bid. Un rejeu ne déclenche pas une seconde alerte.
          const seller =
            smtp &&
            (await one(
              db,
              `SELECT c.email_ciphertext FROM market.listings l JOIN market.auctions a ON a.listing_id=l.id
            JOIN market_private.user_contacts c ON c.user_id=l.seller_id WHERE a.id=$1 AND c.email_verified_at IS NOT NULL FOR UPDATE OF l`,
              [v.auction],
            ));
          const replay =
            seller &&
            (await one(
              db,
              'SELECT id FROM market.bids WHERE auction_id=$1 AND bidder_id=$2 AND request_key=$3',
              [v.auction, user.id, v.key],
            ));
          await db.query(
            'INSERT INTO market.policy_acceptances(user_id,policy_id) SELECT $1,policy_id FROM market.auctions WHERE id=$2 ON CONFLICT DO NOTHING',
            [user.id, v.auction],
          );
          await db.query('SELECT market.place_bid($1,$2,$3,$4)', [
            v.auction,
            user.id,
            v.amount,
            v.key,
          ]);
          return !replay && seller?.email_ciphertext;
        });
        // Après COMMIT seulement : une panne SMTP ne doit pas annuler une offre acceptée.
        if (recipient)
          void Promise.resolve()
            .then(() =>
              deliver(
                open(recipient),
                'QemWork — Nouvelle offre',
                'Une nouvelle offre a été enregistrée sur votre enchère. Consultez vos annonces sur QemWork.',
              ),
            )
            .catch(() => console.warn('Alerte non transmise.'));
        return json(201, { ok: true });
      }
      fail(404, 'Route inconnue.');
    } catch (e) {
      // OWASP A10 : distinguer saisie invalide, conflit métier et panne interne sans divulguer la pile.
      if (e instanceof z.ZodError)
        return json(400, { error: 'Vérifiez les champs et leur format.' });
      if (e.status && e.status < 600) return json(e.status, { error: e.message });
      if (['23505', 'P0001', 'P0002'].includes(e.code))
        return json(409, {
          error: 'Opération refusée. Vérifiez le compte ou les conditions du lot.',
        });
      console.error('Erreur web', e.code || e.name);
      return json(500, { error: 'Service temporairement indisponible.' });
    }
  };
}
