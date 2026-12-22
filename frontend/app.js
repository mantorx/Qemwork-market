const $ = selector => document.querySelector(selector);
const icons = {
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6',
  pin:'M20 10q0 5-8 12Q4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  heart:'M12 21 3 12C-2 5 7 0 12 6 17 0 26 5 21 12Z',
  plus:'M12 3v18M3 12h18',arrow:'M3 12h18m-7-7 7 7-7 7',
  user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  bell:'M3 18h18l-2-4v-4a7 7 0 0 0-14 0v4ZM10 21h4M12 3V1',
  home:'M2 11 12 2l10 9M5 9v12h5v-7h4v7h5V9',
  grid:'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  materiaux:'M2 7 12 2l10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
  outillage:'M14 4a6 6 0 0 0-2 7L3 19l2 3 9-9a6 6 0 0 0 8-7l-4 4-4-3 3-4Z',
  equipements:'M2 17h2m4 0h8m4 0h2v-6l-4-5h-4v10M2 16V4h12M8 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0M20 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0'
};
function el(tag,text='',cls=''){
  const n=document.createElement(tag); n.className=cls; n.textContent=text; return n;
}
function icon(name){
  const n=el('i');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',icons[name] || icons.grid);
  for(const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.9,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':true})) svg.setAttribute(key,value);
  svg.append(path); n.append(svg); return n;
}
document.querySelectorAll('[data-icon]').forEach(n=>n.replaceWith(icon(n.dataset.icon)));
function button(text,click,cls=''){
  const b=el('button',text,cls); b.type='button'; b.onclick=click; return b;
}
const money=n=>Number(n).toLocaleString('fr-FR')+' FCFA';
const normalize=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const dialog=$('dialog'), body=$('#body'), query=$('#query'), city=$('#city'), mode=$('#mode'), order=$('#order');
let lots=[], categories=[], category='', page=1, demo=false, ready=false;
const keys=['favorites','seen','following','events','drafts','offers','access','alias'];
let local;
function restore(){
  try {local=JSON.parse(localStorage.getItem('market-v1-'+demo))} catch {}
  local ||= {};
  for(const key of keys) local[key] ??= key==='alias'?'Visiteur':[];
}
function save(){
  try {localStorage.setItem('market-v1-'+demo,JSON.stringify(local))}
  catch {$('#status').textContent='Stockage local indisponible : modifications temporaires.'}
}
function toggle(list,key){
  const i=list.indexOf(key);
  if(i<0) list.push(key); else list.splice(i,1);
  save();
}
function modal(title,...nodes){
  $('#title').textContent=title;
  body.replaceChildren(...nodes.map(n=>typeof n==='string'?el('p',n):n));
  if(!dialog.open) dialog.showModal();
  dialog.scrollTop=0; $('#close').focus();
}
$('#close').onclick=()=>dialog.close();
dialog.onclick=e=>{if(e.target===dialog){
  const r=dialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) dialog.close();
}};
const samples=['Lot de parpaings creux','Perforateur professionnel','Bétonnière de chantier','Tuiles en terre cuite'];
const keyOf=l=>demo&&samples.includes(l.title)?samples.indexOf(l.title).toString():l.id;
const auction=l=>l.mode==='AUCTION';
const price=l=>local.offers.find(o=>o.id===keyOf(l))?.amount ?? l.price_xaf;
const amount=l=>price(l)==null?'Prix non communiqué':money(price(l));
const condition=l=>l.condition==='NEW'?'Neuf':'Occasion';
function photo(l){
  const i=demo?samples.indexOf(l.title):-1;
  const n=el('div',i<0?'Photo indisponible':'','photo'+(i<0?'':' pic'+i));
  n.append(el('span',auction(l)?'Enchère':'Direct','badge'+(auction(l)?' auction':'')));
  return n;
}
function card(l){
  const n=el('article'), info=el('div','','info'), id=keyOf(l);
  const heart=button('',()=>{toggle(local.favorites,id); update(); render(); if($('#title').textContent==='Favoris'&&dialog.open) actions.favorites()},'heart');
  function update(){
    heart.setAttribute('aria-label','Favori : '+l.title);
    heart.setAttribute('aria-pressed',local.favorites.includes(id));
  }
  update(); heart.append(icon('heart'));
  const meta=el('small',l.city+' · '+condition(l)); meta.prepend(icon('pin'));
  info.append(meta,button(l.title,()=>details(l)),el('small',l.quantity+' '+l.unit+(auction(l)?' · Offre en cours':'')),el('strong',amount(l)));
  n.append(photo(l),heart,info); return n;
}
function render(){
  if(!ready) return;
  const items=lots.filter(l=>(!category||l.category===category)&&(!city.value||city.value===l.city)&&(!mode.value||mode.value===l.mode)&&normalize([l.title,l.description,l.city,l.category_label].join(' ')).includes(normalize(query.value.trim())));
  if(order.value==='oldest') items.reverse();
  if(['high','low'].includes(order.value)) items.sort((a,b)=>(price(a)-price(b))*(order.value==='low'?1:-1));
  $('#cards').replaceChildren(...items.slice((page-1)*12,page*12).map(card));
  $('#status').replaceChildren();
  if(!items.length) $('#status').append('Aucune annonce ne correspond à ces filtres.',button('Réinitialiser',actions.home,'primary'));
  $('#pages').replaceChildren();
  if(items.length>12){
    const step=d=>{page+=d;render();$('#categories').scrollIntoView()};
    const back=button('Précédent',()=>step(-1)), next=button('Suivant',()=>step(1));
    back.disabled=page===1; next.disabled=page*12>=items.length;
    $('#pages').append(back,page+' / '+Math.ceil(items.length/12),next);
  }
  for(const b of $('#categories').children) b.setAttribute('aria-pressed',b.value===category);
}
function filter(){page=1;render()}
query.oninput=filter; city.onchange=mode.onchange=order.onchange=filter;
async function get(path){
  const r=await fetch('/api/'+path,{signal:AbortSignal.timeout(15000)});
  if(!r.ok) throw Error(); return r.json();
}
async function load(){
  ready=false; $('#status').textContent='Chargement des annonces…';
  try{
    const [cats,first]=await Promise.all([get('categories'),get('listings?page=1')]);
    categories=cats.items; demo=first.demo===true; lots=first.items;
    let result=first;
    while(result.has_more){
      result=await get('listings?page='+(result.page+1));
      lots.push(...result.items);
    }
    restore();
    if(demo) lots.push({title:samples[3],city:'Douala',category:'materiaux',category_label:'Matériaux',mode:'AUCTION',condition:'NEW',quantity:250,unit:'pièces',price_xaf:95000,description:'Lot de tuiles en terre cuite. Retrait sur place. Enchère fictive pour tester le parcours.'});
    $('#demo').hidden=!demo;
    $('#categories').replaceChildren(...[{slug:'',label:'Tout'},...categories].map(c=>{
      const b=button(c.label,()=>{category=c.slug; filter()}); b.value=c.slug; b.prepend(icon(c.slug)); return b;
    }));
    city.replaceChildren(new Option('Toutes les villes',''),...[...new Set(lots.map(l=>l.city))].sort().map(v=>new Option(v,v)));
    ready=true;filter();
  } catch {$('#status').replaceChildren('Catalogue indisponible.',button('Réessayer',load,'primary'))}
}
function log(message){
  local.events.unshift(new Date().toLocaleString('fr-FR')+' · '+message);save();
}
function collection(title,items){
  const grid=el('div','','mini'); grid.append(...items.map(card));
  modal(title,items.length?grid:'Aucune annonce pour le moment.',button('Découvrir les lots',()=>dialog.close(),'primary'));
}
function details(l){
  const id=keyOf(l);
  local.seen=[id,...local.seen.filter(x=>x!==id)].slice(0,30);save();
  const follow=button(local.following.includes(l.category)?'Ne plus suivre cette catégorie':'Suivre : '+l.category_label,()=>{toggle(local.following,l.category);details(l)});
  modal(l.title,photo(l),el('strong',amount(l)),l.city+' · '+condition(l)+' · '+l.quantity+' '+l.unit,l.description,
    ...(l.published_at?['Publié le '+new Date(l.published_at).toLocaleDateString('fr-CM',{timeZone:'Africa/Douala'})]:[]),
    ...(demo?[el('small','Démo · Illustration fictive. Aucun paiement ni engagement réel.','muted'),
      local.access.includes(id)?button('Reçu et retrait',()=>receipt(l),'primary'):auction(l)?button('Faire une offre',()=>bid(l),'primary'):button('Débloquer le contact',()=>checkout(l),'primary')]:['Catalogue en lecture seule.']),
    follow,button('Signaler cette annonce',()=>support(l.title)));
}
function field(label,type='text',value=''){
  const box=el('label',label), input=el('input'); input.type=type; input.required=true;
  if(type==='number'){input.min=1;input.max=1000000000}
  if(type==='text') input.maxLength=120;
  input.value=value;box.append(input);return box;
}
function choice(label,values){
  const box=el('label',label), select=el('select');
  for(const v of values) select.add(new Option(v,v));
  box.append(select);return box;
}
function form(fields,submit,handle){
  const f=el('form'), b=el('button',submit,'primary');
  f.append(...fields,b);f.onsubmit=e=>{e.preventDefault();handle(...fields.map(n=>n.lastChild.value))};return f;
}
const fee=n=>money(Math.round(Number(n)/20));
function online(){
  if(navigator.onLine) return true;
  modal('Hors connexion','Offres et paiements indisponibles. Reconnectez-vous puis réessayez.');return false;
}
function bid(l){
  const min=Number(price(l))+5000, entry=field('Mon offre (FCFA)','number',min), cost=el('p');
  entry.lastChild.min=min;
  entry.lastChild.oninput=()=>cost.textContent='Frais potentiels (5 %) : '+fee(entry.lastChild.value);
  entry.lastChild.oninput();
  modal('Faire une offre',l.title,'Démo · Offre actuelle : '+amount(l)+' · Pas : 5 000 FCFA. Minimum : '+money(min),cost,
    form([entry,field('Si je gagne, je dispose de 48 h pour régler les frais, sinon je perds la priorité et les enchères sont suspendues 3 jours, sous réserve de recours.','checkbox')],'Simuler mon offre',value=>{
      if(!online()) return;
      local.offers.unshift({id:keyOf(l),amount:Number(value)});log('Offre simulée : '+l.title+' · '+money(value));render();
      modal('Offre enregistrée en démo',money(value),button('Simuler une clôture gagnante',()=>checkout(l),'primary'),button('Retour aux lots',()=>dialog.close()));
    }));
}
function checkout(l){
  modal(auction(l)?'Offre gagnante · Simulation':'Accès au vendeur',l.title,'Prix du bien : '+amount(l)+' à payer séparément au vendeur.',el('strong','Frais QemWork (5 %) : '+fee(price(l))),
    'Seul l’accès aux coordonnées est facturé. QemWork ne vend, ne livre et ne garantit pas le bien.',
    ...(auction(l)?['Délai de règlement : 48 h après clôture.']:[]),
    form([choice('Moyen de paiement fictif',['MTN Mobile Money','Orange Money']),field('Je comprends que ces frais ne paient pas le bien.','checkbox')],'Simuler le paiement',method=>{
      if(!online()) return;
      modal('En attente de confirmation',method+' · Démonstration sans débit.',button('Simuler la confirmation',()=>{
        if(!online()||local.access.includes(keyOf(l))) return;
        local.access.push(keyOf(l));log('Accès simulé · '+l.title+' · '+fee(price(l)));receipt(l);
      },'primary'),button('Annuler',()=>details(l)));
    }));
}
function receipt(l){
  const id=keyOf(l);
  local.collected ??=[];
  modal('Reçu de démonstration',l.title,el('strong','Accès · '+fee(price(l))),'Aucun débit réel.',
    button('Voir le contact fictif',()=>modal('Vendeur de démonstration','+237 ••• ••• •••','Vérifiez le bien avant de convenir du prix et de la remise.',button('Retour au reçu',()=>receipt(l)))),
    local.collected.includes(id)?'Récupération déclarée en démo. Le scan ne prouve ni le prix payé ni la conformité du bien.':
    button('Simuler le scan QR du vendeur',()=>modal('Confirmer la remise','Confirmez uniquement en présence du vendeur après récupération.',button('Je confirme la récupération',()=>{
      local.collected.push(id);log('Retrait simulé · '+l.title);receipt(l);
    },'primary'))),button('Contacter le support',()=>support(l.title)));
}
function support(subject){
  if(!ready) return modal('Assistance','Attendez le chargement du catalogue.');
  modal('Assistance','Brouillon privé sur cet appareil. Aucun envoi au support.',
    form([choice('Motif',['Annonce suspecte','Réclamation sur les frais','Problème de remise','Autre']),field('Description sans données personnelles')],'Enregistrer le brouillon',(reason,text)=>{
      log(subject+' · Brouillon : '+reason+' — '+text);actions.activity();
    }));
}

function publish(draft={}){
  const media=field('Vidéo ou photo locale (facultatif)','file');
  media.lastChild.required=false;media.lastChild.accept='video/*,image/*';
  const fields=[field('Titre'),choice('Catégorie',categories.map(c=>c.label)),field('Ville'),choice('État',['Neuf','Occasion']),field('Quantité','number',1),field('Unité','text','pièce'),choice('Vente',['Direct','Enchère']),field('Prix direct ou mise à prix (FCFA)','number'),field('Description et défauts'),media];
  fields[4].lastChild.step='0.001';fields[4].lastChild.min='0.001';
  draft.values?.forEach((value,i)=>fields[i].lastChild.value=value);
  modal('Publier une annonce','Démo locale · Aucune annonce ne sera diffusée.',
    form(fields,'Prévisualiser',(...values)=>{
      values.pop();
      const item={id:draft.id||crypto.randomUUID(),values};
      const file=media.lastChild.files[0], preview=[];
      if(file){
        const video=file.type.startsWith('video/');
        const node=el(video?'video':'img');node.controls=true;node.alt='Aperçu du lot';
        const url=URL.createObjectURL(file);node.src=url;
        dialog.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});
        preview.push(node,el('small','Aperçu temporaire : le média ne sera pas conservé.'));
      }
      function storeDraft(status){
        local.drafts=[{...item,status},...local.drafts.filter(d=>d.id!==item.id)];
        log(status+' · '+values[0]);actions.activity();
      }
      modal(values[0],...preview,values.slice(1,4).join(' · '),values[4]+' '+values[5]+' · '+values[6],el('strong',money(values[7])),values[8],
        button('Modifier',()=>publish(item)),button('Sauver le brouillon',()=>storeDraft('Brouillon')),
        button('Simuler la publication',()=>storeDraft('Publication simulée'),'primary'));
    }));
}
const actions={
  home(){query.value=city.value=mode.value=category='';order.value='recent'; filter();window.scrollTo(0,0)},
  search(){query.focus();query.scrollIntoView({block:'center'})},
  favorites(){collection('Favoris',lots.filter(l=>local.favorites.includes(keyOf(l))))},
  subscriptions(){collection('Abonnements',lots.filter(l=>local.following.includes(l.category)))},
  publish(){if(demo) publish();else modal('Publication','Le catalogue est en lecture seule.')},
  activity(){
    modal('Activité',button('Mes favoris',actions.favorites),button('Historique de consultation',()=>collection('Historique',local.seen.map(id=>lots.find(l=>keyOf(l)===id)).filter(Boolean))),
      ...lots.filter(l=>local.access.includes(keyOf(l))).map(l=>button('Reçu · '+l.title,()=>receipt(l))),
      ...local.drafts.map(d=>button(d.status+' · '+d.values[0],()=>publish(d))),
      el('h3','Journal local'),...(local.events.length?local.events:['Aucune activité enregistrée.']));
  },
  profile(){
    modal('Profil local','Vos préférences restent dans ce navigateur. Ce profil ne crée pas de compte.',
      form([field('Pseudo','text',local.alias)],'Enregistrer',alias=>{local.alias=alias;save();dialog.close()}),
      button('Favoris',actions.favorites),button('Abonnements',actions.subscriptions),button('Mon activité',actions.activity),button('Aide et sécurité',actions.help),
      button('Effacer les données locales',()=>modal('Effacer ce profil ?','Favoris, brouillons et historique seront supprimés de cet appareil.',button('Confirmer',()=>{
        localStorage.removeItem('market-v1-'+demo);local=null;restore();render();dialog.close();
      }))));
  },
  help(){modal('Comment ça marche ?',el('h3','1. Choisissez un lot'),'Filtrez par ville, catégorie ou mode de vente. Ajoutez les annonces à vos favoris.',
    el('h3','2. Obtenez le contact'),'En direct ou après une enchère gagnée, les frais de mise en relation sont de 5 % du prix. Le bien se paie séparément au vendeur.',
    el('h3','3. Vérifiez le bien'),'Convenez du retrait avec le vendeur. Ne partagez jamais vos codes de paiement. Confirmez la remise par QR uniquement sur place.',
    button('Préparer une demande d’aide',()=>support('Aide')))}
};
document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>{
  if(ready||['home','search','help'].includes(b.dataset.action)) actions[b.dataset.action]();
  else modal('Catalogue indisponible','Attendez la fin du chargement ou réessayez.');
});
load();

