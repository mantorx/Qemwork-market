"""Reproduit MLD, dictionnaire et MCD à partir de la migration SQL.
Python 3 standard + Graphviz dot. Vérification statique, pas un parseur PostgreSQL.
"""
from pathlib import Path
import csv,re,subprocess
ROOT=Path(__file__).resolve().parent
sql=(ROOT/'001_schema.sql').read_text()
groups={
 'Identité et catalogue': {
'users':'Compte utilisateur','user_roles':'Rôle du compte','profiles':'Profil public','market_private.user_contacts':'Coordonnées privées','market_private.auth_sessions':'Session authentifiée','cities':'Ville','categories':'Catégorie','listings':'Annonce (lot unique)'},
 'Vidéo et découverte': {
'listing_media':'Média annonce','video_variants':'Variante vidéo','media_jobs':'Tâche média','guidance_sessions':'Session Product Tour','ai_outputs':'Résultat IA à valider','follows':'Abonnement','likes':'Mention J’aime','saves':'Favori','comments':'Commentaire','feed_sessions':'Session de découverte','feed_events':'Événement de découverte'},
 'Mise en relation et revenus': {
'policy_versions':'Version des règles','policy_acceptances':'Acceptation des règles','auctions':'Session d’enchère','bids':'Offre acceptée','reservations':'Réservation nominative','fee_quotes':'Devis de frais figé','fee_payments':'Tentative et règlement des frais','market_private.webhook_events':'Événement PSP vérifié','contact_grants':'Droit d’accès au contact','handovers':'Déclaration de remise','market_private.handover_tokens':'Jeton QR à usage unique','declared_costs':'Prix et coûts déclarés','sponsorships':'Campagne sponsorisée','sponsored_access':'Droit publicitaire payé'},
 'Intelligence des prix':{
'price_sources':'Source de prix','price_observations':'Observation du prix neuf','price_estimates':'Référence estimée/observée','estimate_evidence':'Preuve de référence','reservation_estimates':'Snapshot de référence'},
 'Support, modération et exploitation':{
'reports':'Signalement','moderation_actions':'Décision de modération','sanctions':'Suspension','appeals':'Recours','refund_cases':'Dossier de remboursement des frais','notifications':'Notification','outbox':'Événement transactionnel','market_private.audit_log':'Journal d’audit'}
}
names={k:v for g in groups.values() for k,v in g.items()}
# Ne couper qu’entre colonnes : une virgule dans un type numérique ne sépare pas deux attributs.
def split_top(s):
 out=[]; start=0; depth=0; quoted=False
 i=0
 while i<len(s):
  c=s[i]
  if c=="'":
   if quoted and i+1<len(s) and s[i+1]=="'": i+=2; continue
   quoted=not quoted
  elif not quoted:
   if c=='(': depth+=1
   elif c==')': depth-=1
   elif c==',' and depth==0: out.append(s[start:i].strip()); start=i+1
  i+=1
 assert depth==0 and not quoted
 out.append(s[start:].strip())
 return out
def key(v):return tuple(x.strip() for x in v.split(','))
def norm(t): return t.removeprefix('market.')
tables={}
for m in re.finditer(r'^CREATE TABLE ([\w.]+) \(\n(.*?)\n\);',sql,re.M|re.S):
 t,body=m.groups(); cols={}; pks=[]; uniques=[]; fks=[]; checks=[]
 for row in split_top(body):
  row=' '.join(row.split())
  if row.startswith('PRIMARY KEY'): pks=list(key(re.search(r'\(([^)]+)\)',row)[1])); continue
  if row.startswith('UNIQUE'): uniques.append(key(re.search(r'\(([^)]+)\)',row)[1])); continue
  if row.startswith('CHECK'): checks.append(row); continue
  if row.startswith('FOREIGN KEY'):
   x=re.match(r'FOREIGN KEY\s*\(([^)]+)\) REFERENCES ([\w.]+)\(([^)]+)\)',row)
   assert x,(t,row); fks.append((key(x[1]),norm(x[2]),key(x[3]))); continue
  c,rest=row.split(' ',1); cols[c]=rest
  if 'PRIMARY KEY' in rest: pks.append(c)
  if re.search(r'\bUNIQUE\b',rest): uniques.append((c,))
  x=re.search(r'REFERENCES ([\w.]+)\(([^)]+)\)',rest)
  if x: fks.append(((c,),norm(x[1]),key(x[2])))
 tables[t]={'cols':cols,'pk':tuple(pks),'unique':uniques,'fk':fks,'checks':checks}
assert len(tables)==len(re.findall(r'^CREATE TABLE ',sql,re.M))==len(names), (len(tables),len(names))
assert tables.keys()==names.keys(),(tables.keys()-names.keys(),names.keys()-tables.keys())
for t,d in tables.items():
 assert d['pk'] and set(d['pk'])<=d['cols'].keys(),(t,'PK')
 for u in d['unique']: assert set(u)<=d['cols'].keys(),(t,'unique',u)
 for local,parent,remote in d['fk']:
  assert parent in tables and len(local)==len(remote) and set(local)<=d['cols'].keys(),(t,local,parent,remote)
  assert remote in [tables[parent]['pk'],*tables[parent]['unique']],(t,local,parent,remote,'clé cible non unique')
def typ(s):
 return re.split(r'\s+(?:NOT NULL|DEFAULT|PRIMARY KEY|REFERENCES|UNIQUE|CHECK|GENERATED ALWAYS)\b',s,maxsplit=1)[0]
def nullable(d,c):return c not in d['pk'] and 'NOT NULL' not in d['cols'][c]
for t,d in tables.items():
 for local,parent,remote in d['fk']:
  for l,r in zip(local,remote):
   assert typ(d['cols'][l])==typ(tables[parent]['cols'][r]),(t,l,parent,r,typ(d['cols'][l]),typ(tables[parent]['cols'][r]))
with (ROOT/'dictionnaire.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f,delimiter=';'); w.writerow(['Domaine','Table','Entité','Colonne','Type','Nullable (DDL)','PK','FK','Définition SQL'])
 for group,entities in groups.items():
  for t,label in entities.items():
   d=tables[t]
   for c,s in d['cols'].items():
    fk=', '.join(f'{parent}.{remote[local.index(c)]}' for local,parent,remote in d['fk'] if c in local)
    w.writerow([group,t,label,c,typ(s),'Oui' if nullable(d,c) else 'Non','Oui' if c in d['pk'] else '',fk,s])
lines=['# QemWork Market — MLD V1.0','',
'Modèle relationnel normalisé, directement dérivé de 001_schema.sql. Date : 22 décembre 2026.',
'**Notation** : PK = clé primaire ; FK = clé étrangère ; UQ = unicité. Une FK nullable est optionnelle sous réserve des CHECK. Les clés composées ci-dessous interdisent les incohérences entre vendeur, lot, acheteur, devis et paiement.',
'Les identifiants sont UUID, montants en XAF entiers (domaine xaf), dates UTC (timestamptz), aucune vente marchande encaissée. Les tables préfixées market_private sont réservées au backend et ne sont jamais exposées publiquement.','']
for group,entities in groups.items():
 lines += ['## '+group,'']
 for t,label in entities.items():
  d=tables[t]
  lines += ['### '+label+' — `'+t+'`','',
  '- PK : `'+', '.join(d['pk'])+'`',
  '- Attributs : '+', '.join('`'+c+' : '+typ(s)+(' ?' if nullable(d,c) else '')+'`' for c,s in d['cols'].items())+'.']
  for u in d['unique']: lines += ['- UQ : `'+', '.join(u)+'`']
  for local,parent,remote in d['fk']:lines += ['- FK : `('+', '.join(local)+') → '+parent+'('+', '.join(remote)+')`']
  if d['checks']: lines+=['- Contraintes de ligne : '+' ; '.join('`'+c+'`' for c in d['checks'])]
  lines+=['']
lines+=['## Unicités partielles et règles procédurales','',
'- Un seul média principal par annonce ; une seule enchère vivante ; une seule réservation active par annonce ; une seule tentative de paiement en attente par service ; un seul QR courant par remise. Voir les index uniques partiels SQL.',
'- Les droits d’accès et les droits publicitaires sont indépendants, chacun rattaché à un paiement distinct. Les FK composées interdisent le rattachement au mauvais devis, lot ou bénéficiaire.',
'- Une offre acceptée et un devis restent immuables ; les conditions d’enchère sont figées après première offre. La publication, la modération, les permissions et la réconciliation exigent également le service applicatif.',
'- Les instantanés de prix sont immuables ; la preuve de comparaison et la cohérence des unités sont contrôlées par le pipeline IA/données.','',
'Voir CONCEPTION.md pour les arbitrages, la couverture et les limites de vérification.']
(ROOT/'MLD_V1.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
# Diagrammes conceptuels : liens métier dédupliqués et présentés avec les cardinalités.
# src = parent ; dst = enfant ; les arguments sont les multiplicités SQL.
# Rendu : cardinalités Merise près de chaque entité (participations de cette entité).
# Construire les relations du diagramme à partir des définitions SQL.
def diagram(filename,title,nodes,edges):
 palette=['#163653','#227b78','#ae581f','#6c5287','#526779']
 lines=['digraph MCD {','graph [rankdir='+('TB' if filename.startswith(('MCD_01','MCD_03')) else 'LR')+', bgcolor="#ffffff", pad="0.35", nodesep="0.45", ranksep="0.8", fontsize=24, fontname="DejaVu Sans", labelloc=t, label='+repr(title).replace("'",'"')+'];',
 'node [shape=box, style="rounded,filled", fontname="DejaVu Sans", fontsize=13, margin="0.17,0.13", color="#163653", fontcolor="#163653", fillcolor="#edf4f8"];',
 'edge [dir=forward, arrowhead=vee, arrowsize=0.55, color="#526779", fontname="DejaVu Sans", fontsize=10, labelfontsize=10, labeldistance=1.5, penwidth=1.4];']
 for n in nodes:
  g=next(i for i,group in enumerate(groups.values()) if n in group)
  lines.append('"'+n+'" [label="'+names[n].replace('"','\\"')+'", color="'+palette[g]+'"];')
 for a,b,la,lb,verb in edges:
  assert a in nodes and b in nodes
  lines.append('"'+a+'" -> "'+b+'" [label="'+lb+' | '+verb+' | '+la+'"];')
 lines.append('}')
 out=ROOT/'diagrammes'/filename
 out.with_suffix('.dot').write_text('\n'.join(lines),encoding='utf-8')
 subprocess.run(['dot','-Tpng','-Gdpi=150',str(out.with_suffix('.dot')),'-o',str(out.with_suffix('.png'))],check=True)
diagram('MCD_01_transactions','V1 • Mise en relation, enchères et revenus',
 ['users','listings','auctions','bids','reservations','fee_quotes','fee_payments','contact_grants','handovers','market_private.handover_tokens','declared_costs','sponsorships','sponsored_access'],
 [('users','listings','1,1','0,N','publie'),('users','bids','1,1','0,N','enchérit'),('users','reservations','1,1','0,N','réserve'),
 ('listings','auctions','1,1','0,N','sessions'),('auctions','bids','1,1','0,N','reçoit'),('listings','reservations','1,1','0,N','historique'),
 ('auctions','reservations','0,1','0,1','si gagnant'),('bids','reservations','0,1','0,1','offre gagnante'),
 ('reservations','fee_quotes','1,1','1,1','fige 5 %'),('fee_quotes','fee_payments','0,1','0,N','tentatives'),
 ('fee_payments','contact_grants','1,1','0,1','accorde'),('reservations','contact_grants','1,1','0,1','attribue'),
 ('contact_grants','handovers','1,1','1,1','ouvre'),('handovers','market_private.handover_tokens','1,1','0,N','QR successifs'),
 ('handovers','declared_costs','1,1','0,1','déclarations'),('listings','sponsorships','1,1','0,N','sponsorise'),
 ('sponsorships','fee_payments','0,1','0,N','tentatives'),('fee_payments','sponsored_access','1,1','0,1','accorde'),
 ('sponsorships','sponsored_access','1,1','0,1','droit payé')])
diagram('MCD_02_catalogue_video','V1 • Catalogue, vidéo et réseau social',
 ['users','profiles','market_private.user_contacts','market_private.auth_sessions','user_roles','cities','categories','listings','listing_media','video_variants','media_jobs','guidance_sessions','ai_outputs','follows','likes','saves','comments','feed_sessions','feed_events'],
 [('users','profiles','1,1','0,1','profil'),('users','market_private.user_contacts','1,1','0,1','privé'),('users','market_private.auth_sessions','1,1','0,N','sessions'),
 ('users','user_roles','1,1','0,N','rôles'),('users','listings','1,1','0,N','vend'),('cities','listings','1,1','0,N','localise'),('categories','listings','1,1','0,N','classe'),
 ('listings','listing_media','1,1','0,N','contient'),('listing_media','video_variants','1,1','0,N','encodages'),('listing_media','media_jobs','1,1','0,N','traite'),
 ('listings','guidance_sessions','1,1','0,N','Product Tour'),('guidance_sessions','ai_outputs','1,1','0,N','suggestions'),('listing_media','ai_outputs','0,1','0,N','analyse'),
 ('users','follows','1,1','0,N','suit / suivi'),('users','likes','1,1','0,N','aime'),('users','saves','1,1','0,N','enregistre'),('users','comments','1,1','0,N','commente'),
 ('listings','likes','1,1','0,N','réactions'),('listings','saves','1,1','0,N','favoris'),('listings','comments','1,1','0,N','discussion'),
 ('feed_sessions','feed_events','1,1','0,N','mesure'),('listings','feed_events','1,1','0,N','exposition')])
diagram('MCD_03_intelligence','V1 • Intelligence des prix et économies',
 ['categories','cities','price_sources','price_observations','listings','price_estimates','estimate_evidence','reservations','reservation_estimates','contact_grants','handovers','declared_costs'],
 [('categories','price_observations','1,1','0,N','référence'),('cities','price_observations','0,1','0,N','zone'),('price_sources','price_observations','1,1','0,N','documente'),
 ('listings','price_estimates','1,1','0,N','compare'),('price_observations','estimate_evidence','1,1','0,N','étaye'),('price_estimates','estimate_evidence','1,1','0,N','sources'),
 ('reservations','reservation_estimates','1,1','0,1','fige'),('price_estimates','reservation_estimates','1,1','0,N','snapshot'),
 ('listings','reservations','1,1','0,N','lot'),('reservations','contact_grants','1,1','0,1','accès'),('contact_grants','handovers','1,1','1,1','remise'),
 ('handovers','declared_costs','1,1','0,1','coûts')])
diagram('MCD_04_controle','V1 • Confiance, support et exploitation',
 ['users','policy_versions','policy_acceptances','reports','moderation_actions','sanctions','appeals','reservations','fee_payments','refund_cases','market_private.webhook_events','notifications','contact_grants','outbox','market_private.audit_log'],
 [('users','policy_acceptances','1,1','0,N','accepte'),('policy_versions','policy_acceptances','1,1','0,N','version'),
 ('users','reports','1,1','0,N','signale'),('reports','moderation_actions','0,1','0,N','décision'),('users','moderation_actions','1,1','0,N','modère'),
 ('users','sanctions','1,1','0,N','concerné'),('reservations','sanctions','0,1','0,1','impayé'),('moderation_actions','sanctions','0,1','0,N','motif'),
 ('sanctions','appeals','0,1','0,N','recours'),('moderation_actions','appeals','0,1','0,N','recours'),('users','appeals','1,1','0,N','demande'),
 ('fee_payments','refund_cases','1,1','0,1','réclamation frais'),('fee_payments','market_private.webhook_events','1,1','0,N','événements PSP'),
 ('users','notifications','1,1','0,N','destinataire'),('reservations','notifications','0,1','0,N','rappels'),('contact_grants','notifications','0,1','0,N','remise'),
 ('users','market_private.audit_log','0,1','0,N','acteur')])
print(f"OK : {len(tables)} tables, {sum(len(x['cols']) for x in tables.values())} colonnes, {sum(len(x['fk']) for x in tables.values())} FK vérifiées, 4 MCD, MLD et dictionnaire.")
