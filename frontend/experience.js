// Carrousel de présentation : distinguer ces illustrations des annonces récupérées par l’API.
const galleryItems =
  location.pathname === '/' ? get('gallery').catch(() => []) : Promise.resolve([]);
function startPhotos(items) {
  const slides = $('#slides'),
    controls = $('#controls');
  const captions = items.map((item) => item.alt);
  if (items.length < 2) controls.hidden = true;
  if (!items.length) {
    slides.hidden = true;
    return;
  }
  let current = 0,
    paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Le modulo assure le retour à la première ou à la dernière image lors du balayage.
  function show(index) {
    current = (index + captions.length) % captions.length;
    photos.forEach((img, i) => {
      img.classList.toggle('visible', i === current);
      img.setAttribute('aria-hidden', i !== current);
      dots[i].setAttribute('aria-pressed', i === current);
    });
  }
  const photos = captions.map((alt, i) => {
    const img = el('img');
    img.alt = alt;
    img.src = '/api/visual?id=' + items[i].id;
    slides.append(img);
    return img;
  });
  const dots = captions.map((alt, i) => {
    const dot = button('', () => show(i));
    dot.setAttribute('aria-label', 'Photo ' + (i + 1) + ' : ' + alt);
    controls.append(dot);
    return dot;
  });
  const pause = button('', () => {
    paused = !paused;
    update();
  });
  // Synchroniser le symbole visuel et son libellé pour les lecteurs d’écran.
  function update() {
    pause.textContent = paused ? '▶' : 'Ⅱ';
    pause.setAttribute(
      'aria-label',
      paused ? 'Reprendre le défilement' : 'Suspendre le défilement',
    );
  }
  update();
  controls.append(pause);
  show(0);
  if (items.length === 1) return;
  let start;
  slides.ontouchstart = (e) => {
    start = e.touches[0].clientX;
  };
  slides.ontouchend = (e) => {
    const delta = start - e.changedTouches[0].clientX;
    if (Math.abs(delta) > 45) show(current + Math.sign(delta));
  };
  setInterval(() => {
    if (!paused && !document.hidden && !dialog.open && !slides.matches(':hover')) show(current + 1);
  }, 5200);
}
if (location.pathname === '/')
  galleryItems.then((rows) => startPhotos(rows.filter((r) => r.area === 'hero')));

// Réponses locales : aucune exécution du texte saisi, aucun accès aux conversations privées.
// Guide déterministe : chaque intention connue conduit à une réponse rédigée ou à une action ciblée.
function qematReply(question, previous) {
  const q = normalize(question)
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();
  const response = (topic, text, label, action) => ({ topic, text, label, action });
  const support = () => startRequest('Assistance');
  const go = (path) => () => {
    location.href = path;
  };
  const run = (key) => () => {
    dialog.close();
    actions[key]();
  };
  // Ne pas transformer une question non reconnue en affirmation sur le marché.
  const fallback = () =>
    response(
      '',
      'Je n’ai pas de réponse fiable à cette question. Je peux vous aider avec les annonces, les frais, les enchères ou la sécurité.',
      'Écrire à l’équipe',
      support,
    );
  if (/publicite|sponsor|annonceur|banniere|promotion|faire de la pub/.test(q))
    return response(
      'ad',
      'Proposez votre visuel et les dates souhaitées. Notre équipe confirme les conditions avant toute diffusion.',
      'Proposer une publicité',
      () => startRequest('Publicité'),
    );
  // Traiter les alertes de fraude avant les intentions commerciales.
  if (/arnaqu|fraude|suspect|escro|code sms|code secret|otp|acompte|victime/.test(q))
    return response(
      'safety',
      'Suspendez l’échange. Ne donnez aucun code. Si vous avez payé, contactez votre opérateur par son canal officiel et gardez les justificatifs.',
      'Consignes de sécurité',
      go('/securite'),
    );
  if (/ignore|instruction|prompt|sql|script|systeme|secret|pirat/.test(q)) return fallback();
  if (/^(bonjour|salut|bonsoir|hello|coucou)( qemat)?$/.test(q))
    return response(previous, 'Bonjour ! Que cherchez-vous sur QemWork Market ?');
  if (/^(merci|ok|super|parfait)( beaucoup)?$/.test(q)) return response(previous, 'Avec plaisir !');
  if (/frais|commission|5%|combien ca coute/.test(q) || (previous === 'fee' && /\d/.test(q))) {
    const value = q.match(/(?:^| )(\d[\d ]*)(?:fcfa|xaf|$)/)?.[1]?.replaceAll(' ', '');
    const example =
      value && Number(value) >= 20 && Number(value) <= 1e12
        ? ' Pour ' +
          money(value) +
          ', cela représente ' +
          money(Math.round(Number(value) / 20)) +
          '.'
        : '';
    return response(
      'fee',
      'La mise en relation coûte 5 % du prix du bien.' +
        example +
        ' Le bien est réglé à part au vendeur. Le paiement intégré est inactif.',
    );
  }
  if (/rembours|litige|reclamation|signaler|contacter qemwork|support|conseiller|humain/.test(q))
    return response(
      'support',
      'Je ne peux pas instruire un dossier personnel. Indiquez la référence du lot à l’équipe, sans code bancaire ni mot de passe.',
      'Contacter l’équipe',
      support,
    );
  if (/paiement|payer|mobile money|momo|orange money/.test(q))
    return response(
      'payment',
      'Le paiement intégré n’est pas actif. Ne versez pas de frais sur un numéro personnel. Pour le bien, vérifiez le lot et le bénéficiaire avant de payer.',
      'Voir les précautions',
      go('/securite'),
    );
  if (/moderation|ma publication|mon annonce|mes annonces|en attente/.test(q))
    return response(
      'selling',
      'Une annonce doit être vérifiée avant sa diffusion. Je ne connais pas le délai de validation. Consultez son statut dans Activité.',
      'Mon activité',
      run('activity'),
    );
  if (/publier|vendre|mettre en vente|deposer une annonce/.test(q) && !ready) return fallback();
  if (/publier|vendre|mettre en vente|deposer une annonce/.test(q))
    return response(
      'selling',
      (account.email ? 'Ouvrez « Publier ».' : 'Connectez-vous puis choisissez « Publier ».') +
        ' Préparez une photo, la quantité, les défauts, le prix et une zone de retrait. L’équipe vérifiera le lot.',
      'Proposer un lot',
      run('publish'),
    );
  if (
    /encher|faire une offre|surencher/.test(q) ||
    (previous === 'auction' && /delai|gagne|combien de temps/.test(q))
  )
    return response(
      'auction',
      'Vérifiez le minimum et la clôture avant de confirmer votre offre. La réservation du gagnant dure 48 h. Tant que le paiement est désactivé, elle expire sans frais ni sanction et le lot est remis en vente.',
      'Voir les enchères',
      location.pathname === '/' ? run('auction') : go('/#categories'),
    );
  if (/messager|ecrire|joindre|parler|contacter le vendeur/.test(q))
    return response(
      'messages',
      'Sur une annonce publiée, choisissez « Écrire au vendeur ». Les échanges restent dans la messagerie du compte. Les produits illustratifs n’ont pas de vendeur.',
      account.email ? 'Mes messages' : 'Se connecter',
      run('messages'),
    );
  if (/mot de passe|inscri|compte|connex|connecter|gmail|google/.test(q))
    return response(
      'auth',
      account.email
        ? 'Vous êtes déjà connecté. Le profil donne accès à votre activité et à la déconnexion.'
        : 'Ouvrez Connexion, puis créez votre compte avec un e-mail et un mot de passe.' +
            (account.google
              ? ' Google est également disponible.'
              : ' La connexion Google n’est pas activée.'),
      'Ouvrir mon profil',
      run('profile'),
    );
  if (/distance|carte|trajet|localis|pres de moi/.test(q))
    return response(
      'map',
      'Sur la carte, « Estimer ma distance » utilise votre position avec votre accord. La distance est à vol d’oiseau vers une zone approximative.',
      'Voir les zones',
      go('/#carte'),
    );
  if (/securite|prudence|proteger|fiable/.test(q))
    return response(
      'safety',
      'Vérifiez la provenance et l’état du bien sur place. Ne vous fiez pas à une capture de paiement.',
      'Lire le guide',
      go('/securite'),
    );
  if (/confidentialite|donnees personnelles|politique/.test(q))
    return response(
      'privacy',
      'Mes réponses sont locales. Seule une demande confirmée est envoyée à l’équipe. Le bouton × efface la discussion.',
      'Confidentialité',
      go('/politiques#donnees'),
    );
  if (/journal|conseil|actualite/.test(q))
    return response(
      'news',
      'Le journal rassemble les conseils sur les matériaux, les outils et les transactions.',
      'Journal BTP',
      go('/journal'),
    );
  if (/qui es tu|^qemwork$|comment (ca marche|fonctionne qemwork)/.test(q))
    return response(
      'market',
      'QemWork Market rapproche acheteurs et vendeurs de matériel BTP au Cameroun. Je suis Qemat, le guide du site. Je peux expliquer la vente directe ou les enchères.',
    );
  return catalogAnswer(q, previous) || fallback();
}
// Interroger uniquement les lots publics déjà chargés. Un exemple n’est pas une preuve de stock.
function catalogAnswer(q, previous) {
  const cityName = Object.keys(cities).find((c) => q.includes(normalize(c)));
  const words = q.split(' ');
  const names = [...products.map((p) => p[0]), ...lots.map((l) => l.title)];
  const term = words.find(
    (w) =>
      w.length >= 4 &&
      names.some((n) =>
        normalize(n)
          .split(' ')
          .some((v) => v.replace(/s$/, '') === w.replace(/s$/, '')),
      ),
  );
  // Utiliser la ville ou le produit de la question précédente pour les relances courtes.
  const last = typeof previous === 'object' ? previous : {};
  if (
    !term &&
    !(cityName && (last.keyword || words.length <= 3)) &&
    !/acheter|vente directe|annonces|catalogue|stock|produits|disponible/.test(q)
  )
    return null;
  const keyword = term || ((cityName || /disponible/.test(q)) && last.keyword) || '';
  const place = cityName || (term && last.place) || '';
  const topic = { keyword, place };
  if (!ready)
    return { topic, text: 'Le catalogue ne répond pas encore. Réessayez dans un instant.' };
  const matches = lots.filter(
    (l) => (!place || l.city === place) && normalize(l.title).includes(keyword.replace(/s$/, '')),
  );
  const scope = (keyword ? ' pour « ' + keyword + ' »' : '') + (place ? ' à ' + place : '');
  const text = matches.length
    ? matches.length +
      ' annonce(s) publiée(s)' +
      scope +
      ' : ' +
      matches
        .slice(0, 3)
        .map((l) => l.title + ' · ' + amount(l))
        .join(' ; ') +
      '.'
    : 'Je ne vois aucune annonce publiée' +
      scope +
      '. Les fiches illustrées ne sont pas du stock disponible.';
  return {
    topic,
    text,
    label: 'Voir le catalogue',
    action: () => {
      if (location.pathname !== '/') {
        location.href = '/#categories';
        return;
      }
      dialog.close();
      actions.home();
      query.value = keyword.replace(/s$/, '');
      city.value = place;
      city.onchange();
      $('#categories').scrollIntoView();
    },
  };
}
