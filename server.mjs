import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCipheriv, createDecipheriv, randomBytes, scrypt, timingSafeEqual, createHmac, hkdfSync } from 'node:crypto';
import { promisify } from 'node:util';
import { gzipSync, gunzipSync } from 'node:zlib';

export const BASE = '/training/reading-thinking';
export const COURSE = 'linzhu-reading-thinking-15';
const DIR = dirname(fileURLToPath(import.meta.url));
const KDF = promisify(scrypt);
const MAGIC = Buffer.from('LYZX-CAMP-01\0');
const CONTEXT = Buffer.from(COURSE);
const COOKIE = 'linzhu_reading_camp';
const DAY_MS = 86_400_000;
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export function contentKey(value) {
  if (!/^[a-f0-9]{64}$/i.test(value || '')) throw new Error('CAMP_CONTENT_KEY must be 32 random bytes encoded as 64 hex characters');
  return Buffer.from(value, 'hex');
}
export function sealContent(data, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(CONTEXT);
  const encrypted = Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(data)))), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), encrypted]);
}
export function openContent(bytes, key) {
  if (bytes.length < MAGIC.length + 28 || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Invalid encrypted course');
  const offset = MAGIC.length;
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(offset, offset + 12));
  decipher.setAAD(CONTEXT);
  decipher.setAuthTag(bytes.subarray(offset + 12, offset + 28));
  const plain = Buffer.concat([decipher.update(bytes.subarray(offset + 28)), decipher.final()]);
  const data = JSON.parse(gunzipSync(plain, { maxOutputLength: 24 * 1024 * 1024 }).toString('utf8'));
  if (data.course !== COURSE || data.lessons?.length !== 15) throw new Error('Incorrect course payload');
  return data;
}
export async function hashAccessCode(secret, salt = randomBytes(16).toString('hex')) {
  const hash = await KDF(secret, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return { salt, hash: hash.toString('hex') };
}
export function validateRecords(value) {
  if (!Array.isArray(value) || value.length > 1000) throw new Error('Invalid access records');
  const ids = new Set();
  for (const r of value) {
    if (!r || !/^[a-z0-9-]{4,40}$/.test(r.id) || ids.has(r.id) || !/^[a-f0-9]{32}$/.test(r.salt) || !/^[a-f0-9]{64}$/.test(r.hash) || !Number.isSafeInteger(r.version) || r.version < 1 || typeof r.active !== 'boolean' || (r.expiresAt !== null && (!Number.isSafeInteger(r.expiresAt) || r.expiresAt <= 0))) throw new Error('Invalid access record');
    ids.add(r.id);
  }
  return value;
}
function sign(payload, key) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return body + '.' + createHmac('sha256', key).update(body).digest('base64url');
}
function unpack(token, key, now) {
  if (typeof token !== 'string' || token.length > 1200 || !/^[\w-]+\.[\w-]+$/.test(token)) return null;
  try {
    const [body, sig] = token.split('.');
    const expected = createHmac('sha256', key).update(body).digest();
    const supplied = Buffer.from(sig, 'base64url');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (p.course !== COURSE || !Number.isSafeInteger(p.exp) || p.exp <= now || typeof p.sub !== 'string' || !Number.isSafeInteger(p.version)) return null;
    return p;
  } catch { return null; }
}
function cookieValue(header) {
  if (typeof header !== 'string' || header.length > 8192) return '';
  const cookies = header.split(';').map((v) => v.trim());
  const found = cookies.filter((v) => v.startsWith(COOKIE + '='));
  return found.length === 1 ? found[0].slice(COOKIE.length + 1) : '';
}
function publicCatalog(data) {
  return {
    title: data.title,
    practice_url: 'https://ielts.lyzx666.cn/',
    vocabulary_url: 'https://wordspring.lyzx666.cn/',
    price_cny: null,
    lessons: data.lessons.map((l) => ({ day: l.day, week: l.week, ref: l.ref, title: l.title, level: l.level, types: l.types, focus: l.focus, pdfReady: Boolean(l.material?.pdfId), replayReady: Boolean(l.replay), noticeReady: Boolean(l.announcement) }))
  };
}

const PAGE = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="邓老师AI加阅读思维训练营，15天剑桥雅思阅读自学路径。"><title>AI × 阅读思维训练营 · 林语竹心</title><link rel="stylesheet" href="${BASE}/assets/styles.css"><script src="${BASE}/assets/client.js" defer></script></head><body>
<header class="top"><div class="wrap nav-row"><a class="brand" href="https://knowledge.lyzx666.cn/"><span class="brand-mark" aria-hidden="true">竹</span>林语竹心知识站</a><nav aria-label="知识站导航"><a href="https://knowledge.lyzx666.cn/shares">分享</a><a href="https://knowledge.lyzx666.cn/reading">外刊阅读</a><a href="https://knowledge.lyzx666.cn/training">训练</a><button id="theme" type="button" class="text-button">深色</button></nav></div></header>
<main class="wrap"><section class="hero"><div><p class="eyebrow">邓老师带练 · 自学训练营</p><h1>AI × 阅读思维训练</h1><p class="lead">把“看懂解析”，练成有证据的独立判断。</p><p class="muted">15篇剑桥阅读，从定位和读句，到比较证据、解释错因。每天完成一篇，保留自己的第一判断，再选择视频或文字讲解复盘。</p><div class="tags"><span>15天学习路径</span><span>每次60–90分钟</span><span>前五课词汇与拆句PDF</span></div></div>
<section class="access" aria-labelledby="access-title"><h2 id="access-title">进入我的训练营</h2><div id="access-state"><p>正在检查学习权限…</p></div><form id="unlock-form" hidden><label for="code">个人学习码</label><input id="code" name="code" type="password" maxlength="120" autocomplete="off" required placeholder="粘贴邓老师发给你的学习码"><button class="button primary" id="unlock" type="submit">解锁课程</button><p class="muted small">已报名的同学凭个人学习码进入。<a href="https://knowledge.lyzx666.cn/about">联系邓老师了解加入方式</a></p></form><p id="access-message" class="message" role="status" aria-live="polite"></p></section></section>
<section class="workflow" aria-label="每天学习流程"><span>1 独立限时做题</span><span>2 视频或思维讲解</span><span>3 今日学习公告</span><span>4 词汇与长难句回练</span></section>
<div id="load-error" role="alert" hidden></div><div class="study-layout"><aside class="catalog"><h2>15天课程目录</h2><label class="sr-only" for="course-search">搜索课程</label><input id="course-search" type="search" placeholder="搜索篇名或 C16 T1P1"><div id="lesson-list" aria-live="polite"><p>正在读取目录…</p></div></aside><section class="detail" aria-label="每日学习内容"><div id="lesson-head"></div><nav id="stages" class="stages" aria-label="学习环节"><button data-stage="1" aria-pressed="true">先做题</button><button data-stage="2" aria-pressed="false">思维讲解</button><button data-stage="3" aria-pressed="false">学习公告</button><button data-stage="4" aria-pressed="false">词汇拆句</button></nav><div id="lesson-panel" class="panel" aria-live="polite"><p>正在读取课程…</p></div><div id="progress-controls" class="progress-controls" hidden><p class="muted small">完成标记只保存在当前浏览器，不代表第三方系统已提交作业。</p><button class="button" id="complete" type="button">标记本课已完成</button></div></section></div></main>
<footer class="wrap footer">林语竹心 · AI辅助练习，思维训练回到证据。<br>回放按腾讯会议实际权限观看；尚未收录的内容会在对应课次注明。</footer><div id="toast" role="status" class="toast" aria-live="polite"></div></body></html>`;

export async function createCampServer(options = {}) {
  const env = options.env || process.env;
  const production = env.NODE_ENV === 'production';
  const key = contentKey(env.CAMP_CONTENT_KEY);
  const sessionKey = Buffer.from(hkdfSync('sha256', key, Buffer.from(COURSE), Buffer.from('session-v1'), 32));
  const appOrigin = new URL(env.APP_ORIGIN || 'http://127.0.0.1:4317').origin;
  if (production && !appOrigin.startsWith('https://')) throw new Error('Production APP_ORIGIN must use HTTPS');
  if (!production && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(appOrigin).hostname)) throw new Error('Non-production mode is restricted to loopback');
  const loadRecords = options.loadRecords || (async () => {
    if (env.CAMP_ACCESS_RECORDS) return validateRecords(JSON.parse(env.CAMP_ACCESS_RECORDS));
    return validateRecords(JSON.parse(await readFile(resolve(env.CAMP_ACCESS_FILE || resolve(DIR, '.local/access.json')), 'utf8')));
  });
  await loadRecords();
  const data = options.data || openContent(await readFile(resolve(env.CAMP_CONTENT_FILE || resolve(DIR, 'private/course.enc'))), key);
  if (data.course !== COURSE || data.lessons?.length !== 15) throw new Error('Course content unavailable');
  const [client, styles] = await Promise.all([readFile(resolve(DIR, 'client.js')), readFile(resolve(DIR, 'styles.css'))]);
  const catalog = publicCatalog(data);
  const buckets = new Map();
  let kdfActive = 0;
  const now = options.now || Date.now;
  function limit(id, max, window) {
    const time = now();
    if (buckets.size > 5000) for (const [id, b] of buckets) { if (b.until <= time) buckets.delete(id); }
    if (buckets.size > 5000) return false;
    const b = buckets.get(id);
    if (!b || b.until <= time) { buckets.set(id, { n: 1, until: time + window }); return true; }
    b.n += 1; return b.n <= max;
  }
  async function entitlement(req) {
    const token = unpack(cookieValue(req.headers.cookie), sessionKey, now());
    if (!token) return null;
    const record = (await loadRecords()).find((r) => r.id === token.sub);
    return record && record.active && record.version === token.version && (!record.expiresAt || record.expiresAt > now()) ? record : null;
  }
  function headers(res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Cookie');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'");
    if (production) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
  function send(res, status, body, mime = 'application/json; charset=utf-8') {
    res.statusCode = status; res.setHeader('Content-Type', mime); res.end(typeof body === 'object' && !Buffer.isBuffer(body) ? JSON.stringify(body) : body);
  }
  function sessionCookie(value, seconds) { return `${COOKIE}=${value}; Path=${BASE}; HttpOnly; SameSite=Strict; Max-Age=${seconds}${production ? '; Secure' : ''}`; }
  const server = http.createServer(async (req, res) => {
    headers(res);
    try {
      const path = new URL(req.url, appOrigin).pathname;
      const method = req.method;
      if (method === 'GET' && path === '/healthz') return send(res, 200, { ok: true });
      if (method === 'GET' && path === '/') { res.writeHead(302, { Location: BASE }); return res.end(); }
      if (method === 'GET' && (path === BASE || path === BASE + '/')) return send(res, 200, PAGE, 'text/html; charset=utf-8');
      if (method === 'GET' && path === BASE + '/assets/client.js') return send(res, 200, client, 'text/javascript; charset=utf-8');
      if (method === 'GET' && path === BASE + '/assets/styles.css') return send(res, 200, styles, 'text/css; charset=utf-8');
      if (method === 'GET' && path === BASE + '/api/catalog') return send(res, 200, catalog);
      if (method === 'GET' && path === BASE + '/api/session') {
        const record = await entitlement(req);
        return send(res, 200, record ? { authenticated: true, learner: record.id } : { authenticated: false });
      }
      if (path === BASE + '/api/unlock' || path === BASE + '/api/logout') {
        if (method !== 'POST') return send(res, 405, { error: '请使用课程页面中的按钮。' });
        if (req.headers.origin !== appOrigin || req.headers['x-camp-request'] !== '1' || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return send(res, 403, { error: '请从课程页面操作。' });
        if (path.endsWith('/logout')) { res.setHeader('Set-Cookie', sessionCookie('', 0)); return send(res, 200, { ok: true }); }
        const ip = env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim() : req.socket.remoteAddress;
        if (!limit('global', 100, 60_000) || !limit('ip:' + ip, 20, 15 * 60_000)) { res.setHeader('Retry-After', '900'); return send(res, 429, { error: '尝试次数较多，请稍后再试。' }); }
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 2048) { send(res, 413, { error: '输入内容过长。' }); req.resume(); return; } chunks.push(chunk); }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, { error: '请重新输入学习码。' }); }
        const code = String(input?.code ?? '').trim();
        const match = /^([a-z0-9-]{4,40})\.([A-Za-z0-9_-]{32})$/.exec(code);
        if (!match) return send(res, 401, { error: '学习码无效或已停用，请核对后重试。' });
        const [, id, secret] = match;
        if (!limit('code:' + id, 8, 15 * 60_000)) { res.setHeader('Retry-After', '900'); return send(res, 429, { error: '尝试次数较多，请稍后再试。' }); }
        const record = (await loadRecords()).find((r) => r.id === id);
        if (kdfActive >= 2) { res.setHeader('Retry-After', '3'); return send(res, 429, { error: '正在处理其他登录，请稍后重试。' }); }
        kdfActive++;
        let candidate;
        try { candidate = await hashAccessCode(secret, record?.salt || '0'.repeat(32)); } finally { kdfActive--; }
        if (!record || !record.active || (record.expiresAt && record.expiresAt <= now()) || !timingSafeEqual(Buffer.from(candidate.hash, 'hex'), Buffer.from(record.hash, 'hex'))) return send(res, 401, { error: '学习码无效或已停用，请核对后重试。' });
        const exp = Math.min(now() + 7 * DAY_MS, record.expiresAt || Number.MAX_SAFE_INTEGER);
        const token = sign({ course: COURSE, sub: id, version: record.version, exp }, sessionKey);
        res.setHeader('Set-Cookie', sessionCookie(token, Math.max(1, Math.floor((exp - now()) / 1000))));
        return send(res, 200, { authenticated: true, learner: id });
      }
      const lessonMatch = new RegExp('^' + BASE + '/api/lessons/([1-9]|1[0-5])(/pdf)?$').exec(path);
      if (lessonMatch && method === 'GET') {
        if (!await entitlement(req)) return send(res, 401, { error: '请先用个人学习码解锁课程。' });
        const lesson = data.lessons.find((l) => l.day === Number(lessonMatch[1]));
        if (!lesson) return send(res, 404, { error: '没有找到这一天的课程。' });
        if (!lessonMatch[2]) return send(res, 200, lesson);
        const file = data.files[lesson.material?.pdfId];
        if (!file) return send(res, 404, { error: '本课PDF尚未收录。' });
        res.setHeader('Content-Disposition', `attachment; filename="Day${lesson.day}-reading.pdf"; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
        return send(res, 200, Buffer.from(file.base64, 'base64'), 'application/pdf');
      }
      return send(res, 404, { error: '没有找到此页面。' });
    } catch {
      // Do not log submitted codes, cookies, decrypted content or key material.
      if (!res.headersSent) send(res, 503, { error: '课程服务暂时不可用，请稍后重试或联系邓老师。' });
      else res.end();
    }
  });
  server.requestTimeout = 15_000; server.headersTimeout = 10_000; server.maxHeadersCount = 40;
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const server = await createCampServer();
    const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
    const port = Number(process.env.PORT || 4317);
    server.listen(port, host, () => console.log(`Reading camp listening on port ${port}`));
  } catch (error) { console.error('Reading camp did not start: ' + error.message); process.exitCode = 1; }
}
