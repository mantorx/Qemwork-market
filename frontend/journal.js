// Les illustrations éditoriales ne constituent jamais des annonces commerciales.
// Trois groupes de sept fiches pédagogiques, sans identifiant de vendeur ni action de paiement.
const products = [
  [
    'Parpaings creux',
    '120 pièces · 15 × 20 × 40 cm',
    'Vérifiez les dimensions, les fissures et les conditions de transport.',
  ],
  [
    'Ciment en sacs',
    '10 sacs de 50 kg',
    'Demandez la référence, la date de fabrication et les conditions de stockage.',
  ],
  [
    'Tuiles en terre cuite',
    '250 pièces',
    'Identifiez le modèle et la compatibilité avec votre couverture.',
  ],
  [
    'Fers à béton',
    '30 barres · Ø 12 mm',
    'Demandez le certificat de nuance et contrôlez les longueurs.',
  ],
  ['Tubes PVC', '12 longueurs · Ø 100 mm', 'Comparez diamètre, usage et type de raccord.'],
  ['Planches de coffrage', '25 planches', 'Vérifiez rectitude, humidité et clous résiduels.'],
  ['Carrelage beige', '40 m² · 60 × 60 cm', 'Contrôlez la teinte et le calibre sur chaque carton.'],
  ['Perceuse sans fil', '18 V · 2 batteries', 'Testez chaque batterie et vérifiez le chargeur.'],
  ['Meuleuse d’angle', 'Disque 125 mm', 'Contrôlez le carter et la poignée avant tout essai.'],
  ['Marteau arrache-clou', 'Lot de 4', 'Vérifiez le maintien de la tête et du manche.'],
  [
    'Niveau à bulle',
    'Longueur 80 cm',
    'Retournez le niveau sur la même surface pour comparer les lectures.',
  ],
  ['Scie égoïne', 'Lame 50 cm', 'Inspectez les dents et le maintien de la poignée.'],
  ['Mètre ruban', 'Portée 8 m', 'Testez le frein et le retour du ruban.'],
  ['Truelles de maçon', '6 pièces', 'Vérifiez le raccord entre la lame et le manche.'],
  ['Bétonnière mobile', 'Cuve 160 L', 'Distinguez le volume de cuve du volume utile par gâchée.'],
  ['Brouette de chantier', 'Capacité 90 L', 'Examinez la roue, le châssis et les soudures.'],
  [
    'Échafaudage roulant',
    '2 modules',
    'Faites vérifier les garde-corps, la notice et la compatibilité des pièces.',
  ],
  [
    'Groupe électrogène',
    'Puissance 5 kVA',
    'Comparez puissance continue et puissance maximale sur la plaque.',
  ],
  ['Plaque vibrante', 'Classe 90 kg', 'Demandez historique d’entretien et état de la semelle.'],
  [
    'Échelle extensible',
    '3 plans',
    'Écartez tout modèle présentant des déformations ou des verrous cassés.',
  ],
  [
    'Pompe à eau',
    'Sortie 2 pouces',
    'Comparez le débit et la hauteur de refoulement à votre besoin.',
  ],
];
// Chaque article contient un thème, un titre, un numéro d’image, deux paragraphes et parfois une source.
const articles = [
  [
    'Actualité · 12 juin 2026',
    'Douala–Bangui : un programme pour le corridor',
    23,
    'La Banque mondiale a approuvé un programme de 1,12 milliard de dollars pour moderniser cet axe régional. La première phase, de 525 millions, vise notamment la réhabilitation d’infrastructures prioritaires et la sécurité routière.',
    'Pour un chantier, la leçon est logistique : demandez deux devis, départ dépôt et livré sur site. Faites préciser les frais de déchargement ainsi que les délais. Une approbation de financement ne signifie pas que les routes sont déjà rénovées.',
    'https://www.worldbank.org/en/news/press-release/2026/06/12/world-bank-approves-us-1-12-billion-program-to-modernize-the-douala-bangui-economic-corridor',
  ],
  [
    'Actualité · Dossier 2025',
    'Douala : les voies qui rejoignent le futur BRT',
    29,
    'Un avis de marché publié pour le projet de mobilité urbaine de Douala décrit trois lots de travaux sur près de 67 km de voies de rabattement. Ces voies servent à relier les quartiers au corridor principal.',
    'Avant de faire livrer une palette, vérifiez l’accessibilité de la rue avec le transporteur et convenez d’un point de repli. Cet avis décrit le programme des travaux, pas les déviations du jour. Consultez la commune pour les conditions de circulation.',
    'https://projects.worldbank.org/en/projects-operations/procurement-detail/OP00455239',
  ],
  [
    'Matériaux',
    'Un sac de ciment a-t-il pris l’humidité ?',
    1,
    'Demandez une photo de la référence et du marquage de fabrication. Inspectez les angles du sac, recherchez les traces d’eau et renseignez-vous sur le stockage : palette surélevée, local sec et protection contre la pluie.',
    'Un sac durci mérite d’être écarté et contrôlé. La photo ne prouve pas les performances du produit. Pour un élément porteur, faites confirmer la conformité par le responsable technique plutôt que de vous fier à une remise commerciale.',
  ],
  [
    'Matériaux',
    'Carrelage : acheter assez sans mélanger les lots',
    6,
    'Dessinez chaque pièce et calculez les surfaces séparément. Pour une pièce rectangulaire de 4 m sur 5 m, comptez 20 m² avant découpes. Si un carton couvre 1,44 m², il en faut au moins 14, sans marge.',
    'Ajoutez les pertes d’après le plan de pose du carreleur. Vérifiez le bain, le calibre et la référence sur tous les cartons. Gardez plusieurs carreaux du même lot pour les réparations.',
  ],
  [
    'Outillage',
    'Une perceuse d’occasion en quatre contrôles',
    7,
    'Demandez la référence exacte et la liste des accessoires. Hors tension, observez la coque, le mandrin et les contacts de batterie. Une coque fendue ou une batterie gonflée justifie d’interrompre l’essai.',
    'Faites tester séparément chaque batterie par une personne compétente, selon la notice. Comparez le prix du lot à celui d’un ensemble neuf équivalent en intégrant le coût d’un chargeur manquant.',
  ],
  [
    'Chantier',
    'Préparer le retrait de matériaux lourds',
    21,
    'Notez les dimensions du colis le plus long et la masse totale fournie par le vendeur. Demandez si le camion peut accéder au dépôt et qui assure le chargement. Vérifiez aussi l’accès à destination.',
    'Faites inscrire sur le devis la manutention, l’attente et les éventuels frais de deuxième passage. Confiez l’arrimage et le levage à un professionnel équipé. Refusez un chargement qui dépasse la capacité du véhicule.',
  ],
  [
    'Budget',
    'Comparer le vrai coût de deux lots',
    26,
    'Additionnez le bien, la mise en relation, le transport et la remise en état. Exemple de calcul : 100 000 FCFA pour le lot, 5 000 de frais, 12 000 de transport et 3 000 de réparation donnent 120 000 FCFA.',
    'Divisez ce total par la quantité réellement exploitable. Pour 80 unités utilisables, cela représente 1 500 FCFA par unité. Comparez cette valeur avec un devis neuf livré, pas avec un prix affiché hors transport.',
  ],
  [
    'Enchères',
    'Définir son plafond avant la première offre',
    22,
    'Partez de votre budget maximal, puis retirez le transport et les réparations. Si 105 000 FCFA restent disponibles pour le lot et les frais de 5 %, un plafond de 100 000 FCFA respecte votre limite.',
    'Consultez le pas minimum et l’échéance. Une offre plus élevée peut arriver pendant votre saisie : vérifiez la réponse du serveur. N’envoyez jamais un complément demandé par message pour conserver votre place.',
  ],
  [
    'Transactions',
    'Un reçu en photo n’est pas une preuve de crédit',
    30,
    'Une capture peut être retouchée ou correspondre à un autre transfert. Le vendeur vérifie dans sa propre application officielle le montant, la référence et le statut définitif avant de remettre le matériel.',
    'En cas de prétendu trop-perçu, n’effectuez pas un deuxième transfert sous pression. Contactez le prestataire via son canal officiel. Conservez les échanges et signalez la demande suspecte.',
  ],
  [
    'Réemploi',
    'Décrire un surplus pour éviter les déplacements inutiles',
    28,
    'Comptez les pièces utilisables et séparez celles qui sont endommagées. Photographiez le lot entier, un détail et les défauts. Sur une annonce avec une seule photo, privilégiez une vue représentative et décrivez précisément le reste.',
    'Indiquez dimensions, unité, quantité et contraintes de retrait. Ne montrez ni facture nominative, ni plaque d’immatriculation, ni adresse privée. Confirmez le stock avant le déplacement.',
  ],
];
// Conseils affichés sur la page de sécurité, distincts des contrôles techniques du serveur.
const safety = [
  [
    'Avant de vous engager',
    'Comparez plusieurs offres. Demandez la référence, la quantité, les défauts et une preuve de provenance expurgée des données privées. Un prix anormalement bas ou une urgence imposée justifie une pause.',
  ],
  [
    'Dans la messagerie',
    'Gardez les échanges dans le fil du lot. Ne communiquez aucun mot de passe, code SMS, PIN Mobile Money ou document d’identité. N’installez pas d’application de contrôle à distance et ne suivez pas de lien de paiement reçu par message.',
  ],
  [
    'Prix fixe et enchères',
    'Distinguez prix du bien, frais de mise en relation de 5 % et transport. En enchère, relisez le minimum, le délai de 48 h et les conséquences du non-paiement avant de confirmer. Une offre ne prouve pas la conformité du lot.',
  ],
  [
    'Paiement hors application',
    'Le paiement intégré n’est pas actif. Ne versez pas d’acompte à un inconnu pour « réserver » un lot. N’envoyez jamais les frais QemWork sur un numéro personnel. Pour le bien, vérifiez le bénéficiaire et le montant avant de confirmer auprès de votre opérateur.',
  ],
  [
    'Rendez-vous et inspection',
    'Privilégiez un dépôt identifiable, de jour, avec un accompagnant. Prévenez un proche et évitez d’emporter des espèces. Restez hors des zones de chantier non autorisées. Faites contrôler les équipements sensibles par un professionnel.',
  ],
  [
    'Remise du lot',
    'Comptez et inspectez les pièces. Le vendeur vérifie le crédit sur son propre compte, pas sur une capture. Rédigez un reçu daté avec la référence du lot, les quantités, le prix et les réserves. Ne scannez pas de QR inconnu.',
  ],
  [
    'En cas de fraude',
    'Interrompez la transaction. Gardez les références, les messages et les reçus. Contactez immédiatement votre opérateur via son numéro officiel, puis signalez le lot à QemWork via Qemat. En cas de danger, éloignez-vous et contactez les autorités locales.',
  ],
];
// Les identifiants servent de cibles aux liens du pied de page.
const policies = [
  [
    'usage',
    'Conditions d’utilisation',
    'QemWork Market facilite les échanges BTP au Cameroun. Publiez uniquement des biens licites dont vous pouvez justifier la provenance. Décrivez leur état sans masquer les défauts. Usurpation, fausses offres, spam, contournement des règles et produits dangereux non conformes sont interdits.',
    'Les annonces sont soumises à vérification. La plateforme n’est ni le vendeur ni le transporteur. Les parties conviennent du prix et de la remise. Les frais annoncés de 5 % concernent le contact et ne garantissent pas le bien. Le paiement en ligne n’est pas actif. En cas de désaccord, utilisez Qemat en indiquant le lot concerné.',
  ],
  [
    'donnees',
    'Confidentialité et données personnelles',
    'Le compte utilise votre adresse e-mail et une empreinte de mot de passe ou un identifiant Google. Les échanges locaux de Qemat sont effacés à la fermeture. Seuls les messages confirmés pour l’équipe, l’adresse de réponse et les pièces jointes choisies sont enregistrés. Les images sont réencodées ; seul le texte des PDF et DOCX est conservé. Les messages et demandes sont chiffrés en base, mais ne sont pas chiffrés de bout en bout. Les destinataires d’un fil peuvent en lire les messages.',
    'Les annonces approuvées rendent publics le texte, la photo et une zone arrondie au centième de degré. Le navigateur calcule la distance sans envoyer vos coordonnées GPS brutes. QemWork reçoit les zones de carte consultées et charge les tuiles OpenStreetMap depuis son serveur, sans transmettre vos cookies ni votre adresse IP au fournisseur. Les liens externes que vous ouvrez vous conduisent sur les sites concernés. Le cookie de session expire après 12 h. Favoris et historique restent sur l’appareil jusqu’à effacement des données du site.',
    'Google intervient si vous choisissez sa connexion ; le prestataire de messagerie traite les accusés activés. Les demandes et conversations restent en base sans purge automatique à ce jour. Pour demander accès, correction, opposition ou suppression, écrivez à l’équipe via Qemat. Ne joignez pas de pièce d’identité au premier message.',
  ],
  [
    'ia',
    'Politique d’usage de l’IA',
    'Les images des exemples et les illustrations éditoriales sont générées avec assistance IA. Elles ne prouvent ni le stock, ni le prix, ni l’état d’un produit. Les photos des annonces proviennent des vendeurs.',
    'Qemat utilise des règles locales et le catalogue public pour vous orienter. Il ne lit pas vos messages privés, ne décide pas d’un paiement et ne transmet pas vos questions à un service d’IA. Les conseils ne remplacent pas une expertise technique. Signalez une erreur ou demandez un examen humain via le contact.',
  ],
];
// Charger les images locales à l’approche de la zone visible.
function picture(i, alt = '') {
  const img = el('img');
  img.src = '/media/' + i + '.webp';
  img.alt = alt;
  img.loading = 'lazy';
  return img;
}
function link(text, href) {
  const a = el('a', text);
  a.href = href;
  return a;
}
// Réutiliser une même structure de titre pour les différentes pages éditoriales.
function feature(title, subtitle, i) {
  const n = el('div', '', 'feature'),
    copy = el('div');
  copy.append(el('span', 'QEMWORK  /  CAMEROUN', 'kicker'), el('h1', title), el('p', subtitle));
  n.append(copy, picture(i));
  return n;
}
// La page d’accueil affiche un extrait ; la page Journal contient tous les articles.
function journal(limit) {
  const grid = el('div', '', 'stories');
  articles.slice(0, limit).forEach(([tag, title, img, lead, more, source]) => {
    const card = el('article');
    card.append(
      picture(img),
      el('small', tag),
      el('h3', title),
      el('p', lead),
      button('Lire la suite →', () =>
        modal(
          title,
          picture(img),
          lead,
          more,
          ...(source ? [link('Source · Banque mondiale', source)] : []),
        ),
      ),
    );
    grid.append(card);
  });
  return grid;
}
const edit = $('#editorial');
if (location.pathname === '/') {
  const section = $('#exemples'),
    tabs = el('div', '', 'tabs'),
    grid = el('div', '', 'examples');
  section.append(
    el('h2', 'Explorer les produits'),
    el(
      'p',
      '21 exemples illustrés pour préparer votre recherche · Ces fiches ne sont pas des annonces disponibles.',
      'muted',
    ),
    tabs,
    grid,
  );
  // Changer de catégorie modifie seulement les exemples, pas les lots commerciaux.
  function showGroup(group) {
    for (const [i, b] of [...tabs.children].entries()) b.setAttribute('aria-pressed', i === group);
    grid.replaceChildren();
    products.slice(group * 7, group * 7 + 7).forEach(([name, qty, tip], j) => {
      const card = el('article'),
        i = group * 7 + j;
      card.append(
        picture(i, name),
        button(name, () =>
          modal(
            name,
            picture(i),
            qty,
            tip,
            button(
              'Chercher dans les annonces',
              () => {
                dialog.close();
                actions.home();
                query.value = name.split(' ')[0];
                filter();
                $('#categories').scrollIntoView();
              },
              'primary',
            ),
          ),
        ),
        el('small', qty),
      );
      grid.append(card);
    });
  }
  ['Matériaux', 'Outillage', 'Équipements'].forEach((label, i) =>
    tabs.append(button(label, () => showGroup(i))),
  );
  showGroup(0);
  edit.append(
    el('h2', 'Le journal du chantier'),
    journal(3),
    link('Voir les 10 articles →', '/journal'),
    link('Sécuriser une transaction →', '/securite'),
  );
} else {
  $('#market').hidden = true;
  document.body.classList.add('reading');
  if (location.pathname === '/journal') {
    edit.append(
      feature(
        'Journal BTP',
        'Actualités, matériaux et conseils de terrain. Illustrations générées par IA.',
        24,
      ),
      journal(articles.length),
    );
  } else if (location.pathname === '/securite') {
    edit.append(
      feature(
        'Acheter et vendre en sécurité',
        'Du premier message à la remise du matériel : les bons réflexes dans et hors de QemWork.',
        21,
      ),
    );
    const grid = el('div', '', 'safety');
    safety.forEach(([title, copy], i) => {
      const n = el('article');
      n.append(el('strong', '0' + (i + 1)), el('h2', title), el('p', copy));
      grid.append(n);
    });
    edit.append(
      grid,
      button('Signaler un problème', () => startRequest('Assistance'), 'primary'),
    );
  } else {
    edit.append(
      feature(
        'Vos droits sur QemWork',
        'Conditions et confidentialité · Version du 22 décembre 2026',
        27,
      ),
    );
    for (const [id, title, ...paragraphs] of policies) {
      const n = el('section', '', 'block policy');
      n.id = id;
      n.append(el('h2', title), ...paragraphs.map((p) => el('p', p)));
      edit.append(n);
      if (id === 'donnees')
        n.append(
          link(
            'Référence : loi camerounaise n° 2024/017',
            'https://www.prc.cm/fr/actualites/actes/lois/7588',
          ),
        );
    }
  }
  document.title = edit.querySelector('h1').textContent + ' · QemWork Market';
}
// Les sections viennent d’être créées : on peut maintenant rejoindre l’ancre demandée.
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
