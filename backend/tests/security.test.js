// Vérifier aussi les entrées refusées : la validation du navigateur peut être contournée.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { contact, vault } from '../src/web.js';
test('Assistant limité aux champs de rappel', () => {
  const valid = {
    channel: 'callback',
    first: 'Renée',
    last: 'N’Goma',
    reason: 'Autre',
    phone: '+237600000001',
  };
  assert.ok(contact.safeParse(valid).success);
  for (const change of [
    { phone: '123' },
    { role: 'admin' },
    { reason: 'inconnu' },
    { area: 'x'.repeat(101) },
    { first: '<b>Nom</b>' },
  ])
    assert.equal(contact.safeParse({ ...valid, ...change }).success, false);
});
test('Confidentialité et intégrité des demandes', () => {
  const v = vault(randomBytes(32).toString('hex'));
  const encrypted = v.seal('contact');
  assert.equal(v.open(encrypted), 'contact');
  assert.notDeepEqual(v.seal('contact'), encrypted);
  encrypted[14] ^= 1;
  assert.throws(() => v.open(encrypted));
});
test('Le contact par e-mail ne demande pas le téléphone, contrairement au rappel', () => {
  const form = { first: 'Jeanne', last: 'Ngono', reason: 'Autre' };
  assert.ok(
    contact.safeParse({
      ...form,
      channel: 'contact',
      email: 'qa@example.invalid',
      message: 'Question sur les lots',
    }).success,
  );
  assert.equal(contact.safeParse({ ...form, channel: 'callback' }).success, false);
});
