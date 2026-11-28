import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createCampServer, hashAccessCode, contentKey, sealContent, openContent, COURSE, BASE, validateRecords } from './server.mjs';

test('AES-GCM verifies both encryption key and course package integrity', () => {
  const key = randomBytes(32);
  const data = { course: COURSE, lessons: Array.from({ length: 15 }, () => ({})), files: {} };
  const sealed = sealContent(data, key);
  assert.deepEqual(openContent(sealed, key), data);
  assert.throws(() => openContent(sealed, randomBytes(32)));
  sealed[sealed.length - 1] ^= 1;
  assert.throws(() => openContent(sealed, key));
  assert.throws(() => contentKey('123456'));
});

test('invalid or duplicate access records are rejected', () => {
  assert.throws(() => validateRecords([{}]));
});

test('production refuses HTTP origins and missing keys', async () => {
  await assert.rejects(createCampServer({ env: {} }), /CAMP_CONTENT_KEY/);
  await assert.rejects(createCampServer({ env: { CAMP_CONTENT_KEY: randomBytes(32).toString('hex'), NODE_ENV: 'production', APP_ORIGIN: 'http://example.com' } }), /HTTPS/);
});

test('private lesson, replay and PDF require a valid non-revoked session', async (t) => {
  const key = randomBytes(32).toString('hex');
  const secret = randomBytes(24).toString('base64url');
  const record = { id: 'student-test', ...await hashAccessCode(secret), version: 1, active: true, expiresAt: null };
  let clock = Date.now();
  const privateSentence = 'PRIVATE_SENTENCE_NOT_IN_PUBLIC_RESPONSE';
  const data = { course: COURSE, title: 'Reading camp', files: { 'day-1': { filename: '第一课.pdf', base64: Buffer.from('%PDF-private-file').toString('base64') } }, lessons: Array.from({ length: 15 }, (_, i) => ({ day: i + 1, week: Math.floor(i / 5) + 1, ref: 'C16 T1P1', title: 'Lesson ' + (i + 1), level: '基础', types: '判断', focus: '读句', date: '2026-11-23', replay: 'https://meeting.tencent.com/crm/PRIVATE', password: 'PRIVATE_PASSWORD', announcement: 'PRIVATE_NOTICE', thinking_text: privateSentence, material: i === 0 ? { pdfId: 'day-1' } : null })) };
  const server = await createCampServer({ env: { CAMP_CONTENT_KEY: key, APP_ORIGIN: 'https://knowledge.lyzx666.cn', NODE_ENV: 'production' }, data, loadRecords: async () => [record], now: () => clock });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  t.after(() => { server.closeAllConnections(); server.close(); });
  const get = (path, cookie) => fetch(origin + path, { headers: cookie ? { Cookie: cookie } : {} });
  const post = (path, code, headers = {}) => fetch(origin + BASE + '/api/' + path, { method: 'POST', headers: { Origin: 'https://knowledge.lyzx666.cn', 'Content-Type': 'application/json', 'X-Camp-Request': '1', ...headers }, body: JSON.stringify({ code }) });
  await t.test('public catalog and page contain no private data', async () => {
    for (const path of [BASE, BASE + '/assets/client.js', BASE + '/api/catalog']) {
      const res = await get(path); assert.equal(res.status, 200);
      const body = await res.text();
      for (const marker of [privateSentence, 'PRIVATE_PASSWORD', 'PRIVATE_NOTICE', '/crm/PRIVATE', '%PDF-private-file']) assert.ok(!body.includes(marker));
      assert.ok(!body.includes(key));
    }
    const catalog = await (await get(BASE + '/api/catalog')).json();
    assert.equal(catalog.lessons.length, 15); assert.equal(catalog.price_cny, null);
    assert.ok(!('replay' in catalog.lessons[0]));
  });
  await t.test('direct lesson, file and filesystem probes are denied', async () => {
    assert.equal((await get(BASE + '/api/lessons/1')).status, 401);
    assert.equal((await get(BASE + '/api/lessons/1/pdf')).status, 401);
    for (const path of ['/private/course.enc', '/.local/env', '/server.mjs', BASE + '/api/lessons/16', BASE + '/api/lessons/01']) assert.equal((await get(path)).status, 404);
  });
  await t.test('cross-origin and unsupported requests cannot unlock', async () => {
    assert.equal((await post('unlock', record.id + '.' + secret, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await get(BASE + '/api/unlock')).status, 405);
    assert.equal((await post('unlock', 'bad-code')).status, 401);
    assert.equal((await post('unlock', record.id + '.' + 'X'.repeat(32))).status, 401);
  });
  const login = await post('unlock', record.id + '.' + secret);
  assert.equal(login.status, 200);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/); assert.match(setCookie, /SameSite=Strict/); assert.match(setCookie, /Secure/);
  assert.ok(!setCookie.includes(secret));
  const cookie = setCookie.split(';')[0];
  await t.test('authorized lesson and PDF download work without public caching', async () => {
    const res = await get(BASE + '/api/lessons/1', cookie);
    assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal((await res.json()).thinking_text, privateSentence);
    const pdf = await get(BASE + '/api/lessons/1/pdf', cookie);
    assert.equal(pdf.status, 200); assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.match(pdf.headers.get('content-disposition'), /filename\*=UTF-8/);
    assert.equal(await pdf.text(), '%PDF-private-file');
    assert.equal((await get(BASE + '/api/lessons/2/pdf', cookie)).status, 404);
  });
  await t.test('tampered, expired and revoked credentials fail closed', async () => {
    assert.equal((await get(BASE + '/api/lessons/1', cookie + 'tampered')).status, 401);
    record.active = false;
    assert.equal((await get(BASE + '/api/lessons/1', cookie)).status, 401);
    assert.equal((await get(BASE + '/api/lessons/1/pdf', cookie)).status, 401);
    record.active = true; record.version++;
    assert.equal((await get(BASE + '/api/lessons/1', cookie)).status, 401);
    record.version--; clock += 8 * 86_400_000;
    assert.equal((await get(BASE + '/api/lessons/1', cookie)).status, 401);
    clock -= 8 * 86_400_000;
    record.expiresAt = clock - 1;
    assert.equal((await post('unlock', record.id + '.' + secret)).status, 401);
    record.expiresAt = null;
  });
  await t.test('logout clears browser session cookie', async () => {
    const res = await post('logout', '');
    assert.equal(res.status, 200); assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
  });
});

test('guess attempts are throttled', async (t) => {
  const server = await createCampServer({ env: { CAMP_CONTENT_KEY: randomBytes(32).toString('hex'), APP_ORIGIN: 'http://127.0.0.1:4317' }, data: { course: COURSE, title: 'test', files: {}, lessons: Array.from({ length: 15 }, (_, i) => ({ day: i + 1 })) }, loadRecords: async () => [] });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  let status;
  for (let i = 0; i < 21; i++) {
    const res = await fetch('http://127.0.0.1:' + server.address().port + BASE + '/api/unlock', { method: 'POST', headers: { Origin: 'http://127.0.0.1:4317', 'Content-Type': 'application/json', 'X-Camp-Request': '1' }, body: JSON.stringify({ code: 'bad' }) });
    status = res.status; await res.text();
  }
  assert.equal(status, 429);
});
