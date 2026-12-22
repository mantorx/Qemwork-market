/*
 * Recette automatisée sur PostgreSQL réel, y compris concurrence multi-connexions.
 * Dépendance : npm install --no-save pg@8 (Node.js 18+).
 * Connexion via PGHOST, PGPORT, PGUSER, PGPASSWORD et PGDATABASE.
 * ATTENTION : utiliser EXCLUSIVEMENT une instance locale / de test.
 * Uniquement une base neuve créée par ce script sera supprimée en fin de recette.
 */
const { Client } = require('pg');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const id = () => randomUUID();
const name = 'qemwork_v1_test_' + Date.now() + '_' + id().slice(0, 8);
const root = path.resolve(__dirname, '..');
const base = { database: process.env.PGDATABASE || 'postgres', connectionTimeoutMillis: 5000 };
const cfg = { ...base, database: name };
const clients = [];
let admin,
  created = false;
async function connect(config = cfg) {
  const c = new Client(config);
  await c.connect();
  clients.push(c);
  c.on('notice', (n) => console.log('NOTICE:', n.message));
  if (config.database === name) {
    await c.query("SET search_path=market,pg_catalog; SET statement_timeout='15s'");
  }
  return c;
}
async function run() {
  admin = await connect(base);
  // Protection : la base de départ doit être un serveur explicitement identifié comme test.
  assert(
    process.env.QEMWORK_TEST_ONLY === '1',
    'Définir QEMWORK_TEST_ONLY=1 sur une instance de test uniquement.',
  );
  await admin.query('CREATE DATABASE ' + name);
  created = true;
  const o = await connect();
  console.log((await o.query('SELECT version()')).rows[0].version);
  for (const f of [
    '001_schema.sql',
    '002_workflows.sql',
    'tests/recette.sql',
    'tests/cas_limites.sql',
  ]) {
    await o.query(readFileSync(path.join(root, f), 'utf8'));
    console.log('PASS:', f);
  }
  const count = await o.query(
    "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema IN ('market','market_private') AND table_type='BASE TABLE'",
  );
  assert.equal(count.rows[0].n, 46);
  assert.equal((await o.query('SELECT count(*)::int n FROM users')).rows[0].n, 0);
  const fk = (
    await o.query(
      "SELECT count(*)::int n FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE c.contype='f' AND n.nspname IN ('market','market_private')",
    )
  ).rows[0].n;
  assert.equal(fk, 87);
  const publicAcl = (
    await o.query(`SELECT
 (SELECT count(*) FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a WHERE n.nspname IN ('market','market_private') AND a.grantee=0)
 +(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE n.nspname IN ('market','market_private') AND c.relkind IN ('r','v','p') AND a.grantee=0)
 +(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname IN ('market','market_private') AND a.grantee=0) AS n`)
  ).rows[0].n;
  assert.equal(Number(publicAcl), 0);
  console.log(
    'PASS : 46 tables, 87 clés étrangères, aucun privilège PUBLIC sur les schémas/tables/vues/fonctions, 0 utilisateur fictif après les ROLLBACK.',
  );
  const a = await connect(),
    b = await connect();
  const pidA = (await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pidB = (await b.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  async function one(c, sql, args = []) {
    const r = await c.query(sql, args);
    return r.rows[0]?.v;
  }
  // Deux connexions distinctes sont nécessaires pour observer une attente de verrou réelle.
  async function race(label, sqlA, argsA, sqlB, argsB, verify) {
    await a.query('BEGIN');
    await b.query('BEGIN');
    let pending,
      aOpen = true,
      bOpen = true;
    try {
      const first = await one(a, sqlA, argsA);
      pending = one(b, sqlB, argsB).then(
        (value) => ({ value }),
        (error) => ({ error }),
      );
      let blocked = false;
      for (let i = 0; i < 100; i++) {
        // Le serveur indique qui bloque la seconde session : un simple délai ne suffirait pas à le prouver.
        blocked = (
          await o.query('SELECT $1::integer=ANY(pg_blocking_pids($2::integer)) AS blocked', [
            pidA,
            pidB,
          ])
        ).rows[0].blocked;
        if (blocked) break;
        await sleep(20);
      }
      assert(blocked, label + ': aucun blocage réel constaté');
      await a.query('COMMIT');
      aOpen = false;
      const second = await pending;
      if (second.error) await b.query('ROLLBACK');
      else await b.query('COMMIT');
      bOpen = false;
      await verify(first, second);
      console.log('PASS CONCURRENCE : ' + label + ' (blocage constaté par pg_blocking_pids)');
    } finally {
      if (aOpen) await a.query('ROLLBACK').catch(() => {});
      if (pending) await pending.catch(() => {});
      if (bOpen) await b.query('ROLLBACK').catch(() => {});
    }
  }
  const seller = id(),
    buyer1 = id(),
    buyer2 = id(),
    city = id(),
    cat = id(),
    pv = id(),
    lot = id(),
    lotAuction = id(),
    auction = id();
  await o.query('INSERT INTO users(id) VALUES($1),($2),($3)', [seller, buyer1, buyer2]);
  await o.query(
    "INSERT INTO market_private.user_contacts(user_id,phone_ciphertext,key_version,phone_verified_at) VALUES($1,decode('ab','hex'),'FAKE',clock_timestamp())",
    [seller],
  );
  await o.query("INSERT INTO cities(id,name) VALUES($1,'Test simultané')", [city]);
  await o.query("INSERT INTO categories(id,slug,label_fr,label_en) VALUES($1,$2,'Test','Test')", [
    cat,
    'race-' + cat,
  ]);
  async function makeLot(l, mode = 'DIRECT') {
    await o.query(
      "INSERT INTO listings(id,seller_id,category_id,city_id,title,condition,quantity,unit,mode,direct_price_xaf,status) VALUES($1,$2,$3,$4,'Fictif','NEW',1,'lot',$5,$6,'PUBLISHED')",
      [l, seller, cat, city, mode, mode === 'DIRECT' ? 100000 : null],
    );
  }
  await makeLot(lot);
  await makeLot(lotAuction, 'AUCTION');
  let reservation;
  await race(
    'R1 — deux acheteurs / un lot',
    'SELECT reserve_direct($1,$2,1,$3) v',
    [lot, buyer1, id()],
    'SELECT reserve_direct($1,$2,1,$3) v',
    [lot, buyer2, id()],
    async (first, second) => {
      assert(first);
      assert.equal(second.error?.message, 'LOT_UNAVAILABLE_OR_CHANGED');
      assert.equal(
        await one(o, 'SELECT count(*)::int v FROM reservations WHERE listing_id=$1', [lot]),
        1,
      );
      reservation = first;
    },
  );
  // Deux événements PSP authentifiés par le faux adaptateur se rapportent au même paiement.
  const quote = await one(o, 'SELECT id v FROM fee_quotes WHERE reservation_id=$1', [reservation]);
  const payment = await one(o, "SELECT create_fee_attempt($1,$2,'FAKE',$3) v", [
    quote,
    buyer1,
    id(),
  ]);
  await o.query('UPDATE fee_payments SET provider_ref=$1 WHERE id=$2', [
    'race-' + payment,
    payment,
  ]);
  async function events(p) {
    const events = [id(), id()];
    await o.query(
      "INSERT INTO market_private.webhook_events(id,provider,provider_event_id,payment_id,payload_hash,verified_at) VALUES($1::uuid,'FAKE',$1::uuid::text,$3,decode(repeat('ab',32),'hex'),clock_timestamp()),($2::uuid,'FAKE',$2::uuid::text,$3,decode(repeat('cd',32),'hex'),clock_timestamp())",
      [...events, p],
    );
    return events;
  }
  // La référence du timestamp est identique au microseconde près pour les deux callbacks.
  const [ev1, ev2] = await events(payment);
  const paid = await one(o, 'SELECT clock_timestamp()::text v');
  await race(
    'R2 — deux confirmations PSP / un droit',
    "SELECT confirm_fee_payment($1,5000,'XAF',$2) v",
    [ev1, paid],
    "SELECT confirm_fee_payment($1,5000,'XAF',$2) v",
    [ev2, paid],
    async (first, second) => {
      assert.equal(first, 'CONTACT_GRANTED');
      assert.equal(second.value, 'ALREADY_RECORDED');
      assert.equal(
        await one(o, 'SELECT count(*)::int v FROM contact_grants WHERE reservation_id=$1', [
          reservation,
        ]),
        1,
      );
      assert.equal(
        await one(
          o,
          "SELECT count(*)::int v FROM outbox WHERE aggregate_id=$1 AND event_type='FEE_RECEIPT'",
          [payment],
        ),
        1,
      );
    },
  );
  const handover = await one(
    o,
    'SELECT h.id v FROM handovers h JOIN contact_grants g ON g.id=h.grant_id WHERE g.reservation_id=$1',
    [reservation],
  );
  const hash = Buffer.alloc(32, 42);
  await o.query("SELECT issue_qr($1,$2,$3,interval '1 hour')", [handover, seller, hash]);
  await race(
    'R3 — deux scans / QR consommé une fois',
    'SELECT confirm_qr($1,$2,$3) v',
    [handover, buyer1, hash],
    'SELECT confirm_qr($1,$2,$3) v',
    [handover, buyer1, hash],
    async (first, second) => {
      assert.equal(first, handover);
      assert.equal(second.error?.message, 'QR_NOT_ALLOWED');
      assert.equal(
        await one(
          o,
          'SELECT count(*)::int v FROM market_private.handover_tokens WHERE handover_id=$1 AND consumed_at IS NOT NULL',
          [handover],
        ),
        1,
      );
    },
  );
  // L'acceptation de politique et le seuil d'offres sont étudiés sous deux transactions distinctes.
  await o.query(
    "INSERT INTO policy_versions(id,kind,version,effective_at,content_hash) VALUES($1,'AUCTION',$2,clock_timestamp()-interval '2 hours',decode(repeat('ab',32),'hex'))",
    [pv, 'race-' + pv],
  );
  await o.query('INSERT INTO policy_acceptances(user_id,policy_id) VALUES($1,$3),($2,$3)', [
    buyer1,
    buyer2,
    pv,
  ]);
  await o.query(
    "INSERT INTO auctions(id,listing_id,seller_id,status,starting_price_xaf,increment_xaf,starts_at,ends_at,policy_id) VALUES($1,$2,$3,'OPEN',100000,1000,clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour',$4)",
    [auction, lotAuction, seller, pv],
  );
  await race(
    'R4 — offres simultanées / seuil recalculé',
    'SELECT place_bid($1,$2,100000,$3) v',
    [auction, buyer1, id()],
    'SELECT place_bid($1,$2,100000,$3) v',
    [auction, buyer2, id()],
    async (first, second) => {
      assert(first);
      assert.equal(second.error?.message, 'BID_TOO_LOW_OR_ZERO_FEE');
      assert.equal(
        await one(o, 'SELECT count(*)::int v FROM bids WHERE auction_id=$1', [auction]),
        1,
      );
    },
  );
  // Fixture historique d'une réservation arrivée à échéance, avec preuve PSP de paiement à temps.
  async function historicalReservation() {
    const l = id();
    await makeLot(l);
    const r = await one(o, 'SELECT reserve_direct($1,$2,1,$3) v', [l, buyer1, id()]);
    await o.query(
      "UPDATE reservations SET created_at=clock_timestamp()-interval '20 minutes',deadline_at=clock_timestamp()-interval '5 minutes' WHERE id=$1",
      [r],
    );
    const q = await one(o, 'SELECT id v FROM fee_quotes WHERE reservation_id=$1', [r]);
    const p = id();
    await o.query(
      "INSERT INTO fee_payments(id,payer_id,quote_id,expected_xaf,provider,provider_ref,request_key,reconciled_at,reconciliation) VALUES($1,$2,$3,5000,'FAKE',$4,$5,clock_timestamp(),'UNPAID')",
      [p, buyer1, q, 'historic-' + p, id()],
    );
    const [e] = await events(p);
    const ts = await one(
      o,
      "SELECT (deadline_at-interval '1 minute')::text v FROM reservations WHERE id=$1",
      [r],
    );
    return { r, p, e, ts };
  }
  let x = await historicalReservation();
  await race(
    'R5 — paiement à temps traité avant expiration',
    "SELECT confirm_fee_payment($1,5000,'XAF',$2) v",
    [x.e, x.ts],
    'SELECT expire_reservation($1,true) v',
    [x.r],
    async (first, second) => {
      assert.equal(first, 'CONTACT_GRANTED');
      assert.equal(second.value, 'NOOP');
      assert.equal(
        await one(o, 'SELECT count(*)::int v FROM contact_grants WHERE reservation_id=$1', [x.r]),
        1,
      );
    },
  );
  x = await historicalReservation();
  await race(
    'R6 — expiration traitée avant preuve PSP',
    'SELECT expire_reservation($1,true) v',
    [x.r],
    "SELECT confirm_fee_payment($1,5000,'XAF',$2) v",
    [x.e, x.ts],
    async (first, second) => {
      assert.equal(first, 'EXPIRED');
      assert.equal(second.value, 'LATE_OR_DUPLICATE_PAYMENT');
      assert.equal(
        await one(o, 'SELECT count(*)::int v FROM contact_grants WHERE reservation_id=$1', [x.r]),
        0,
      );
      assert.equal(
        await one(o, 'SELECT count(*)::int v FROM refund_cases WHERE payment_id=$1', [x.p]),
        1,
      );
    },
  );
  console.log(
    'VALIDATION : migrations, 2 recettes SQL, 6 courses concurrentes réellement bloquées et vérifiées.',
  );
}
run()
  .catch((e) => {
    console.error('ECHEC:', e.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const c of clients.filter((x) => x !== admin)) await c.end().catch(() => {});
    if (admin) {
      if (created) {
        try {
          assert(/^qemwork_v1_test_\d+_[0-9a-f]{8}$/.test(name));
          await admin.query('DROP DATABASE ' + name);
          console.log('NETTOYAGE : seule la base de test créée par ce script a été supprimée.');
        } catch (e) {
          console.error('NETTOYAGE NON EFFECTUE:', name, e.message);
          process.exitCode = 1;
        }
      }
      await admin.end().catch(() => {});
    }
  });
