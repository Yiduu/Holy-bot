// Run: node tests/jaas.test.js — the token and room names sent to 8x8 JaaS.
const assert = require('assert');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const ok = (n) => console.log('  ✓', n);
const load = (env) => {
  Object.assign(process.env, { JAAS_APP_ID: '', JAAS_KEY_ID: '', JAAS_PRIVATE_KEY: '', JITSI_DOMAIN: '', JITSI_APP_ID: '', JITSI_JWT_SECRET: '' }, env);
  delete require.cache[require.resolve('../utils')];
  return require('../utils');
};

let u = load({});
assert.equal(u.JITSI_DOMAIN, 'meet.opensuse.org'); assert.equal(u.jitsiRoom('r'), 'r'); ok('without JaaS values nothing changes');

// as pasted, with literal \n, and base64
for (const key of [privateKey, privateKey.replace(/\n/g, '\\n'), Buffer.from(privateKey).toString('base64')]) {
  u = load({ JAAS_APP_ID: 'vpaas-magic-cookie-abc', JAAS_KEY_ID: 'k1', JAAS_PRIVATE_KEY: key });
  assert.equal(u.JITSI_DOMAIN, '8x8.vc'); assert.equal(u.isPublicJitsi(), false);
}
ok('the private key can be pasted in any of three forms');
assert.equal(u.jitsiRoom('holy-1'), 'vpaas-magic-cookie-abc/holy-1'); ok('room name carries the app id');

const token = u.generateJitsiJWT('holy-1', { displayName: 'Abel', moderator: false, userId: 12345 });
const { header, payload } = jwt.decode(token, { complete: true });
jwt.verify(token, publicKey, { algorithms: ['RS256'] });
assert.equal(header.kid, 'vpaas-magic-cookie-abc/k1');
assert.deepEqual([payload.aud, payload.iss, payload.sub, payload.room], ['jitsi', 'chat', 'vpaas-magic-cookie-abc', 'holy-1']);
assert.equal(payload.context.user.moderator, 'false'); assert.equal(payload.context.user.name, 'Abel');
assert.ok(!JSON.stringify(payload).includes('12345')); ok('token is signed for one room and hides the Telegram ID');

u = load({ JAAS_APP_ID: 'a', JAAS_KEY_ID: 'k', JAAS_PRIVATE_KEY: 'not-a-key' });
assert.equal(u.JITSI_DOMAIN, 'meet.opensuse.org'); ok('a broken key falls back instead of breaking video');
console.log('All JaaS tests passed.');
process.exit(0);
