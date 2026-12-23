// Qemat est un panneau non modal : il ne bloque pas la consultation du catalogue.
const panel = $('#assistant'),
  launcher = $('#chat');
let topic = '',
  draft = null,
  busySending = false;
const feed = el('div', '', 'thread qemat'),
  toolsBar = el('div', '', 'suggestions'),
  compose = el('form', '', 'compose');
const promptBox = el('textarea'),
  sendButton = el('button', '➤', 'primary');
const topBar = el('div', '', 'qtop'),
  identity = el('div');
identity.append(el('strong', 'Qemat'), el('small', 'Assistant QemWork'));
const minimize = button('−', () => collapseChat()),
  clearChat = button('×', () => {
    if (busySending) return;
    draft = null;
    topic = '';
    feed.replaceChildren();
    resetChat();
    collapseChat();
  });
minimize.setAttribute('aria-label', 'Réduire Qemat');
clearChat.setAttribute('aria-label', 'Fermer et effacer la discussion');
topBar.append(identity, minimize, clearChat);
feed.setAttribute('role', 'log');
feed.setAttribute('aria-label', 'Conversation avec Qemat');
promptBox.rows = 1;
promptBox.required = true;
promptBox.autocomplete = 'off';
promptBox.setAttribute('aria-label', 'Votre message');
sendButton.setAttribute('aria-label', 'Envoyer à Qemat');
compose.append(promptBox, sendButton);
panel.append(topBar, feed, toolsBar, compose);
// Afficher chaque intervention sous forme de texte et garder la plus récente visible.
function say(message, mine = false) {
  const bubble = el('p', message, mine ? 'mine' : '');
  feed.append(bubble);
  feed.scrollTop = feed.scrollHeight;
  return bubble;
}
// Sortir du mode demande et remettre les pièces facultatives à zéro.
function resetChat() {
  draft = null;
  promptBox.value = '';
  promptBox.placeholder = 'Votre question…';
  promptBox.maxLength = 300;
  compose.hidden = false;
  if (!feed.children.length)
    say(
      'Bonjour ! Je suis Qemat. Que voulez-vous acheter ou vendre ? Je ne demande aucune donnée sensible. Ne partagez ni code, ni pièce d’identité, ni coordonnées bancaires.',
    );
  toolsBar.replaceChildren(
    button('Les frais', () => answer('Quels frais ?')),
    button('Vendre', () => answer('Comment vendre ?')),
    button('Écrire à l’équipe', () => startRequest('Assistance')),
  );
}
// Réduire conserve le fil en mémoire, contrairement au bouton de fermeture.
function collapseChat() {
  panel.hidden = true;
  launcher.setAttribute('aria-expanded', 'false');
  launcher.focus({ preventScroll: true });
}
function openQemat() {
  if (!feed.children.length) resetChat();
  panel.hidden = false;
  launcher.setAttribute('aria-expanded', 'true');
  feed.scrollTop = feed.scrollHeight;
}
panel.onkeydown = (e) => {
  if (e.key === 'Escape') collapseChat();
};
// Le guide répond sans envoyer le fil au serveur. Seule la demande confirmée est transmise.
function answer(question) {
  say(question, true);
  const reply = qematReply(question, topic);
  topic = reply.topic;
  const bubble = say(reply.text);
  if (reply.action)
    bubble.append(
      button(reply.label, () => {
        if (draft || busySending) return;
        collapseChat();
        reply.action();
      }),
    );
  feed.scrollTop = feed.scrollHeight;
}
// Minimisation : demander une adresse de réponse uniquement au visiteur sans session.
function startRequest(reason, prefix = '') {
  openQemat();
  if (draft || busySending) return;
  draft = { reason, files: [], signedIn: !!account.email };
  say(
    reason === 'Publicité'
      ? 'Quel produit souhaitez-vous mettre en avant ? Précisez les dates envisagées si vous les connaissez.'
      : 'Que souhaitez-vous transmettre à notre équipe ? Seule votre prochaine réponse sera envoyée après confirmation.',
  );
  promptBox.value = prefix;
  promptBox.maxLength = 1500;
  promptBox.placeholder = 'Votre demande…';
  toolsBar.replaceChildren(button('Annuler', cancelRequest));
  promptBox.focus({ preventScroll: true });
}
function cancelRequest() {
  if (!busySending) {
    resetChat();
    say('Demande annulée. Rien n’a été envoyé.');
  }
}
// Ce filtre est un rappel, pas une détection exhaustive des informations confidentielles.
const sensitive = /(?:\d[ -]*){13,19}|(?:mot de passe|code pin|otp)\s*[:=]/i;
// Deux parcours : question locale ou préparation explicite d’une demande pour l’équipe.
compose.onsubmit = (e) => {
  e.preventDefault();
  const value = promptBox.value.trim();
  if (!value || busySending || compose.hidden) return;
  if (sensitive.test(value)) {
    say('Retirez les données sensibles avant de continuer.');
    promptBox.value = '';
    return;
  }
  if (!draft) {
    answer(value);
    promptBox.value = '';
    return;
  }
  if (!draft.message) {
    if (/[<>]/.test(value)) {
      say('Utilisez du texte simple, sans chevrons.');
      return;
    }
    draft.message = value;
    promptBox.value = '';
    if (!draft.signedIn) {
      say('À quelle adresse e-mail pouvons-nous répondre ? Pas besoin de nom ni de téléphone.');
      promptBox.placeholder = 'Votre e-mail de réponse';
      promptBox.maxLength = 254;
      return;
    }
  } else {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      say('Vérifiez votre adresse e-mail.');
      return;
    }
    draft.email = value;
    promptBox.value = '';
  }
  compose.hidden = true;
  say(
    'À envoyer : ' +
      draft.message +
      '\nRéponse : ' +
      (draft.signedIn ? 'adresse du compte' : draft.email) +
      '.',
  );
  say(
    'Si nécessaire, joignez jusqu’à 3 fichiers de 2 Mo chacun. JPEG, PNG, PDF texte (20 pages) ou Word DOCX. Seul le texte des documents est transmis à l’équipe après conversion. Masquez toute information sensible.',
  );
  attachments();
};
promptBox.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    compose.requestSubmit();
  }
};
// Les limites sont annoncées avant l’envoi et contrôlées indépendamment dans le backend.
function attachments() {
  const picker = el('input');
  picker.type = 'file';
  picker.multiple = true;
  picker.hidden = true;
  picker.accept = '.jpeg,.jpg,.png,.pdf,.docx';
  const attach = button('＋ Joindre', () => picker.click());
  attach.disabled = draft.files.length >= 3;
  const error = el('small');
  error.setAttribute('role', 'status');
  picker.onchange = () => {
    const files = [...picker.files];
    picker.value = '';
    if (files.length + draft.files.length > 3) {
      error.textContent = 'Trois fichiers maximum.';
      return;
    }
    if (
      files.some((f) => !f.size || f.size > 2000000 || !/[.](jpe?g|png|pdf|docx)$/i.test(f.name))
    ) {
      error.textContent = 'Format non accepté ou taille supérieure à 2 Mo.';
      return;
    }
    draft.files.push(...files);
    attachments();
  };
  const list = draft.files.map((file, i) =>
    button(file.name + ' ×', () => {
      draft.files.splice(i, 1);
      attachments();
    }),
  );
  toolsBar.replaceChildren(
    ...list,
    picker,
    attach,
    button('Annuler', cancelRequest),
    button('Confirmer l’envoi', () => submitRequest(error), 'primary'),
    error,
  );
}
// Empêcher une deuxième soumission pendant la conversion des fichiers et la requête HTTP.
async function submitRequest(error) {
  if (busySending) return;
  busySending = true;
  clearChat.disabled = true;
  for (const b of toolsBar.querySelectorAll('button')) b.disabled = true;
  error.textContent = 'Envoi sécurisé en cours…';
  try {
    const files = [];
    for (const file of draft.files) {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      files.push({ type: file.name.split('.').pop().toLowerCase().replace(/^jpg$/, 'jpeg'), data });
    }
    const { reason, message, email } = draft;
    // Ne joindre que la demande, le motif, les pièces sélectionnées et l’adresse si nécessaire.
    const result = await post('contact', { channel: 'qemat', reason, message, email, files });
    resetChat();
    say(
      'Demande enregistrée. Référence : ' +
        result.id +
        (result.mailed
          ? ' · Accusé confié au serveur de messagerie.'
          : ' · Accusé par e-mail non envoyé.'),
    );
  } catch (err) {
    attachments();
    say(err.name === 'Error' ? err.message : 'Envoi non confirmé. Vérifiez la connexion.');
  } finally {
    busySending = false;
    clearChat.disabled = false;
  }
}
$('#writeTeam').onclick = () => startRequest('Assistance');
$('#advertise').onclick = () => startRequest('Publicité');
if (location.pathname === '/') {
  const photos = [];
  // Les campagnes validées restent indépendantes des visuels ajoutés manuellement.
  Promise.all([galleryItems, get('banners').catch(() => [])])
    .then(([gallery, campaigns]) => {
      const items = [
        ...campaigns.map((c) => ({ ...c, campaign: true })),
        ...gallery.filter((r) => r.area === 'ad'),
      ];
      if (!items.length) {
        $('#adPhotos').hidden = true;
        $('.adbar').hidden = true;
        return;
      }
      const banners = items.map(({ id, alt, campaign, illustration }) => {
        const img = el('img');
        img.src = (campaign ? '/api/banner?id=' : '/api/visual?id=') + id;
        img.alt = alt || 'Publicité';
        img.dataset.label = illustration
          ? 'Visuel illustratif · Diffusion sur demande, après validation.'
          : 'Publicité · ' + img.alt;
        return img;
      });
      photos.splice(0, photos.length, ...banners);
      $('#adPhotos').replaceChildren(...photos);
      pause.hidden = photos.length === 1;
      currentAd = 0;
      refreshAd();
    })
    .catch(() => {});
  let currentAd = 0,
    stopped = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pause = $('#adPause');
  function refreshAd() {
    if (!photos.length) return;
    $('.adbar small').textContent = photos[currentAd].dataset.label;
    photos.forEach((img, i) => {
      img.classList.toggle('active', i === currentAd);
      img.setAttribute('aria-hidden', i !== currentAd);
    });
    pause.textContent =
      currentAd + 1 + ' / ' + photos.length + ' · ' + (stopped ? 'Reprendre' : 'Pause');
  }
  pause.onclick = () => {
    stopped = !stopped;
    refreshAd();
  };
  refreshAd();
  setInterval(() => {
    if (photos.length > 1 && !stopped && !document.hidden) {
      currentAd = (currentAd + 1) % photos.length;
      refreshAd();
    }
  }, 6100);
  // Déclencher chaque animation une seule fois à l’entrée dans la zone visible.
  const observer = new IntersectionObserver((entries) => {
    for (const item of entries)
      if (item.isIntersecting) {
        item.target.classList.add('rise');
        observer.unobserve(item.target);
      }
  });
  document.querySelectorAll('.benefits article,.service').forEach((n) => observer.observe(n));
}
