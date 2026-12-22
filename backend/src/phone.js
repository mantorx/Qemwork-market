// Le code est généré et vérifié par le fournisseur, jamais par le navigateur.
import { z } from 'zod';

export function smsProvider(env, request = fetch) {
  const {
    TWILIO_ACCOUNT_SID: account,
    TWILIO_AUTH_TOKEN: token,
    TWILIO_VERIFY_SERVICE_SID: service,
  } = env;
  if (!/^AC[0-9a-f]{32}$/i.test(account) || !token || !/^VA[0-9a-f]{32}$/i.test(service))
    return null;
  return async (path, fields) => {
    try {
      const response = await request(
        'https://verify.twilio.com/v2/Services/' + service + '/' + path,
        {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
          headers: {
            Authorization: 'Basic ' + Buffer.from(account + ':' + token).toString('base64'),
          },
          body: new URLSearchParams(fields),
        },
      );
      if (response.status === 404 && path === 'VerificationCheck') return null;
      if (!response.ok) throw Error();
      const result = await response.json();
      if (result.service_sid !== service) throw Error();
      return result;
    } catch {
      // Ne jamais relayer le message du fournisseur, qui peut contenir le numéro.
      throw Object.assign(Error('Service SMS indisponible.'), { status: 503 });
    }
  };
}

export function phoneRoutes({ provider, pool, limit, fail, lookup, seal, open }) {
  // Un défi éphémère par session. Un redémarrage impose une nouvelle demande.
  const pending = new Map();
  return async (path, data, user, digest, ip) => {
    if (!provider) fail(503, 'Service SMS non configuré.');
    if (user.phone_verified_at) fail(409, 'Téléphone déjà vérifié.');
    const key = digest.toString('hex');
    if (path === '/api/phone/start') {
      const { phone } = z.strictObject({ phone: z.string().max(24) }).parse(data);
      const number = phone.replace(/[ ()-]/g, '').replace(/^(?:\+237)?(6\d{8})$/, '+237$1');
      if (!/^\+2376\d{8}$/.test(number)) fail(400, 'Numéro mobile camerounais requis.');
      limit('sms-ip:' + ip, 8);
      limit('sms-user:' + user.id, 3);
      limit('sms-number:' + lookup(number).toString('hex'), 3);
      const result = await provider('Verifications', { To: number, Channel: 'sms' });
      if (
        result?.status !== 'pending' ||
        result.to !== number ||
        !/^VE[0-9a-f]{32}$/i.test(result.sid)
      )
        fail(503, 'Demande SMS non confirmée.');
      const entry = {
        sid: result.sid,
        number: seal(number),
        attempts: 0,
        expires: Date.now() + 600000,
      };
      pending.set(key, entry);
      setTimeout(() => {
        if (pending.get(key) === entry) pending.delete(key);
      }, 600000).unref();
      return { pending: true };
    }
    const { code } = z.strictObject({ code: z.string().regex(/^\d{4,10}$/) }).parse(data);
    const entry = pending.get(key);
    if (!entry || entry.expires <= Date.now() || entry.attempts >= 5)
      fail(400, 'Demandez un nouveau code.');
    entry.attempts++;
    const result = await provider('VerificationCheck', { VerificationSid: entry.sid, Code: code });
    const number = open(entry.number);
    if (
      result?.status !== 'approved' ||
      result.sid !== entry.sid ||
      result.to !== number ||
      pending.get(key) !== entry ||
      entry.expires <= Date.now()
    )
      fail(400, 'Code incorrect ou expiré.');
    pending.delete(key);
    // Revérifier la session après le délai réseau. Pas de remplacement d’un contact vérifié.
    const saved = await pool.query(
      `UPDATE market_private.user_contacts c
      SET phone_ciphertext=$1,phone_lookup_hmac=$2,phone_verified_at=now()
      FROM market_private.auth_sessions s JOIN market.users u ON u.id=s.user_id
      WHERE c.user_id=$3 AND c.user_id=s.user_id AND c.phone_verified_at IS NULL
      AND s.token_hash=$4 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.status='ACTIVE'`,
      [entry.number, lookup(number), user.id, digest],
    );
    if (!saved.rowCount) fail(409, 'Vérification indisponible.');
    return { verified: true };
  };
}
