import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHmac, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-sessions-test-'));
const probe = createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const cwd = fileURLToPath(new URL('..', import.meta.url));
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'isolated-google-test-key', alg: 'RS256', use: 'sig' };
const preload = path.join(directory, 'google-keys-fixture.mjs');
writeFileSync(preload, `const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (url, options) => String(url) === 'https://www.googleapis.com/oauth2/v3/certs'
  ? new Response(JSON.stringify({ keys: [${JSON.stringify(jwk)}] }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=3600' } })
  : fetchOriginal(url, options);
`);
const env = {
  ...process.env, USE_SQLITE: 'true', PORT: String(port), HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory, KIYOVN_DB_PATH: path.join(directory, 'test.sqlite'),
  KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'session-admin@gmail.com', SEED_ADMIN_PASSWORD: 'Sessions-Test-26!Secure',
  SEED_ADMIN_EMPLOYEE_CODE: 'TEST-SESSIONS', JWT_SECRET: 'isolated-session-test-secret',
  GOOGLE_CLIENT_ID: 'isolated-test.apps.googleusercontent.com', GOOGLE_ALLOWED_DOMAIN: '',
};
const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
assert.equal(seed.status, 0, seed.stderr);
let server;
let logs = '';
const storage = new DatabaseSync(env.KIYOVN_DB_PATH);
const base = `http://127.0.0.1:${port}/api/v1`;
async function startServer() {
  server = spawn(process.execPath, ['--import', pathToFileURL(preload).href, 'index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  server.stdout.on('data', chunk => { logs += chunk; });
  server.stderr.on('data', chunk => { logs += chunk; });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/health`)).ok) return; } catch {}
    if (server.exitCode !== null || i === 99) throw new Error(logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
async function stopServer() {
  if (server?.exitCode === null) {
    const exited = new Promise(resolve => server.once('exit', resolve));
    server.kill();
    await exited;
  }
}
after(async () => {
  storage.close();
  await stopServer();
  console.log(`Isolated auth/session evidence: ${directory}`);
});
await startServer();
async function login(email = env.SEED_ADMIN_EMAIL, agent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Safari/537.36') {
  const response = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': agent, 'X-Forwarded-For': '8.8.8.8' }, body: JSON.stringify({ email, password: env.SEED_ADMIN_PASSWORD }) });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return { ...body, token: body.access_token || body.token };
}
const control = await login();
async function request(route, method = 'GET', payload, expected = 200, token = control.token) {
  const response = await fetch(`${base}${route}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const body = await response.json();
  assert.equal(response.status, expected, JSON.stringify(body));
  return body;
}
const claimsOf = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
function legacyToken(extra = {}) {
  const current = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ sub: control.user.id, role: 'ADMIN', iat: current - 10, exp: current + 3600, ...extra })).toString('base64url');
  return `${header}.${body}.${createHmac('sha256', env.JWT_SECRET).update(`${header}.${body}`).digest('base64url')}`;
}
function googleToken(extra = {}) {
  const current = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: jwk.kid, typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: env.GOOGLE_CLIENT_ID, sub: 'verified-google-admin', email: env.SEED_ADMIN_EMAIL, email_verified: true, name: 'Verified Google User', iat: current, exp: current + 3600, ...extra })).toString('base64url');
  return `${header}.${body}.${sign('RSA-SHA256', Buffer.from(`${header}.${body}`), privateKey).toString('base64url')}`;
}

function totpCode(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const character of secret) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const bytes = [];
  for (let offset = 0; offset + 8 <= bits.length; offset += 8) bytes.push(parseInt(bits.slice(offset, offset + 8), 2));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('logins issue unique persistent sessions with actual IP, agent, expiry and current-session marker', async () => {
  const first = await login();
  const second = await login();
  assert.notEqual(first.token, second.token);
  const claims = claimsOf(first.token);
  assert.equal(claims.scope, 'access');
  assert.ok(claims.sid);
  const list = (await request('/admin/sessions', 'GET', undefined, 200, first.token)).data;
  const item = list.find(row => row.key === claims.sid);
  assert.equal(item.userId, first.user.id);
  assert.equal(item.ip, '127.0.0.1', 'untrusted forwarded IP is not accepted');
  assert.equal(item.browser, 'Chrome');
  assert.equal(item.device, 'Windows');
  assert.equal(item.current, true);
  assert.equal(item.mfaVerified, false);
  assert.equal(item.tlsProtocol, '');
  assert.equal(item.expiresAt, new Date(claims.exp * 1000).toISOString());
  const stored = storage.prepare("SELECT payload_json FROM collection_records WHERE scope = 'admin_sessions' AND record_key = ?").get(claims.sid).payload_json;
  assert.ok(!stored.includes(first.token), 'bearer credentials must not be stored');
});

test('successful API activity updates the persisted last-active timestamp', async () => {
  const session = await login();
  const key = claimsOf(session.token).sid;
  const row = storage.prepare("SELECT * FROM collection_records WHERE scope = 'admin_sessions' AND record_key = ?").get(key);
  const payload = JSON.parse(row.payload_json);
  payload.lastActive = '2020-01-01T00:00:00.000Z';
  storage.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(payload), payload.lastActive, row.id);
  await request('/auth/profile', 'GET', undefined, 200, session.token);
  const updated = JSON.parse(storage.prepare('SELECT payload_json FROM collection_records WHERE id = ?').get(row.id).payload_json);
  assert.ok(Date.parse(updated.lastActive) > Date.now() - 5000);
});

test('session revoke immediately rejects the chosen token and keeps other sessions valid', async () => {
  const target = await login();
  const key = claimsOf(target.token).sid;
  const revoked = await request(`/admin/sessions/${key}/revoke`, 'POST', { reason: 'Security test' });
  assert.equal(revoked.session.status, 'Đã thu hồi');
  assert.equal(revoked.session.revokeReason, 'Security test');
  await request('/auth/profile', 'GET', undefined, 401, target.token);
  await request('/finance/bank-accounts', 'GET', undefined, 401, target.token);
  await request('/ekyc/session', 'POST', {}, 401, target.token);
  await request('/auth/profile');
  await request(`/admin/sessions/${key}/revoke`, 'POST', { reason: 'Retry' });
  assert.equal(storage.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE action = 'revoke_session' AND resource_id = ?").get(key).n, 1);
});

test('logout revokes the current server session instead of only clearing browser data', async () => {
  const session = await login();
  assert.equal((await request('/auth/logout', 'POST', {}, 200, session.token)).loggedOut, true);
  await request('/auth/profile', 'GET', undefined, 401, session.token);
  const item = (await request('/admin/sessions')).data.find(row => row.key === claimsOf(session.token).sid);
  assert.equal(item.status, 'Đã thu hồi');
});

test('legacy JWTs remain compatible, are registered once under concurrent access, and can be revoked', async () => {
  const token = legacyToken();
  await Promise.all(Array.from({ length: 4 }, () => request('/auth/profile', 'GET', undefined, 200, token)));
  const records = (await request('/admin/sessions')).data.filter(row => row.method === 'legacy');
  assert.equal(records.length, 1);
  assert.ok(records[0].key.startsWith('legacy-'));
  await request(`/admin/sessions/${records[0].key}/revoke`, 'POST', { reason: 'Legacy token revoked' });
  await request('/auth/profile', 'GET', undefined, 401, token);
});

test('activation tokens and access tokens without a stored session cannot authorize API calls', async () => {
  await request('/auth/profile', 'GET', undefined, 401, legacyToken({ scope: 'activation', activationId: 'not-access' }));
  await request('/auth/profile', 'GET', undefined, 401, legacyToken({ scope: 'access', sid: randomUUID() }));
  await request('/auth/profile', 'GET', undefined, 401, legacyToken({ exp: Math.floor(Date.now() / 1000) - 1 }));
});

test('only administrators can inspect or revoke sessions and generic writes cannot resurrect tokens', async () => {
  const admin = storage.prepare('SELECT * FROM users WHERE id = ?').get(control.user.id);
  storage.prepare("INSERT INTO users (id, email, name, employee_code, role, password_hash, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, 'USER', ?, 1, ?, ?)")
    .run('session-user', 'session-user@example.test', 'Session User', 'SESSION-USER', admin.password_hash, admin.created_at, admin.updated_at);
  const user = await login('session-user@example.test');
  await request('/admin/sessions', 'GET', undefined, 403, user.token);
  await request(`/admin/sessions/${claimsOf(control.token).sid}/revoke`, 'POST', {}, 403, user.token);
  const key = claimsOf(user.token).sid;
  await request('/collections/admin_sessions', 'PUT', { records: [] }, 409);
  await request('/collections/admin_sessions', 'POST', { record: { key } }, 409);
  await request(`/collections/admin_sessions/${key}`, 'PATCH', { patch: { revokedAt: '' } }, 409);
  await request(`/collections/admin_sessions/${key}`, 'DELETE', undefined, 409);
  await request('/admin/sessions/missing/revoke', 'POST', {}, 404);
});

test('unverified Google payloads, tampered signatures and invalid claims cannot log in', async () => {
  await request('/auth/google', 'POST', {}, 422, '');
  await request('/auth/google', 'POST', { email: env.SEED_ADMIN_EMAIL }, 422, '');
  const valid = googleToken();
  const [header, body] = valid.split('.');
  const tampered = Buffer.from(JSON.stringify({ ...claimsOf(valid), email: 'attacker@gmail.com' })).toString('base64url');
  await request('/auth/google', 'POST', { credential: `${header}.${tampered}.${valid.split('.')[2]}` }, 422, '');
  await request('/auth/google', 'POST', { credential: `${header}.${body}.invalid` }, 422, '');
  for (const patch of [{ aud: 'other-client' }, { iss: 'https://attacker.test' }, { exp: 1 }, { email_verified: false }, { iat: Math.floor(Date.now() / 1000) + 1000 }]) {
    await request('/auth/google', 'POST', { credential: googleToken(patch) }, 422, '');
  }
});

test('Google login requires the full verified email of an existing active account', async () => {
  const config = await request('/auth/google/config', 'GET', undefined, 200, '');
  assert.equal(config.clientId, env.GOOGLE_CLIENT_ID);
  const signed = await request('/auth/google', 'POST', { credential: googleToken() }, 200, '');
  assert.equal(signed.user.id, control.user.id);
  const item = (await request('/admin/sessions')).data.find(row => row.key === claimsOf(signed.access_token).sid);
  assert.equal(item.method, 'google');
  const count = () => storage.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  const before = count();
  const gmail = { email: 'new-verified@gmail.com', sub: 'verified-new-user' };
  await request('/auth/google', 'POST', { credential: googleToken(gmail) }, 403, '');
  await request('/auth/google', 'POST', { credential: googleToken({ email: 'session-admin@different.test', sub: 'other-email-same-prefix' }) }, 403, '');
  assert.equal(count(), before);
  const created = await request('/users', 'POST', { email: gmail.email, name: 'Employee', password: env.SEED_ADMIN_PASSWORD }, 201);
  const signedIn = await request('/auth/google', 'POST', { credential: googleToken({ ...gmail, email: gmail.email.toUpperCase() }) }, 200, '');
  assert.equal(signedIn.user.id, created.user.id);
  assert.equal(signedIn.user.role, 'USER');
  await request('/employees/me', 'PATCH', { details: { googleSubject: 'replacement' } }, 200, signedIn.access_token);
  await request('/auth/google', 'POST', { credential: googleToken({ ...gmail, sub: 'replacement' }) }, 403, '');
  await request('/auth/google', 'POST', { credential: googleToken({ sub: 'different-google-account' }) }, 403, '');
  storage.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(created.user.id);
  await request('/auth/google', 'POST', { credential: googleToken(gmail) }, 403, '');
});

test('Google popup checks the current selection and requested email before creating a session', async () => {
  const nonce = randomUUID();
  const credential = googleToken({ nonce });
  const login = data => ({ credential, nonce, expectedEmail: env.SEED_ADMIN_EMAIL.toUpperCase(), ...data });
  const sessions = () => storage.prepare("SELECT COUNT(*) AS n FROM collection_records WHERE scope = 'admin_sessions'").get().n;
  const before = sessions();
  assert.equal((await request('/auth/google', 'POST', login({ expectedEmail: 'another@gmail.com' }), 403, '')).code, 'GOOGLE_EMAIL_MISMATCH');
  assert.equal((await request('/auth/google', 'POST', login({ nonce: randomUUID() }), 403, '')).code, 'GOOGLE_SELECTION_EXPIRED');
  assert.equal(sessions(), before);
  assert.equal((await request('/auth/google', 'POST', login({}), 200, '')).user.id, control.user.id);
});

test('changing the login email retires the old Google identity and keeps separate contact addresses', async () => {
  const old = { email: 'previous-login@gmail.com', sub: 'previous-subject' };
  const next = { email: 'current-login@gmail.com', sub: 'current-subject' };
  const { user } = await request('/users', 'POST', { email: old.email, name: 'Email change', password: env.SEED_ADMIN_PASSWORD }, 201);
  const sign = (identity, status) => request('/auth/google', 'POST', { credential: googleToken(identity) }, status, '');
  const first = await sign(old, 200);
  await request('/employees/me', 'PATCH', { details: { accountEmail: next.email, loginEmail: next.email, personalEmail: 'contact@example.test' } }, 200, first.access_token);
  const details = () => JSON.parse(storage.prepare('SELECT details_json FROM employee_profiles WHERE user_id = ?').get(user.id).details_json);
  assert.equal(details().accountEmail, old.email);
  await request('/users/' + user.id, 'PATCH', { email: next.email });
  assert.equal(details().googleSubject, undefined);
  assert.equal(details().loginEmail, next.email);
  assert.equal(details().personalEmail, 'contact@example.test');
  assert.ok((await sign(old, 403)).message.includes(old.email));
  assert.equal((await sign(next, 200)).user.id, user.id);
  await request('/employees/' + user.id, 'PATCH', { email: old.email });
  await sign(next, 403);
  assert.equal((await sign(old, 200)).user.id, user.id);
});

test('admin can assign multiple independent Google emails without changing the primary identity', async () => {
  const create = email => request('/users', 'POST', { email, name: 'User', password: env.SEED_ADMIN_PASSWORD }, 201);
  const { user } = await create('primary-employee@gmail.com');
  const other = (await create('other-employee@gmail.com')).user;
  const first = 'one-alias@gmail.com', second = 'two-alias@gmail.com';
  const patch = (googleEmails, status = 200, id = user.id) => request('/users/' + id, 'PATCH', { googleEmails }, status);
  const login = (email, sub, status = 200) => request('/auth/google', 'POST', { credential: googleToken({ email, sub }) }, status, '');
  const primary = await login(user.email, 'primary');
  await request('/users/' + user.id, 'PATCH', { googleEmails: [first] }, 403, primary.access_token);
  await patch([first, other.email], 409);
  await login(first, 'first', 403);
  await patch([first.toUpperCase(), second]);
  assert.deepEqual((await request('/employees/' + user.id)).employee.googleEmails, [first, second]);
  await patch([first], 409, other.id);
  await request('/users/' + other.id, 'PATCH', { email: second }, 409);
  await request('/users/' + user.id, 'PATCH', { googleEmails: [], previousGoogleEmails: [] }, 409);
  for (const [email, sub] of [[first, 'first'], [second, 'second'], [user.email, 'primary']]) {
    const signed = await login(email, sub);
    assert.equal(signed.user.id, user.id);
    assert.equal(signed.user.email, user.email);
  }
  await login(first, 'impostor', 403);
  await patch([second]);
  await login(first, 'first', 403);
  await login(second, 'impostor', 403);
  await request('/users/' + user.id, 'PATCH', { isActive: false });
  await login(second, 'second', 403);
});

test('Google-only login requires a verified admin session and can safely return to password mode', async () => {
  const google = await request('/auth/google', 'POST', { credential: googleToken() }, 200, '');
  const config = { clientKey: env.GOOGLE_CLIENT_ID, redirectUri: 'http://localhost:3011', allowedDomain: '', enforceGoogleLogin: '100' };
  await request('/system/google-config', 'PUT', config, 422);
  await request('/system/google-config', 'PUT', config, 200, google.token);
  try {
    await request('/auth/login', 'POST', { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }, 403, '');
    await request('/auth/google', 'POST', { credential: googleToken() }, 200, '');
  } finally {
    await request('/system/google-config', 'PUT', { ...config, enforceGoogleLogin: 'optional' }, 200, google.token);
  }
  const restored = await login();
  assert.ok(restored.token);
});

test('revocation survives API restart and configured Google Workspace domain is enforced', async () => {
  const target = await login();
  const key = claimsOf(target.token).sid;
  await request(`/admin/sessions/${key}/revoke`, 'POST', { reason: 'Persistent revocation' });
  await stopServer();
  env.GOOGLE_ALLOWED_DOMAIN = 'example.test';
  await startServer();
  await request('/auth/profile', 'GET', undefined, 401, target.token);
  await request('/auth/profile');
  await request('/auth/google', 'POST', { credential: googleToken() }, 403, '');
  await request('/users', 'POST', { email: 'workspace@example.test', name: 'Workspace', password: env.SEED_ADMIN_PASSWORD }, 201);
  const allowed = await request('/auth/google', 'POST', { credential: googleToken({ email: 'workspace@example.test', hd: 'example.test', sub: 'workspace-user' }) }, 200, '');
  assert.equal(allowed.user.role, 'USER');
});

test('security PIN is stored as a server-side password hash and can only be changed with the current PIN', async () => {
  const session = await login();
  assert.deepEqual(await request('/auth/security-pin', 'GET', undefined, 200, session.token), { configured: false, updatedAt: '' });
  await request('/auth/security-pin', 'POST', { pin: '12345', confirmPin: '12345' }, 422, session.token);
  await request('/auth/security-pin', 'POST', { pin: '123456', confirmPin: '654321' }, 422, session.token);
  await request('/auth/security-pin', 'POST', { pin: '123456', confirmPin: '123456', currentPassword: 'wrong-password' }, 422, session.token);
  const created = await request('/auth/security-pin', 'POST', { pin: '123456', confirmPin: '123456', currentPassword: env.SEED_ADMIN_PASSWORD }, 200, session.token);
  assert.equal(created.configured, true);
  const stored = storage.prepare("SELECT payload_json FROM collection_records WHERE scope = 'user_security_pin' AND owner_id = ?").get(session.user.id).payload_json;
  assert.equal(stored.includes('123456'), false, 'the PIN is not stored in plain text');
  assert.match(JSON.parse(stored).pinHash, /^scrypt\$/);
  assert.deepEqual(await request('/auth/security-pin', 'GET', undefined, 200, session.token), created);
  await request('/auth/security-pin', 'POST', { pin: '654321', confirmPin: '654321', currentPin: '000000' }, 422, session.token);
  const updated = await request('/auth/security-pin', 'POST', { pin: '654321', confirmPin: '654321', currentPin: '123456' }, 200, session.token);
  assert.equal(updated.configured, true);
  assert.notEqual(updated.updatedAt, created.updatedAt);
  await request('/auth/security-pin', 'POST', { pin: '000000', confirmPin: '000000', currentPin: '123456' }, 422, session.token);
  for (let attempt = 0; attempt < 7; attempt += 1) {
    await request('/auth/security-pin', 'POST', { pin: '000000', confirmPin: '000000', currentPin: '000000' }, 422, session.token);
  }
  await request('/auth/security-pin', 'POST', { pin: '000000', confirmPin: '000000', currentPin: '000000' }, 429, session.token);

  const email = 'pin-google-' + randomUUID() + '@example.test';
  await request('/users', 'POST', { email, name: 'Google PIN', password: env.SEED_ADMIN_PASSWORD }, 201);
  const googleOnly = await request('/auth/google', 'POST', {
    credential: googleToken({ email, hd: 'example.test', sub: randomUUID() }),
  }, 200, '');
  const googlePin = await request('/auth/security-pin', 'POST', { pin: '246810', confirmPin: '246810' }, 200, googleOnly.access_token || googleOnly.token);
  assert.equal(googlePin.configured, true, 'a fresh Google login can set a PIN without a local password');
});

test('server TOTP enrollment, backup codes and password and Google login challenges are enforced', async () => {
  await stopServer();
  env.GOOGLE_ALLOWED_DOMAIN = '';
  await startServer();
  const session = await login();
  const setup = await request('/auth/2fa/enrollment', 'POST', {}, 200, session.token);
  assert.match(setup.secret, /^[A-Z2-7]{32}$/);
  assert.match(setup.otpauthUrl, /^otpauth:\/\/totp\//);
  assert.equal(setup.otpauthUrl.includes(env.SEED_ADMIN_EMAIL), false, 'the user label is URL encoded');
  const storedPending = storage.prepare("SELECT payload_json FROM collection_records WHERE scope = 'user_two_factor_auth' AND owner_id = ?").get(session.user.id);
  assert.ok(storedPending);
  assert.equal(storedPending.payload_json.includes(setup.secret), false, 'pending secret is encrypted at rest');
  await request('/auth/2fa/enrollment/verify', 'POST', { code: '000000' }, 422, session.token);
  const enabled = await request('/auth/2fa/enrollment/verify', 'POST', { code: totpCode(setup.secret) }, 200, session.token);
  assert.equal(enabled.enabled, true);
  assert.equal(enabled.backupCodes.length, 10);
  const storedEnabled = storage.prepare("SELECT payload_json FROM collection_records WHERE scope = 'user_two_factor_auth' AND owner_id = ?").get(session.user.id).payload_json;
  assert.equal(storedEnabled.includes(setup.secret), false, 'active secret is encrypted at rest');
  assert.equal(storedEnabled.includes(enabled.backupCodes[0]), false, 'recovery codes are hashed at rest');
  assert.equal((await request('/auth/2fa', 'GET', undefined, 200, session.token)).backupCodeCount, 10);
  assert.equal((await request('/admin/sessions', 'GET', undefined, 200, session.token)).data.find(row => row.key === claimsOf(session.token).sid).mfaVerified, true);
  await request('/auth/profile', 'GET', undefined, 401, control.token);

  const passwordChallenge = await request('/auth/login', 'POST', { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }, 200, '');
  assert.equal(passwordChallenge.mfaRequired, true);
  assert.equal(passwordChallenge.access_token, undefined);
  await request('/auth/2fa/login', 'POST', { challengeToken: passwordChallenge.challengeToken, code: '000000' }, 401, '');
  const passwordSession = await request('/auth/2fa/login', 'POST', { challengeToken: passwordChallenge.challengeToken, code: totpCode(setup.secret) }, 200, '');
  await request('/auth/profile', 'GET', undefined, 200, passwordSession.access_token);

  const googleChallenge = await request('/auth/google', 'POST', { credential: googleToken() }, 200, '');
  assert.equal(googleChallenge.mfaRequired, true);
  const googleSession = await request('/auth/2fa/login', 'POST', { challengeToken: googleChallenge.challengeToken, code: enabled.backupCodes[0] }, 200, '');
  await request('/auth/profile', 'GET', undefined, 200, googleSession.access_token);
  assert.equal((await request('/auth/2fa', 'GET', undefined, 200, googleSession.access_token)).backupCodeCount, 9, 'a recovery code can only be used once');
  const rotatedCodes = await request('/auth/2fa/recovery-codes', 'POST', { code: totpCode(setup.secret) }, 200, googleSession.access_token);
  assert.equal(rotatedCodes.backupCodes.length, 10);
  const rotatedChallenge = await request('/auth/login', 'POST', { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }, 200, '');
  await request('/auth/2fa/login', 'POST', { challengeToken: rotatedChallenge.challengeToken, code: enabled.backupCodes[1] }, 401, '');
  await request('/auth/2fa/login', 'POST', { challengeToken: rotatedChallenge.challengeToken, code: totpCode(setup.secret) }, 200, '');

  await request('/auth/2fa/disable', 'POST', { code: '000000' }, 422, googleSession.access_token);
  await request('/auth/2fa/disable', 'POST', { code: totpCode(setup.secret) }, 200, googleSession.access_token);
  assert.equal((await request('/auth/2fa', 'GET', undefined, 200, googleSession.access_token)).enabled, false);
  assert.ok((await login()).token, 'password login returns to normal after MFA is disabled');

  const secondSetup = await request('/auth/2fa/enrollment', 'POST', {}, 200, googleSession.access_token);
  await request('/auth/2fa/enrollment/verify', 'POST', { code: totpCode(secondSetup.secret) }, 200, googleSession.access_token);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const challenge = await request('/auth/login', 'POST', { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }, 200, '');
    await request('/auth/2fa/login', 'POST', { challengeToken: challenge.challengeToken, code: 'not-a-code' }, 401, '');
  }
  const lockedChallenge = await request('/auth/login', 'POST', { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }, 200, '');
  await request('/auth/2fa/login', 'POST', { challengeToken: lockedChallenge.challengeToken, code: totpCode(secondSetup.secret) }, 429, '');
});
