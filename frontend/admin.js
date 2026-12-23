// Entrée de la console. L’API fournit les données ; le navigateur ne détient pas le rôle.
const $ = (s) => document.querySelector(s);
const dialog = $('dialog'),
  detail = $('#detail'),
  gate = $('#gate'),
  dashboard = $('#dashboard');
let data,
  tab = 'home',
  page = 1,
  requestId = 0;
// Les clés correspondent aux rubriques de la réponse admin, les libellés sont réservés à l’affichage.
const tabs = {
  home: 'Vue d’ensemble',
  listings: 'Annonces',
  accounts: 'Utilisateurs',
  reports: 'Signalements et litiges',
  support: 'Demandes Qemat',
  ads: 'Publicités',
  gallery: 'Photos de l’accueil',
  history: 'Historique',
};
const labels = {
  OPEN: 'Ouvert',
  IN_REVIEW: 'En examen',
  DISMISSED: 'Classé sans suite',
  REVIEW: 'À vérifier',
  PUBLISHED: 'Publié',
  REJECTED: 'Refusé',
  ACTIVE: 'Actif',
  DISABLED: 'Suspendu',
  DELETED: 'Supprimé',
  NEW: 'Nouveau',
  PROCESSING: 'En cours',
  LIVE: 'En diffusion',
  RESOLVED: 'Clôturé',
};
const verbs = {
  gallery_add: 'Ajout d’un visuel',
  gallery_remove: 'Suppression d’un visuel',
  reviewReport: 'Prendre en charge',
  resolveReport: 'Marquer comme résolu',
  dismissReport: 'Classer sans suite',
  approve: 'Publier',
  reject: 'Refuser',
  disable: 'Suspendre',
  enable: 'Réactiver',
  process: 'Prendre en charge',
  resolve: 'Clôturer',
  display: 'Diffuser le premier visuel',
  withdraw: 'Retirer la bannière',
  grant_admin: 'Attribution du rôle administrateur',
};
// OWASP A05 : titres d’annonces et textes des pièces sont insérés comme texte, pas comme HTML.
function el(tag, text = '', cls = '') {
  const n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  return n;
}
function btn(label, fn, cls = '') {
  const b = el('button', label, cls);
  b.onclick = fn;
  return b;
}
function date(value) {
  return new Date(value).toLocaleString('fr-FR', {
    timeZone: 'Africa/Douala',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
// Effacer le contenu privé de la vue si les droits manquent ou si la session a expiré.
function block(message, status) {
  data = null;
  dialog.close();
  dashboard.hidden = true;
  for (const id of ['#metrics', '#rows', '#detail']) $(id).replaceChildren();
  const a = el('a', 'Retour au marché');
  a.href = '/';
  if (status === 401) {
    a.href = '/?connexion=admin';
    a.textContent = 'Se connecter';
  }
  gate.replaceChildren(
    el('small', 'QEMWORK MARKET'),
    el(
      'h1',
      status === 401
        ? 'Connexion nécessaire'
        : status === 403
          ? 'Accès réservé'
          : 'Console indisponible',
    ),
    el('p', message),
    a,
    btn('Vérifier à nouveau', () => load()),
  );
}
// Distinguer absence de connexion (401) et compte sans autorisation (403).
async function api(path, body) {
  const res = await fetch(
    '/api/admin' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {},
  );
  const result = await res.json();
  if (res.status === 401 || res.status === 403)
    block(
      res.status === 401
        ? 'Connectez-vous avec votre compte administrateur pour consulter les dossiers.'
        : 'Votre compte ne dispose pas du rôle administrateur.',
      res.status,
    );
  if (!res.ok) throw Error(result.error || 'Service indisponible.');
  return result;
}
// Numéroter les chargements pour écarter une ancienne réponse arrivée après un changement d’onglet.
async function load(message = '') {
  const id = ++requestId;
  try {
    const result = await api('?page=' + page);
    if (id !== requestId) return;
    data = result;
    gate.replaceChildren();
    dashboard.hidden = false;
    $('#feedback').textContent = message;
    render();
  } catch (e) {
    if (id === requestId && (!gate.querySelector('a') || data))
      block('Données indisponibles. Vérifiez que le serveur est démarré puis réessayez.');
  }
}
// Revenir à la première page quand la rubrique change.
function select(name) {
  tab = name;
  page = 1;
  load();
}
// Les compteurs globaux ne sont pas calculés à partir de la seule page visible.
function render() {
  $('#dashboard h1').textContent = tabs[tab];
  $('#pager').replaceChildren();
  const metrics = [
    ['active', 'Comptes actifs', 'accounts'],
    ['review', 'Lots à vérifier', 'listings'],
    ['pending', 'Demandes à traiter', 'support'],
    ['live', 'Visuels en ligne', 'ads'],
    ['direct', 'Ventes directes publiées', 'listings'],
    ['auctions', 'Enchères en cours', 'listings'],
    ['bids', 'Offres enregistrées', 'listings'],
    ['reports', 'Dossiers ouverts', 'reports'],
  ];
  $('#metrics').replaceChildren(
    ...metrics.map(([key, label, name]) => {
      const b = btn(label, () => select(name));
      b.append(el('strong', data.counts[key]));
      return b;
    }),
  );
  $('nav').replaceChildren(
    ...Object.entries(tabs).map(([name, label]) => {
      const b = btn(label, () => select(name));
      b.setAttribute('aria-pressed', name === tab);
      return b;
    }),
  );
  if (tab === 'home') return summary();
  if (tab === 'gallery') return renderGallery();
  const list = data.lists[tab];
  $('#rows').replaceChildren(...list.slice(0, 25).map((r) => record(r, tab)));
  if (!list.length) $('#rows').append(el('p', empty[tab]));
  if (page === 1 && list.length <= 25) return;
  // La 26e ligne indique qu’une page suivante existe ; seules 25 sont affichées.
  const prev = btn('Précédent', () => {
      page--;
      load();
    }),
    next = btn('Suivant', () => {
      page++;
      load();
    });
  prev.disabled = page === 1;
  next.disabled = list.length <= 25;
  $('#pager').replaceChildren(prev, 'Page ' + page, next);
}
const empty = {
  listings: 'Aucune annonce déposée. Les exemples du catalogue ne sont pas des annonces à modérer.',
  accounts: 'Aucun compte sur cette page.',
  reports: 'Aucun signalement sur cette page.',
  support:
    'Aucune demande envoyée à l’équipe. Les conversations locales avec Qemat restent privées.',
  ads: 'Aucune campagne proposée. Les illustrations du carrousel ne sont pas des publicités clientes.',
  history: 'Aucune décision enregistrée.',
};
// Faire ressortir les dossiers à traiter sans présenter les illustrations comme de vrais lots.
function summary() {
  const grid = el('div', '', 'summary');
  const sections = [
    ['support', 'Demandes à traiter', (r) => r.state !== 'RESOLVED', 'Aucune demande en attente.'],
    [
      'listings',
      'Annonces à vérifier',
      (r) => r.status === 'REVIEW',
      'Aucune annonce en attente de vérification.',
    ],
    [
      'ads',
      'Campagnes publicitaires',
      (r) => r.state !== 'RESOLVED',
      'Aucune campagne à traiter ou en diffusion.',
    ],
    ['history', 'Dernières décisions', () => true, empty.history],
  ];
  for (const [key, title, include, placeholder] of sections) {
    const section = el('section'),
      head = el('div', '', 'heading');
    head.append(
      el('h2', title),
      btn('Voir tout →', () => select(key)),
    );
    section.append(head);
    const items = data.lists[key].filter(include).slice(0, 3);
    if (!items.length) section.append(el('p', placeholder, 'sub'));
    for (const item of items) section.append(record(item, key));
    grid.append(section);
  }
  $('#rows').replaceChildren(grid);
}
// Adapter les actions au type de ligne. Le serveur vérifie à nouveau les transitions permises.
function record(r, tab) {
  const row = el('article', '', 'record'),
    copy = el('div'),
    actions = el('div', '', 'actions');
  const name =
    r.title ||
    (r.action
      ? verbs[r.action] || r.action
      : tab === 'accounts'
        ? r.admin
          ? 'Administrateur'
          : 'Compte'
        : tab === 'ads'
          ? 'Campagne'
          : 'Dossier');
  copy.append(
    el('strong', name),
    el(
      'p',
      date(r.created_at || r.occurred_at) +
        ' · ' +
        (r.city ? r.city + ' · ' : '') +
        (r.id || r.object_id || ''),
    ),
  );
  row.append(copy);
  if (tab === 'reports') copy.append(el('strong', r.reason_code));
  const state = r.status || r.state;
  if (state) row.append(el('span', labels[state] || state, 'tag'));
  if (tab === 'accounts' && !r.admin && r.status !== 'DELETED') {
    actions.append(actionButton(r, r.status === 'ACTIVE' ? 'disable' : 'enable'));
  } else if (tab !== 'history' && tab !== 'accounts')
    actions.append(btn('Examiner →', () => inspect(r, tab)));
  if (actions.children.length) row.append(actions);
  return row;
}
function show(title, ...nodes) {
  $('#heading').textContent = title;
  detail.replaceChildren(...nodes);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
// Demander confirmation et attendre la transaction avant d’annoncer un changement.
function actionButton(r, action) {
  const warning = {
    approve:
      r.mode === 'AUCTION'
        ? 'Ouverture immédiate pour 7 jours, pas de 5 000 FCFA. Le paiement en ligne est inactif.'
        : 'L’annonce deviendra visible dans le catalogue.',
    disable: 'Toutes les sessions de ce compte seront révoquées.',
    display:
      'Vérifiez les droits de diffusion et l’absence de données privées. Le premier visuel sera public, sans encaissement automatique.',
    withdraw: 'Le visuel sera retiré et la demande clôturée.',
  };
  return btn(
    verbs[action],
    () => {
      const confirm = btn(
        'Confirmer',
        async () => {
          confirm.disabled = true;
          try {
            await api('', { action, id: r.id, version: r.version });
            dialog.close();
            await load('Action enregistrée.');
          } catch (e) {
            if (dialog.open)
              show(
                'Action non confirmée',
                el('p', e.message),
                btn('Actualiser', () => {
                  dialog.close();
                  load();
                }),
              );
          }
        },
        'primary',
      );
      show(
        verbs[action] + ' ?',
        el('p', r.title || r.id),
        el('p', warning[action] || 'Cette décision sera enregistrée dans l’historique.'),
        confirm,
        btn('Annuler', () => dialog.close()),
      );
    },
    ['disable', 'reject', 'withdraw'].includes(action) ? 'danger' : 'primary',
  );
}
// Charger les détails sensibles à la demande, pas pour chaque ligne du tableau.
async function inspect(r, tab) {
  const actions = el('div', '', 'actions');
  if (tab === 'reports') {
    try {
      const info = await api('/report?id=' + r.id);
      if (r.status === 'OPEN') actions.append(actionButton(r, 'reviewReport'));
      if (r.status === 'IN_REVIEW')
        actions.append(actionButton(r, 'resolveReport'), actionButton(r, 'dismissReport'));
      show(
        r.title,
        el('strong', r.reason_code),
        el('p', info.details),
        el('small', 'Lot : ' + r.listing),
        el('p', 'Clôturer le dossier ne retire pas le lot et ne déclenche aucun remboursement.'),
        actions,
      );
    } catch {
      show('Dossier indisponible', el('p', 'Accès refusé ou service indisponible.'));
    }
    return;
  }
  if (tab === 'listings') {
    const img = el('img');
    img.src = '/api/admin/photo?id=' + r.id;
    img.alt = 'Photo du lot';
    const review = r.status === 'REVIEW';
    if (review) actions.append(actionButton(r, 'approve'), actionButton(r, 'reject'));
    img.onerror = () => {
      actions.replaceChildren(el('p', 'Photo indisponible. Rechargez avant de décider.'));
    };
    show(
      r.title,
      img,
      el(
        'strong',
        Number(r.asking_price).toLocaleString('fr-FR') +
          ' FCFA · ' +
          (r.mode === 'DIRECT' ? 'Vente directe' : 'Enchère'),
      ),
      el(
        'p',
        r.city +
          ' · ' +
          r.quantity +
          ' ' +
          r.unit +
          ' · ' +
          (r.condition === 'NEW' ? 'Neuf' : 'Occasion'),
      ),
      el('p', r.description),
      actions,
    );
    return;
  }
  show('Chargement…');
  try {
    const info = await api('/request?id=' + r.id);
    if (!dialog.open || $('#heading').textContent !== 'Chargement…') return;
    // Les pièces converties contiennent du texte ou une image WebP ; ne jamais ouvrir l’original ici.
    const files = info.files.map((file) => {
      if (file.format === 'txt')
        return el(
          'p',
          new TextDecoder().decode(Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0))),
        );
      const img = el('img');
      img.src = 'data:image/webp;base64,' + file.data;
      img.alt = 'Visuel transmis';
      return img;
    });
    if (r.state === 'NEW') actions.append(actionButton(r, 'process'));
    if (['NEW', 'PROCESSING'].includes(r.state)) {
      if (tab === 'ads' && info.files.some((f) => f.format === 'webp'))
        actions.append(actionButton(r, 'display'));
      actions.append(actionButton(r, 'resolve'));
    }
    if (r.state === 'LIVE') actions.append(actionButton(r, 'withdraw'));
    show(
      info.reason,
      el('p', info.message || 'Demande de rappel · coordonnées réservées au support.'),
      el('small', r.mailed_at ? 'Accusé confié au serveur mail' : 'Pas d’accusé e-mail confirmé'),
      ...files,
      actions,
    );
  } catch (e) {
    if (dialog.open) show('Demande indisponible', el('p', e.message));
  }
}
// Le fichier reste en mémoire jusqu’à confirmation. Le serveur décide du type réel.
function uploadVisual(area) {
  const file = el('input'),
    alt = el('input'),
    preview = el('img'),
    status = el('p');
  file.type = 'file';
  file.accept = 'image/jpeg,image/png,image/webp';
  file.setAttribute('aria-label', 'Image à publier');
  alt.placeholder = 'Description accessible du visuel';
  alt.maxLength = 120;
  alt.setAttribute('aria-label', alt.placeholder);
  preview.hidden = true;
  preview.alt = 'Aperçu avant publication';
  status.setAttribute('role', 'status');
  let image;
  const save = btn(
    'Publier le visuel',
    async () => {
      if (!image || !alt.value.trim()) {
        status.textContent = 'Choisissez une image et ajoutez sa description.';
        return;
      }
      save.disabled = true;
      try {
        await api('/gallery', { action: 'add', area, alt: alt.value.trim(), image });
        dialog.close();
        await load('Visuel publié. Actualisez le marché pour le voir.');
      } catch (e) {
        status.textContent = e.message;
        save.disabled = false;
      }
    },
    'primary',
  );
  file.onchange = () => {
    image = null;
    preview.hidden = true;
    status.textContent = '';
    const f = file.files[0];
    if (!f) return;
    if (f.size > 3000000 || !['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) {
      status.textContent = 'JPEG, PNG ou WebP, 3 Mo maximum.';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (file.files[0] !== f || !dialog.open) return;
      image = reader.result.split(',')[1];
      preview.src = reader.result;
      preview.hidden = false;
    };
    reader.onerror = () => {
      status.textContent = 'Lecture impossible.';
    };
    reader.readAsDataURL(f);
  };
  show(
    area === 'hero' ? 'Ajouter au carrousel' : 'Ajouter à la bannière',
    el(
      'p',
      'Image horizontale · 3 Mo maximum. Vérifiez vos droits de diffusion et l’absence de données privées.',
    ),
    file,
    preview,
    alt,
    status,
    save,
  );
}
async function renderGallery() {
  const target = $('#rows'),
    version = requestId;
  target.replaceChildren(el('p', 'Chargement des visuels…'));
  try {
    const res = await fetch('/api/gallery');
    if (!res.ok) throw Error();
    const rows = await res.json();
    if (tab !== 'gallery' || version !== requestId || !data) return;
    target.replaceChildren();
    for (const [area, title] of [
      ['hero', 'Carrousel principal'],
      ['ad', 'Bannière publicitaire'],
    ]) {
      const items = rows.filter((r) => r.area === area);
      const header = el('div', '', 'heading'),
        grid = el('div', '', 'visual-grid');
      header.append(el('h2', title + ' · ' + items.length + '/12'));
      if (items.length < 12)
        header.append(btn('+ Ajouter une photo', () => uploadVisual(area), 'primary'));
      target.append(header, grid);
      if (!items.length) grid.append(el('p', 'Aucun visuel.'));
      for (const item of items) {
        const card = el('article'),
          img = el('img');
        img.src = '/api/visual?id=' + item.id;
        img.alt = item.alt;
        card.append(
          img,
          el('strong', item.alt),
          btn(
            'Supprimer',
            () => {
              const confirm = btn(
                'Confirmer la suppression',
                async () => {
                  confirm.disabled = true;
                  try {
                    await api('/gallery', { action: 'remove', id: item.id });
                    dialog.close();
                    await load('Visuel supprimé.');
                  } catch (e) {
                    if (dialog.open) show('Suppression non confirmée', el('p', e.message));
                  }
                },
                'danger',
              );
              show(
                'Supprimer ce visuel ?',
                img.cloneNode(),
                el('p', title + ' · ' + item.alt),
                confirm,
                btn('Annuler', () => dialog.close()),
              );
            },
            'danger',
          ),
        );
        grid.append(card);
      }
    }
    target.append(btn('Gérer les campagnes reçues via Qemat →', () => select('ads')));
  } catch {
    if (tab === 'gallery' && version === requestId)
      target.replaceChildren(el('p', 'Visuels indisponibles. Actualisez la page.'));
  }
}
$('#refresh').onclick = () => load();
$('#close').onclick = () => dialog.close();
dialog.onclose = () => detail.replaceChildren();
// Recontrôler la session lors d’un retour par l’historique du navigateur.
window.addEventListener('pageshow', () => load());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) load();
});
setInterval(() => {
  if (
    data &&
    !document.hidden &&
    !dialog.open &&
    tab === 'home' &&
    !$('#dashboard').contains(document.activeElement)
  )
    load();
}, 30000);
