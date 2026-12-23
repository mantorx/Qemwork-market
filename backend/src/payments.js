import { z } from 'zod';

// V1 sans prestataire : aucun paramètre d’environnement ne peut ouvrir la collecte.
export const paymentPolicy = Object.freeze({
  enabled: false,
  currency: 'XAF',
  reason: 'NO_PROVIDER',
});

// Le navigateur désigne une réservation, jamais le payeur, le tarif ou le montant.
const attempt = z.strictObject({ reservation: z.uuid(), key: z.uuid() });
const refuse = (status, message) => {
  throw Object.assign(Error(message), { status });
};

// Le devis est figé par PostgreSQL lors de la réservation. Ne pas recalculer
// les frais à partir du prix actuel de l’annonce ni utiliser le total du bien.
export async function contactQuote(pool, buyer, reservation) {
  const { rows } = await pool.query(
    `SELECT q.fee_xaf AS amount, q.base_xaf AS base, q.rate_bps AS rate,
            r.deadline_at AS deadline, r.state,
            (r.state='HELD' AND l.status='RESERVED' AND r.deadline_at>now()) AS eligible
       FROM market.reservations r
       JOIN market.fee_quotes q ON q.reservation_id=r.id
       JOIN market.listings l ON l.id=r.listing_id
      WHERE r.id=$1 AND r.buyer_id=$2`,
    [z.uuid().parse(reservation), buyer],
  );
  // OWASP A01 : une réservation étrangère et une référence absente sont indiscernables.
  if (!rows.length) refuse(404, 'Devis introuvable.');
  return { ...rows[0], currency: paymentPolicy.currency, payable: false };
}

// Frontière du futur adaptateur. Ne pas appeler create_fee_attempt tant que
// rapprochement, authentification des notifications et expiration ne sont pas raccordés.
export async function requestPayment(pool, buyer, input) {
  const { reservation } = attempt.parse(input);
  const quote = await contactQuote(pool, buyer, reservation);
  if (!quote.eligible) refuse(409, 'Cette réservation ne permet pas de règlement.');
  refuse(503, 'Encaissement indisponible. Aucune tentative de paiement créée.');
}
