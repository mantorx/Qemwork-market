# Reprise · back-end

`src/demo.js` est le point d’entrée de la démo. `src/app.js` expose les routes, `src/catalog.js` interroge la vue publique et `db/001_catalog.sql` définit le schéma.
Commandes : `npm ci`, `npm run demo`, `npm test`. Pour expliquer la séparation des responsabilités, suivre `GET /api/listings` de la route HTTP à la requête SQL.
