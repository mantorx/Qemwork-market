// Point d’entrée : conserver les références aux éléments HTML au lieu de reconstruire la page entière.
const $ = (selector) => document.querySelector(selector);
// Les tracés SVG sont locaux. Le nom d’une icône choisit un dessin connu, pas du HTML distant.
const icons = {
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6',
  pin: 'M20 10q0 5-8 12Q4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  heart: 'M12 21 3 12C-2 5 7 0 12 6 17 0 26 5 21 12Z',
  plus: 'M12 3v18M3 12h18',
  arrow: 'M3 12h18m-7-7 7 7-7 7',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  bell: 'M3 18h18l-2-4v-4a7 7 0 0 0-14 0v4ZM10 21h4M12 3V1',
  home: 'M2 11 12 2l10 9M5 9v12h5v-7h4v7h5V9',
  grid: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  materiaux: 'M2 7 12 2l10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
  outillage: 'M14 4a6 6 0 0 0-2 7L3 19l2 3 9-9a6 6 0 0 0 8-7l-4 4-4-3 3-4Z',
  equipements:
    'M2 17h2m4 0h8m4 0h2v-6l-4-5h-4v10M2 16V4h12M8 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0M20 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
};
// OWASP A05 : textContent traite la réponse de l’API comme du texte, jamais comme du balisage à exécuter.
function el(tag, text = '', cls = '') {
  const n = document.createElement(tag);
  n.className = cls;
  n.textContent = text;
  return n;
}
// Créer le SVG dans son espace de noms pour que le navigateur interprète correctement ses tracés.
function icon(name) {
  const n = el('i');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', icons[name] || icons.grid);
  for (const [key, value] of Object.entries({
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.9,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': true,
  }))
    svg.setAttribute(key, value);
  svg.append(path);
  n.append(svg);
  return n;
}
document.querySelectorAll('[data-icon]').forEach((n) => n.replaceWith(icon(n.dataset.icon)));
// Un bouton d’action ne doit pas soumettre le formulaire voisin par accident.
function button(text, click, cls = '') {
  const b = el('button', text, cls);
  b.type = 'button';
  b.onclick = click;
  return b;
}
// Les prix sont affichés en FCFA. Le formatage ne remplace pas le calcul du montant en base.
const money = (n) => Number(n).toLocaleString('fr-FR') + ' FCFA';
// Ignorer accents et casse lors des recherches, sans altérer la valeur affichée.
const normalize = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const dialog = $('dialog'),
  body = $('#body'),
  query = $('#query'),
  city = $('#city'),
  mode = $('#mode'),
  order = $('#order');
// État de la page : données publiques, filtres et pagination. Ce ne sont pas des autorisations.
let lots = [],
  categories = [],
  category = '',
  page = 1,
  ready = false;
const keys = ['favorites', 'seen', 'following'];
let local;
// Relire uniquement les préférences locales. Elles ne suivent pas le compte sur un autre appareil.
function restore() {
  try {
    local = JSON.parse(localStorage.getItem('qem-preferences-v1'));
  } catch {}
  local ||= {};
  for (const key of keys) local[key] ??= [];
}
// Le catalogue reste utilisable même si le navigateur refuse le stockage local.
function save() {
  try {
    localStorage.setItem('qem-preferences-v1', JSON.stringify(local));
  } catch {
    $('#status').textContent = 'Stockage local indisponible : modifications temporaires.';
  }
}
// Ajouter ou retirer une référence de la liste sans créer de doublon.
function toggle(list, key) {
  const i = list.indexOf(key);
  if (i < 0) list.push(key);
  else list.splice(i, 1);
  save();
}
// Réutiliser le dialogue HTML et replacer le focus pour chaque nouvelle étape.
function modal(title, ...nodes) {
  $('#title').textContent = title;
  body.replaceChildren(...nodes.map((n) => (typeof n === 'string' ? el('p', n) : n)));
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  $('#close').focus();
}
$('#close').onclick = () => dialog.close();
dialog.onclick = (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close();
  }
};
const keyOf = (l) => l.id;
const auction = (l) => l.mode === 'AUCTION';
// Une enchère utilise le montant courant ; une vente directe conserve le prix du vendeur.
const price = (l) => l.current_price ?? l.price_xaf;
const amount = (l) => (price(l) == null ? 'Prix non communiqué' : money(price(l)));
const condition = (l) => (l.condition === 'NEW' ? 'Neuf' : 'Occasion');
// Ne demander une image que lorsque le serveur en annonce une pour ce lot.
function photo(l) {
  const n = el('div', l.photo ? '' : 'Photo indisponible', 'photo');
  if (l.photo) {
    const img = el('img');
    img.src = '/api/photo/' + l.id;
    img.alt = l.title;
    img.loading = 'lazy';
    n.append(img);
  }
  n.append(el('span', auction(l) ? 'Enchère' : 'Direct', 'badge' + (auction(l) ? ' auction' : '')));
  return n;
}
// Une carte associe les éléments visibles aux actions sur le lot correspondant.
function card(l) {
  const n = el('article'),
    info = el('div', '', 'info'),
    id = keyOf(l);
  const heart = button(
    '',
    () => {
      toggle(local.favorites, id);
      update();
      render();
      if ($('#title').textContent === 'Favoris' && dialog.open) actions.favorites();
    },
    'heart',
  );
  function update() {
    heart.setAttribute('aria-label', 'Favori : ' + l.title);
    heart.setAttribute('aria-pressed', local.favorites.includes(id));
  }
  update();
  heart.append(icon('heart'));
  const meta = el('small', l.city + ' · ' + condition(l) + distance(l));
  meta.prepend(icon('pin'));
  info.append(
    meta,
    button(l.title, () => details(l)),
    el('small', l.quantity + ' ' + l.unit + (auction(l) ? ' · Offre en cours' : '')),
    el('strong', amount(l)),
  );
  n.append(photo(l), heart, info);
  return n;
}
// À chaque filtre, repartir des lots chargés pour ne pas perdre de résultats en changeant de critère.
function render() {
  if (!ready) return;
  const items = lots.filter(
    (l) =>
      (!category || l.category === category) &&
      (!city.value || city.value === l.city) &&
      (!mode.value || mode.value === l.mode) &&
      normalize([l.title, l.description, l.city, l.category_label].join(' ')).includes(
        normalize(query.value.trim()),
      ),
  );
  if (order.value === 'oldest') items.reverse();
  if (['high', 'low'].includes(order.value))
    items.sort((a, b) => (price(a) - price(b)) * (order.value === 'low' ? 1 : -1));
  // Mettre à jour la carte avant de limiter l’affichage aux douze cartes de la page.
  markers(items);
  // Après filtrage, éviter de rester sur une page qui n’existe plus.
  page = Math.min(page, Math.ceil(items.length / 12) || 1);
  $('#cards').replaceChildren(...items.slice((page - 1) * 12, page * 12).map(card));
  $('#status').replaceChildren();
  if (!lots.length && !category && !mode.value && !query.value && !city.value)
    $('#status').append(
      'Aucun lot publié pour le moment.',
      button('Proposer un lot', actions.publish, 'primary'),
    );
  else if (!items.length)
    $('#status').append(
      'Aucune annonce ne correspond à ces filtres.',
      button('Réinitialiser', actions.home, 'primary'),
    );
  $('#pages').replaceChildren();
  if (items.length > 12) {
    const step = (d) => {
      page += d;
      render();
      $('#categories').scrollIntoView();
    };
    const back = button('Précédent', () => step(-1)),
      next = button('Suivant', () => step(1));
    back.disabled = page === 1;
    next.disabled = page * 12 >= items.length;
    $('#pages').append(back, page + ' / ' + Math.ceil(items.length / 12), next);
  }
  for (const b of $('#categories').children) b.setAttribute('aria-pressed', b.value === category);
}
function filter() {
  page = 1;
  render();
}
query.oninput = filter;
city.onchange = mode.onchange = order.onchange = filter;
// Lecture JSON sur la même origine. Un délai borné évite un chargement sans fin.
async function get(path) {
  const r = await fetch('/api/' + path, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Error();
  return r.json();
}
// Les favoris et l’historique réutilisent les mêmes cartes que le catalogue.
function collection(title, items) {
  const grid = el('div', '', 'mini');
  grid.append(...items.map(card));
  modal(
    title,
    items.length ? grid : 'Aucune annonce pour le moment.',
    button('Découvrir les lots', () => dialog.close(), 'primary'),
  );
}
// Les contraintes HTML guident la saisie ; le serveur contrôle de nouveau les valeurs.
function field(label, type = 'text', value = '') {
  const box = el('label', label),
    input = el('input');
  input.type = type;
  input.required = true;
  if (type === 'number') {
    input.min = 1;
    input.max = 1000000000;
  }
  if (type === 'text') input.maxLength = 120;
  input.value = value;
  box.append(input);
  return box;
}
// Construire une liste de valeurs explicites au lieu de demander un code technique à l’utilisateur.
function choice(label, values) {
  const box = el('label', label),
    select = el('select');
  for (const v of values) select.add(new Option(v, v));
  box.append(select);
  return box;
}

const cities = {
  Douala: [4.05, 9.7],
  Yaoundé: [3.87, 11.52],
  Bafoussam: [5.48, 10.42],
  Garoua: [9.3, 13.4],
  Kribi: [2.94, 9.91],
};
const reasons = [
  'Vente directe',
  'Enchère',
  'Publication',
  'Paiement',
  'Partenariat',
  'Confidentialité',
  'Signaler une fraude',
  'Autre',
];
let account = {},
  map,
  layer,
  loading = false;
// Leaflet fournit la navigation ; OpenStreetMap fournit le fond, pas les annonces.
function cityMap(node, name) {
  const m = L.map(node, { scrollWheelZoom: false }).setView(cities[name], 12);
  // Tout chargement automatique passe par le serveur QemWork, y compris les tuiles.
  L.tileLayer('/api/tiles/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(m);
  return m;
}
let originPoint, me;
// Distance géodésique vers une zone arrondie : ni kilométrage routier ni garantie de proximité.
function distance(l) {
  if (!originPoint || l.lat == null) return '';
  return (
    ' · ≈ ' +
    (originPoint.distanceTo([Number(l.lat), Number(l.lng)]) / 1000).toLocaleString('fr-FR', {
      maximumFractionDigits: 1,
    }) +
    ' km'
  );
}
// Attendre le clic pour demander la position ; garder le résultat en mémoire dans cet onglet.
$('#locate').onclick = () => {
  if (!map || !navigator.geolocation) {
    $('#geo').textContent = 'Géolocalisation indisponible.';
    return;
  }
  $('#geo').textContent = 'Recherche de votre position…';
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      originPoint = L.latLng(coords.latitude, coords.longitude);
      me?.remove();
      me = L.circleMarker(originPoint, { radius: 8, color: '#176a48', fillOpacity: 1 })
        .bindTooltip('Votre position')
        .addTo(map);
      $('#geo').textContent =
        'À vol d’oiseau, pas par route. Position en vert · précision GPS ± ' +
        Math.round(coords.accuracy) +
        ' m. Les zones de retrait sont arrondies.';
      render();
    },
    () => {
      $('#geo').textContent =
        'Position indisponible. Autorisez la localisation ou choisissez une ville.';
    },
    { timeout: 12000 },
  );
};
$('#allLots').onclick = () => {
  category = query.value = mode.value = city.value = $('#mapCity').value = '';
  filter();
};
// Reconstruire les marqueurs à partir des lots filtrés pour retirer les points devenus obsolètes.
function markers(items) {
  if (!map) return;
  layer.clearLayers();
  const points = originPoint ? [originPoint] : [];
  $('#distances').replaceChildren();
  for (const l of items) {
    if (l.lat == null || l.lng == null) continue;
    const pos = [Number(l.lat), Number(l.lng)],
      color = auction(l) ? '#ef8015' : '#10263f';
    points.push(pos);
    const label = l.title + ' · ' + l.city + distance(l);
    $('#distances').append(
      button(label, () => {
        map.setView(pos, 14);
        details(l);
      }),
    );
    const point = auction(l)
      ? L.polygon(
          [
            [pos[0] + 0.003, pos[1]],
            [pos[0], pos[1] + 0.003],
            [pos[0] - 0.003, pos[1]],
            [pos[0], pos[1] - 0.003],
          ],
          { color, fillOpacity: 1 },
        )
      : L.circleMarker(pos, { color, radius: 8, fillOpacity: 1 });
    point
      .addTo(layer)
      .bindTooltip(el('span', label + ' · ' + amount(l)))
      .on('click', () => details(l));
  }
  if (points.length) map.fitBounds(points, { padding: [26, 26], maxZoom: 13 });
  $('#updated').textContent =
    items.length + ' lot(s) · Actualisé à ' + new Date().toLocaleTimeString('fr-FR');
}
function center() {
  const name = $('#mapCity').value;
  if (map && name) map.setView(cities[name], 12);
}
// Regrouper les lectures indépendantes ; loading empêche deux synchronisations simultanées.
async function load() {
  if (loading) return;
  loading = true;
  if (!ready) $('#status').textContent = 'Chargement des annonces…';
  try {
    const [cats, session, locations, first] = await Promise.all(
      ['categories', 'session', 'locations', 'listings?page=1'].map(get),
    );
    let result = first;
    const all = [...first.items];
    // La recherche locale doit connaître les autres pages avant de filtrer par prix ou ville.
    while (result.has_more) {
      result = await get('listings?page=' + (result.page + 1));
      all.push(...result.items);
    }
    // Associer chaque lot à sa position et à son enchère par identifiant, pas par ordre de réponse.
    const byId = new Map(locations.map((v) => [v.id, v]));
    const next = all
      .filter((l) => l.mode === 'DIRECT' || byId.has(l.id))
      .map((l) => ({ ...l, ...byId.get(l.id) }));
    const changed = JSON.stringify(lots) !== JSON.stringify(next);
    account = session;
    updateBell();
    lots = next;
    $('#account').textContent = account.email ? 'Mon compte' : 'Connexion';
    if (!ready) {
      categories = cats.items;
      restore();
      $('#categories').replaceChildren(
        ...[{ slug: '', label: 'Tout' }, ...categories].map((c) => {
          const b = button(c.label, () => {
            category = c.slug;
            filter();
          });
          b.value = c.slug;
          b.prepend(icon(c.slug));
          return b;
        }),
      );
      for (const name of Object.keys(cities)) {
        city.add(new Option(name, name));
        $('#mapCity').add(new Option(name, name));
      }
      city.onchange = () => {
        $('#mapCity').value = city.value;
        center();
        filter();
      };
      $('#mapCity').onchange = () => {
        city.value = $('#mapCity').value;
        center();
        filter();
      };
      if (window.L && location.pathname === '/') {
        map = cityMap('map', 'Douala');
        layer = L.layerGroup().addTo(map);
      } else $('#map').textContent = 'Carte indisponible.';
    }
    if (!ready || changed) {
      ready = true;
      render();
    } else $('#updated').textContent = 'Synchronisé à ' + new Date().toLocaleTimeString('fr-FR');
  } catch {
    if (!ready)
      $('#status').replaceChildren('Catalogue indisponible.', button('Réessayer', load, 'primary'));
    else $('#updated').textContent = 'Connexion interrompue · données non actualisées';
  } finally {
    loading = false;
  }
}
// Envoyer un objet JSON à l’API. Un échec HTTP n’est pas une confirmation métier.
async function post(path, data) {
  const r = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(25000),
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.error || 'Demande refusée.');
  return result;
}
// Bloquer les doubles clics pendant la requête ; réactiver le bouton même après une erreur.
function bind(f, fn) {
  const status = f.querySelector('[role=status]') || el('p');
  status.setAttribute('role', 'status');
  f.append(status);
  const b = f.querySelector('button');
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (b.disabled) return;
    b.disabled = true;
    status.textContent = 'Envoi en cours…';
    try {
      status.textContent = (await fn()) || '';
    } catch (err) {
      status.textContent =
        err.name === 'Error'
          ? err.message
          : 'Connexion interrompue. Vérifiez votre activité avant de réessayer.';
    } finally {
      b.disabled = false;
    }
  };
  return f;
}
// Centraliser la soumission des formulaires dynamiques dans un seul gestionnaire.
function form(fields, label, handler) {
  const f = el('form');
  f.append(...fields, el('button', label, 'primary'));
  return bind(f, () => handler(...fields.map((n) => n.lastChild?.value)));
}
// Le code reste dans le formulaire : ni stockage local, ni paramètre dans l’URL.
function mailCode(address, reset = false, sent = true, after = actions.profile) {
  const code = field('Code à 8 chiffres');
  Object.assign(code.lastChild, {
    inputMode: 'numeric',
    pattern: '[0-9]{8}',
    maxLength: 8,
    autocomplete: 'one-time-code',
  });
  const fields = [code];
  if (reset) {
    const pw = field('Nouveau mot de passe', 'password');
    Object.assign(pw.lastChild, {
      placeholder: '12 à 128 caractères',
      minLength: 12,
      maxLength: 128,
      autocomplete: 'new-password',
    });
    fields.push(pw);
  }
  modal(
    reset ? 'Nouveau mot de passe' : 'Confirmer mon adresse',
    reset
      ? 'Si un compte avec mot de passe correspond, un code vous sera envoyé. Il reste valable 10 minutes.'
      : sent
        ? 'Saisissez le code envoyé par e-mail. Il reste valable 10 minutes.'
        : 'Pas de code ? Demandez un envoi ci-dessous.',
    form(fields, reset ? 'Modifier mon mot de passe' : 'Confirmer', async (code, password) => {
      if (reset) {
        await post('reset', { email: address, code, password });
        modal(
          'Mot de passe modifié',
          'Vos sessions ont été fermées.',
          button('Se connecter', () => auth()),
        );
      } else {
        await post('verify', { code });
        account = await get('session');
        after();
      }
    }),
    form([], 'Renvoyer le code', async () => {
      await post(reset ? 'forgot' : 'resend', reset ? { email: address } : {});
      return reset
        ? 'Vérifiez votre boîte de réception. Patientez une minute entre deux demandes.'
        : 'Envoi accepté. Vérifiez votre boîte de réception.';
    }),
    button(reset ? 'Retour à la connexion' : 'Plus tard', () => (reset ? auth() : after())),
  );
}
function forgot() {
  if (!account.mail)
    return modal(
      'Mot de passe oublié',
      'L’envoi de codes par e-mail est momentanément indisponible. Aucun message n’a été envoyé.',
      button('Retour à la connexion', () => auth()),
    );
  modal(
    'Mot de passe oublié',
    form([field('Adresse e-mail', 'email')], 'Recevoir un code', async (email) => {
      await post('forgot', { email });
      mailCode(email, true);
    }),
    button('Retour à la connexion', () => auth()),
  );
}
// OWASP A07 : le mot de passe est transmis à la route choisie, jamais conservé dans les préférences.
function auth(register = false, after = actions.profile) {
  const pw = field('Mot de passe', 'password');
  pw.lastChild.placeholder = '12 à 128 caractères';
  pw.lastChild.minLength = 12;
  pw.lastChild.maxLength = 128;
  pw.lastChild.autocomplete = register ? 'new-password' : 'current-password';
  const fields = [field('Adresse e-mail', 'email'), pw];
  fields[0].lastChild.placeholder = 'vous@exemple.com';
  const google = el('a', 'Continuer avec Google', 'google');
  google.href = '/auth/google';
  modal(
    register ? 'Créer mon compte' : 'Se connecter',
    ...(account.google ? [google] : []),
    form(fields, register ? 'Créer mon compte' : 'Connexion', async (email, password) => {
      const result = await post(register ? 'register' : 'login', { email, password });
      account = await get('session');
      $('#account').textContent = 'Mon compte';
      if (register && account.mail) return mailCode(email, false, result.mailed, after);
      after();
    }),
    ...(!register ? [button('Mot de passe oublié ?', forgot)] : []),
    button(register ? 'J’ai déjà un compte' : 'Créer mon compte', () => auth(!register, after)),
  );
}
// Le lien externe transmet la destination arrondie, sans ajouter les coordonnées GPS de départ.
function routeLink(l) {
  const a = el('a', 'Voir le trajet routier dans Google Maps ↗');
  a.href =
    'https://www.google.com/maps/dir/?api=1&destination=' +
    encodeURIComponent(l.lat + ',' + l.lng) +
    '&travelmode=driving';
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}
// Expliquer la distinction entre prix du lot et frais avant toute décision de l’acheteur.
function details(l) {
  local.seen = [l.id, ...local.seen.filter((id) => id !== l.id)].slice(0, 30);
  save();
  const follow = button(
    local.following.includes(l.category)
      ? 'Ne plus suivre cette catégorie'
      : 'Suivre : ' + l.category_label,
    () => {
      toggle(local.following, l.category);
      details(l);
    },
  );
  modal(
    l.title,
    photo(l),
    el('strong', amount(l)),
    l.city + ' · ' + condition(l) + ' · ' + l.quantity + ' ' + l.unit + distance(l),
    l.description,
    ...(l.lat != null ? [routeLink(l)] : []),
    button('Écrire au vendeur', () => conversation(l), 'primary'),
    'Frais de mise en relation : ' +
      money(l.estimated_fee ?? Math.round(price(l) / 20)) +
      ' (5 %). Le bien se règle directement au vendeur.',
    ...(auction(l)
      ? [
          'Clôture : ' + new Date(l.ends_at).toLocaleString('fr-FR'),
          button('Faire une offre', () => bid(l), 'primary'),
        ]
      : [
          button('Vérifier le lot et le budget', () => directSummary(l)),
          'Réservation et paiement en ligne indisponibles. Un message ne bloque pas le lot.',
          button('Me renseigner sur ce lot', () => contactLot(l), 'primary'),
        ]),
    button('Signaler cette annonce', () => reportLot(l)),
    follow,
  );
}
// Consultation seule : aucun formulaire de paiement ou de saisie de code Mobile Money.
async function showQuote(r) {
  const back = button('Mes achats', () => portfolio('buy'));
  try {
    const quote = await get('payments/quote?reservation=' + encodeURIComponent(r.reservation_id));
    modal(
      'Détail des frais',
      el('strong', r.title),
      'Prix du bien entre particuliers : ' + money(quote.base),
      el('strong', 'Frais de contact (' + quote.rate / 100 + ' %) : ' + money(quote.amount)),
      'Échéance : ' + new Date(quote.deadline).toLocaleString('fr-FR'),
      quote.eligible
        ? 'Encaissement indisponible.'
        : 'Cette réservation ne permet pas de règlement.',
      'Ce devis ne vaut pas reçu. Ne communiquez jamais votre code Mobile Money.',
      back,
    );
  } catch {
    modal('Devis indisponible', 'Actualisez vos achats ou reconnectez-vous.', back);
  }
}
async function directSummary(l) {
  if (!account.email) return auth(false, () => directSummary(l));
  try {
    const response = await fetch('/api/direct-summary?id=' + l.id, {
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    modal(
      'Budget de la vente directe',
      el('strong', result.title),
      Number(result.quantity).toLocaleString('fr-FR') + ' ' + result.unit + ' · Lot entier',
      'Prix à régler au vendeur : ' + money(result.price),
      'Accès au contact (5 %) : ' + money(result.fee),
      el('strong', 'Total indicatif : ' + money(result.total)),
      'Ce lot est publié. Ce calcul ne réserve rien. Le paiement en ligne est indisponible.',
      button('Écrire au vendeur', () => conversation({ id: l.id, title: result.title }), 'primary'),
      button('Revenir au catalogue', () => {
        dialog.close();
        void load();
      }),
    );
  } catch (error) {
    modal(
      'Budget indisponible',
      error.name === 'Error' ? error.message : 'Impossible de vérifier le lot.',
      button('Actualiser le catalogue', () => {
        dialog.close();
        void load();
      }),
    );
  }
}
function sellerPhone() {
  const back = button('Mon compte', actions.profile);
  if (!account.sms)
    return modal(
      'Téléphone vendeur',
      'La vérification par SMS n’est pas encore disponible. Aucun numéro n’est demandé.',
      back,
    );
  const phone = field('Mobile camerounais', 'tel');
  phone.lastChild.placeholder = '+237 6XX XX XX XX';
  modal(
    'Téléphone vendeur',
    'Votre numéro sera transmis à Twilio pour vérifier que vous pouvez recevoir un SMS. Il ne sera pas affiché dans le catalogue.',
    form([phone], 'Recevoir un code', async (phone) => {
      await post('phone/start', { phone });
      const code = field('Code reçu par SMS');
      Object.assign(code.lastChild, {
        inputMode: 'numeric',
        autocomplete: 'one-time-code',
        pattern: '[0-9]{4,10}',
        maxLength: 10,
      });
      modal(
        'Confirmer mon téléphone',
        'Saisissez le code sous 10 minutes. Ne le partagez avec personne.',
        form([code], 'Confirmer', async (code) => {
          await post('phone/check', { code });
          account = await get('session');
          actions.profile();
        }),
        button('Demander un autre code', sellerPhone),
        back,
      );
    }),
    back,
  );
}
function contactLot(l) {
  dialog.close();
  startRequest('Assistance', 'Concernant ' + l.title + ' : ');
}
// OWASP A06 : une même tentative garde sa clé de requête ; PostgreSQL arbitre les offres concurrentes.
function bid(l) {
  if (!account.email) return auth(false, () => bid(l));
  const value = field('Offre en FCFA', 'number', l.minimum),
    key = crypto.randomUUID();
  value.lastChild.min = l.minimum;
  value.lastChild.max = 1e12;
  const fees = el('p');
  value.lastChild.oninput = () =>
    (fees.textContent = 'Frais potentiels : ' + money(Math.round(value.lastChild.value / 20)));
  value.lastChild.oninput();
  modal(
    'Votre offre',
    l.title,
    'Minimum : ' + money(l.minimum) + ' · Pas : ' + money(l.increment_xaf),
    fees,
    form(
      [
        value,
        field(
          'Je comprends les frais de contact de 5 % et le délai prévu de 48 h. Paiement désactivé : aucun débit ni sanction automatique.',
          'checkbox',
        ),
      ],
      'Confirmer mon offre',
      async (amount) => {
        await post('bid', { auction: l.auction, key, amount: Number(amount), accepted: true });
        modal('Offre enregistrée', l.title + ' · ' + money(amount));
        load();
      },
    ),
  );
}
// Parcours vendeur : informations du lot, zone approximative et photo, puis dépôt en vérification.
function publish() {
  if (!account.email) return auth(false, actions.publish);
  const town = choice('Ville', Object.keys(cities)),
    picker = el('div', '', 'picker'),
    media = field('Photo JPG, PNG ou WebP · 2 Mo maximum', 'file');
  media.lastChild.accept = 'image/jpeg,image/png,image/webp';
  let position, point;
  const fields = [
    field('Titre'),
    choice(
      'Catégorie',
      categories.map((c) => c.label),
    ),
    town,
    choice('État', ['Neuf', 'Occasion']),
    field('Quantité', 'number', 1),
    field('Unité', 'text', 'pièce'),
    choice('Vente', ['Direct', 'Enchère']),
    field('Prix ou mise à prix (FCFA)', 'number'),
    field('Description et défauts'),
    media,
    el(
      'p',
      'Cliquez sur une zone de retrait approximative. Ne publiez pas votre adresse ni vos coordonnées.',
    ),
    picker,
  ];
  fields[4].lastChild.min = '0.001';
  fields[4].lastChild.step = '0.001';
  fields[7].lastChild.min = 20;
  modal(
    'Proposer un lot',
    form(
      fields,
      'Envoyer pour vérification',
      async (title, category, city, state, quantity, unit, type, price, description) => {
        if (!position) throw Error('Choisissez une zone sur la carte.');
        const file = media.lastChild.files[0];
        if (file.size > 2000000) throw Error('Photo trop volumineuse.');
        // Base64 permet de transporter les octets en JSON ; ce n’est ni du chiffrement ni une validation.
        const photo = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        // Le client ne choisit ni le vendeur ni le statut de publication.
        await post('publish', {
          title,
          category: categories.find((c) => c.label === category).slug,
          city,
          condition: state === 'Neuf' ? 'NEW' : 'USED',
          quantity: Number(quantity),
          unit,
          mode: type === 'Direct' ? 'DIRECT' : 'AUCTION',
          price: Number(price),
          description,
          photo,
          lat: position.lat,
          lng: position.lng,
        });
        modal(
          'Annonce reçue',
          'Votre lot est en attente de vérification. Retrouvez son statut dans Activité.',
        );
      },
    ),
  );
  const m = cityMap(picker, town.lastChild.value);
  town.lastChild.onchange = () => {
    m.setView(cities[town.lastChild.value], 12);
    point?.remove();
    position = null;
  };
  m.on('click', (e) => {
    position = e.latlng;
    point?.remove();
    point = L.circleMarker(position, { color: '#f28c28', fillOpacity: 1 }).addTo(m);
  });
  dialog.addEventListener('close', () => m.remove(), { once: true });
}
// La liste des fils vient de la session active, jamais d’un identifiant de compte fourni par le navigateur.
// Une fiche par lot : les échanges ne constituent ni une réservation ni un paiement.
function manageListing(r, retire = false) {
  const back = () => portfolio('sell');
  const fields = [];
  if (!retire) {
    const title = field('Titre', 'text', r.title),
      description = el('label', 'Description'),
      area = el('textarea'),
      quantity = field('Quantité du lot', 'number', r.quantity),
      unit = field('Unité', 'text', r.unit),
      price = field(
        r.mode === 'DIRECT' ? 'Prix du lot (FCFA)' : 'Mise à prix (FCFA)',
        'number',
        r.asking_price,
      );
    title.lastChild.maxLength = 100;
    Object.assign(area, { required: true, maxLength: 1200, rows: 4, value: r.description });
    description.append(area);
    Object.assign(quantity.lastChild, { min: '0.001', step: '0.001', max: '100000000' });
    unit.lastChild.maxLength = 24;
    Object.assign(price.lastChild, { min: '20', max: '1000000000000' });
    fields.push(title, description, quantity, unit, price);
  }
  modal(
    retire ? 'Retirer cette annonce ?' : 'Modifier mon annonce',
    r.title,
    retire
      ? 'Ce lot ne sera plus disponible. Son historique et les discussions seront conservés.'
      : 'Le lot entier sera soumis à une nouvelle vérification avant publication. Pour un stock épuisé, retirez l’annonce.',
    form(
      fields,
      retire ? 'Confirmer le retrait' : 'Envoyer en vérification',
      async (title, description, quantity, unit, price) => {
        const request = { id: r.id, version: r.version, status: r.status };
        await post(
          'manage-listing',
          retire
            ? { ...request, action: 'retire' }
            : {
                ...request,
                action: 'edit',
                title,
                description,
                unit,
                quantity: Number(quantity),
                price: Number(price),
              },
        );
        modal(
          retire ? 'Annonce retirée' : 'Annonce en vérification',
          button('Mes ventes', back, 'primary'),
        );
        void load();
      },
    ),
    button('Annuler', back),
  );
}
async function listingHistory(r, labels) {
  const back = button('Mes ventes', () => portfolio('sell'));
  try {
    const events = await get('listing-history?id=' + r.id);
    modal(
      'Historique du lot',
      r.title,
      ...events.map(
        (e) =>
          new Date(e.recorded_at).toLocaleString('fr-FR') +
          ' · V' +
          e.version +
          ' · ' +
          labels[e.status] +
          ' · ' +
          Number(e.quantity).toLocaleString('fr-FR') +
          ' ' +
          e.unit,
      ),
      back,
    );
  } catch {
    modal('Historique indisponible', 'Actualisez vos ventes.', back);
  }
}
async function portfolio(side) {
  const buying = side === 'buy';
  const title = buying ? 'Mes achats' : 'Mes ventes';
  if (!account.email) return auth(false, () => portfolio(side));
  const labels = {
    DRAFT: 'Brouillon',
    REVIEW: 'En vérification',
    PUBLISHED: 'Publié',
    RESERVED: 'Réservé',
    CONTACT_UNLOCKED: 'Contact accessible',
    HANDOVER_DECLARED: 'Remise déclarée',
    RETIRED: 'Retiré',
    EXPIRED: 'Expiré',
    REJECTED: 'Refusé',
    HELD: 'En attente',
    RECONCILING: 'En vérification',
    CANCELLED: 'Annulé',
    EXTERNAL_FAILED: 'Échec externe',
  };
  try {
    const rows = await get('portfolio?side=' + side);
    const cards = rows.map((r) => {
      const card = el('article', '', 'portfolio-card');
      const direct = r.mode === 'DIRECT';
      card.append(
        el('small', (direct ? 'Vente directe' : 'Enchère') + ' · ' + labels[r.status]),
        el('strong', r.title),
      );
      if (direct) card.append(el('span', money(r.direct_price_xaf)));
      if (!buying) {
        card.append(
          el(
            'span',
            'Quantité du lot : ' + Number(r.quantity).toLocaleString('fr-FR') + ' ' + r.unit,
          ),
        );
        if (
          r.asking_price &&
          !r.best &&
          ['REVIEW', 'PUBLISHED', 'REJECTED', 'RETIRED'].includes(r.status)
        ) {
          card.append(
            button(r.status === 'RETIRED' ? 'Remettre en vente' : 'Modifier le lot', () =>
              manageListing(r),
            ),
          );
          if (r.status !== 'RETIRED')
            card.append(button('Retirer du marché', () => manageListing(r, true)));
        } else if (r.best) card.append(el('small', 'Offre reçue : conditions verrouillées.'));
        card.append(button('Historique du lot', () => listingHistory(r, labels)));
      }
      if (r.ends_at && r.auction_state !== 'CANCELLED') {
        const open = r.auction_state === 'OPEN' && Date.parse(r.ends_at) > Date.now();
        card.append(
          el('span', r.best ? 'Meilleure offre : ' + money(r.best) : 'Aucune offre'),
          el('small', 'Clôture : ' + new Date(r.ends_at).toLocaleString('fr-FR')),
        );
        if (r.mine)
          card.append(
            el(
              'span',
              'Mon offre : ' +
                money(r.mine) +
                (open ? (r.mine === r.best ? ' · En tête' : ' · Dépassée') : ''),
            ),
          );
      }
      if (r.reservation) {
        if (buying && r.reservation_id) card.append(button('Détail des frais', () => showQuote(r)));
        card.append(
          el('span', 'Réservation : ' + labels[r.reservation]),
          el(
            'small',
            'Frais de contact : ' +
              money(r.fee_xaf) +
              ' · Échéance : ' +
              new Date(r.deadline_at).toLocaleString('fr-FR'),
          ),
        );
      }
      const lot = lots.find((l) => l.id === r.id);
      if (lot && r.status === 'PUBLISHED' && buying)
        card.append(button('Voir le lot', () => details(lot)));
      if (r.discussions === 1)
        card.append(button('Reprendre la discussion', () => conversation(r, r.thread)));
      if (r.discussions > 1)
        card.append(button('Ouvrir la messagerie (' + r.discussions + ')', inbox));
      if (r.discussions || r.reservation)
        card.append(button('Déclarer un litige', () => reportLot(r, true)));
      return card;
    });
    modal(
      title,
      'Les 50 derniers lots concernés. Seule une réservation confirmée bloque un lot.',
      ...(cards.length
        ? cards
        : [
            buying ? 'Aucune discussion, offre ou réservation.' : 'Aucune annonce déposée.',
            buying
              ? button(
                  'Explorer le catalogue',
                  () => {
                    dialog.close();
                    actions.search();
                  },
                  'primary',
                )
              : button('Publier une annonce', publish, 'primary'),
          ]),
      button('Actualiser', () => portfolio(side)),
      button('Mon compte', actions.profile),
    );
  } catch {
    modal(
      title,
      'Impossible de charger votre suivi.',
      button('Réessayer', () => portfolio(side)),
    );
  }
}
async function inbox() {
  if (!account.email) return auth(false, inbox);
  try {
    const list = await get('messages');
    modal(
      'Messagerie',
      ...(list.length
        ? list.map((t) =>
            button(
              t.title +
                ' · ' +
                (t.buying ? 'Achat' : 'Vente') +
                ' · ' +
                new Date(t.latest).toLocaleDateString('fr-FR'),
              () => conversation(t, t.id),
            ),
          )
        : ['Aucune conversation. Ouvrez une annonce pour écrire au vendeur.']),
      button('Actualiser', inbox),
    );
  } catch {
    modal('Messagerie', 'Impossible de charger les messages. Vérifiez votre connexion.');
  }
}
// Le premier message désigne le lot ; les suivants utilisent le fil créé par le serveur.
async function conversation(l, id) {
  if (!account.email) return auth(false, () => conversation(l, id));
  const history = el('div', '', 'thread'),
    box = el('label', 'Votre message'),
    input = el('textarea');
  input.required = true;
  input.maxLength = 1200;
  input.rows = 3;
  box.append(input);
  async function refresh() {
    try {
      const rows = await get('messages?id=' + id);
      history.replaceChildren(
        ...rows.map((m) => {
          const bubble = el('p', m.body, m.mine ? 'mine' : '');
          bubble.append(
            el(
              'small',
              (m.mine ? 'Vous' : 'Interlocuteur') +
                ' · ' +
                new Date(m.sent_at).toLocaleString('fr-FR'),
            ),
          );
          return bubble;
        }),
      );
      history.scrollTop = history.scrollHeight;
    } catch {
      history.textContent = 'Conversation indisponible.';
    }
  }
  modal(
    l.title,
    el('small', 'Ne communiquez ni coordonnées ni codes. Les 100 derniers messages sont affichés.'),
    history,
    form([box], 'Envoyer', async (body) => {
      const result = await post('messages', id ? { thread: id, body } : { listing: l.id, body });
      id = result.thread;
      input.value = '';
      await refresh();
    }),
    button('Toutes les conversations', inbox),
  );
  if (id) await refresh();
  // Arrêter les lectures dès que le dialogue est fermé ou son contenu remplacé.
  const timer = setInterval(() => {
    if (!history.isConnected || !dialog.open) clearInterval(timer);
    else if (id && !document.hidden) refresh();
  }, 8000);
}
function chat() {
  dialog.close();
  openQemat();
}
// Point de liaison avec data-action dans index.html : plusieurs boutons peuvent partager un même parcours.
function updateBell() {
  for (const bell of document.querySelectorAll('[data-action="activity"]')) {
    let badge = bell.querySelector('.unread');
    if (!badge) {
      badge = el('span', '', 'unread');
      bell.append(badge);
    }
    badge.hidden = !account.unread;
    badge.textContent = account.unread > 99 ? '99+' : String(account.unread || 0);
    bell.setAttribute('aria-label', 'Notifications : ' + (account.unread || 0) + ' non lues');
  }
}
const reportStates = {
  OPEN: 'Ouvert',
  IN_REVIEW: 'En examen',
  RESOLVED: 'Résolu',
  DISMISSED: 'Classé sans suite',
};
async function reports() {
  try {
    const rows = await get('reports');
    modal(
      'Mes signalements',
      ...(rows.length
        ? rows.map(
            (r) =>
              r.title +
              ' · ' +
              r.reason_code +
              ' · ' +
              reportStates[r.status] +
              ' · ' +
              new Date(r.created_at).toLocaleDateString('fr-FR'),
          )
        : ['Aucun dossier.']),
      button('Mon compte', actions.profile),
    );
  } catch {
    modal('Signalements indisponibles', 'Reconnectez-vous ou réessayez plus tard.');
  }
}
function reportLot(l, dispute = false) {
  if (!account.email) return auth(false, () => reportLot(l, dispute));
  const reason = choice('Motif', [
    'Fraude',
    'Annonce trompeuse',
    'Produit dangereux',
    'Litige',
    'Autre',
  ]);
  if (dispute) reason.lastChild.value = 'Litige';
  const details = el('label', 'Que s’est-il passé ?'),
    area = el('textarea');
  Object.assign(area, { required: true, maxLength: 1200, rows: 4 });
  details.append(area);
  modal(
    dispute ? 'Déclarer un litige' : 'Signaler une annonce',
    l.title,
    'Décrivez les faits sans coordonnées, codes de paiement ni données sensibles.',
    form([reason, details], 'Transmettre à la modération', async (reason, details) => {
      await post('reports', { listing: l.id, reason, details });
      modal(
        'Dossier enregistré',
        'Suivez son traitement dans votre compte.',
        button('Mes signalements', reports),
      );
    }),
  );
}
async function notifications() {
  if (!account.email) return auth(false, notifications);
  const titles = {
    MESSAGE: 'Nouveau message',
    BID: 'Nouvelle offre reçue',
    LISTING_PUBLISHED: 'Annonce publiée',
    LISTING_REJECTED: 'Annonce refusée',
    AUCTION_WINNER: 'Meilleure offre retenue · paiement inactif',
    EXPIRED_NO_PENALTY: 'Réservation expirée sans frais ni sanction',
    LOT_REOPENED: 'Réservation terminée · lot remis en vente',
    AUCTION_CLOSED: 'Enchère clôturée avec offre',
    AUCTION_NOT_WON: 'Enchère non remportée',
    NO_BID: 'Enchère terminée sans offre',
    REPORT_IN_REVIEW: 'Dossier en examen',
    REPORT_RESOLVED: 'Dossier résolu',
    REPORT_DISMISSED: 'Dossier classé sans suite',
  };
  try {
    const rows = await get('notifications'),
      ids = rows.filter((r) => !r.read_at).map((r) => r.id);
    const cards = rows.map((r) => {
      const kind = r.event_type;
      const go =
        kind === 'MESSAGE'
          ? inbox
          : kind.startsWith('REPORT_')
            ? reports
            : () =>
                portfolio(
                  ['AUCTION_WINNER', 'AUCTION_NOT_WON', 'EXPIRED_NO_PENALTY'].includes(kind)
                    ? 'buy'
                    : 'sell',
                );
      return button(
        (r.read_at ? '' : '● ') +
          (titles[kind] || 'Mise à jour') +
          ' · ' +
          new Date(r.due_at).toLocaleString('fr-FR'),
        go,
      );
    });
    modal(
      'Notifications',
      ...(ids.length
        ? [
            form([], 'Marquer les alertes affichées comme lues', async () => {
              await post('notifications/read', { ids });
              account = await get('session');
              updateBell();
              await notifications();
            }),
          ]
        : []),
      ...(cards.length ? cards : ['Aucune notification.']),
      button('Voir mon activité', actions.activity),
    );
  } catch {
    modal(
      'Notifications indisponibles',
      'Réessayez plus tard.',
      button('Réessayer', notifications),
    );
  }
}
const actions = {
  messages: inbox,
  home() {
    query.value = city.value = mode.value = category = '';
    order.value = 'recent';
    filter();
    window.scrollTo(0, 0);
  },
  search() {
    query.focus();
    query.scrollIntoView({ block: 'center' });
  },
  direct() {
    actions.home();
    mode.value = 'DIRECT';
    filter();
    $('#categories').scrollIntoView();
  },
  auction() {
    actions.home();
    mode.value = 'AUCTION';
    filter();
    $('#categories').scrollIntoView();
  },
  favorites() {
    collection(
      'Favoris',
      lots.filter((l) => local.favorites.includes(l.id)),
    );
  },
  subscriptions() {
    collection(
      'Abonnements',
      lots.filter((l) => local.following.includes(l.category)),
    );
  },
  publish,
  chat,
  async activity() {
    if (!account.email) return auth(false, actions.activity);
    try {
      const rows = await get('activity');
      modal(
        'Activité',
        ...(rows.length
          ? rows.map(
              (r) =>
                r.title +
                ' · ' +
                ({ REVIEW: 'En vérification', PUBLISHED: 'Publié', REJECTED: 'Refusé' }[r.state] ||
                  r.state),
            )
          : ['Aucune annonce ou offre pour le moment.']),
        button('Historique sur cet appareil', () =>
          collection(
            'Historique',
            lots.filter((l) => local.seen.includes(l.id)),
          ),
        ),
      );
    } catch {
      modal(
        'Activité',
        'Session expirée ou service indisponible.',
        button('Se connecter', () => auth()),
      );
    }
  },
  profile() {
    if (!account.email) return auth();
    modal(
      'Mon compte',
      account.email,
      ...(account.verified
        ? [el('small', 'Adresse confirmée')]
        : account.mail
          ? [button('Confirmer mon adresse', () => mailCode(account.email, false, false))]
          : [el('small', 'Confirmation par e-mail indisponible')]),
      el('small', 'Référence du compte : ' + account.reference),
      ...(account.admin
        ? [button('Administration', () => location.assign('/admin'), 'primary')]
        : []),
      button('Mes achats', () => portfolio('buy')),
      button('Mes ventes', () => portfolio('sell')),
      account.phoneVerified
        ? el('small', 'Téléphone vendeur vérifié')
        : button('Vérifier mon téléphone vendeur', sellerPhone),
      button('Messagerie', inbox),
      button('Activité', actions.activity),
      button('Mes signalements', reports),
      button('Favoris sur cet appareil', actions.favorites),
      button('Abonnements', actions.subscriptions),
      form([], 'Se déconnecter', async () => {
        await post('logout', {});
        location.reload();
      }),
    );
  },
  help() {
    modal(
      'Comment ça marche ?',
      'Comparez les lots près de votre chantier. En direct, le vendeur fixe le prix. Aux enchères, la meilleure offre à la clôture obtient la priorité.',
      'Les frais de 5 % couvrent uniquement l’accès au contact. QemWork ne vend, ne livre et ne garantit pas le produit. Vérifiez le bien et ne communiquez jamais vos codes de paiement.',
      button('Poser une question à Qemat', chat, 'primary'),
    );
  },
};
for (const b of document.querySelectorAll('[data-action]'))
  b.onclick = () => {
    const action = b.dataset.action;
    if (location.pathname !== '/' && ['home', 'search'].includes(action)) {
      location.href = action === 'search' ? '/#query' : '/';
      return;
    }
    if (ready && action === 'activity') notifications();
    else if (ready || ['chat', 'help', 'search', 'home'].includes(action)) actions[action]();
    else modal('Chargement', 'Le catalogue n’est pas encore disponible.');
  };
if (location.search === '?auth=failed')
  modal(
    'Connexion Google impossible',
    'Réessayez ou utilisez votre adresse e-mail et votre mot de passe.',
  );
// Après vérification de la session, permettre le retour vers la console depuis le bouton de connexion.
load().then(() => {
  if (location.search !== '?connexion=admin' || !ready) return;
  history.replaceState(null, '', '/');
  if (account.admin) location.replace('/admin');
  else
    auth(false, () => {
      if (account.admin) location.replace('/admin');
      else modal('Accès réservé', 'Ce compte ne dispose pas du rôle administrateur.');
    });
});
// Synchronisation périodique du catalogue visible, sans connexion temps réel permanente.
setInterval(() => {
  if (!document.hidden) load();
}, 15000);
