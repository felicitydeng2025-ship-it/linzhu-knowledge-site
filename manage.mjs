import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { COURSE, contentKey, sealContent, hashAccessCode, validateRecords } from './server.mjs';

const DIR = dirname(fileURLToPath(import.meta.url));
const LOCAL = resolve(DIR, '.local');
const ACCESS = resolve(LOCAL, 'access.json');
const [command, ...args] = process.argv.slice(2);
async function localKey() {
  const value = process.env.CAMP_CONTENT_KEY || /^CAMP_CONTENT_KEY=(.+)$/m.exec(await readFile(resolve(LOCAL, 'env'), 'utf8'))?.[1];
  return contentKey(value?.trim());
}
async function saveAccess(records) {
  validateRecords(records);
  const temp = ACCESS + '.tmp';
  await writeFile(temp, JSON.stringify(records, null, 2), { mode: 0o600 });
  await rename(temp, ACCESS);
}
async function pack(sourcePath, pdfDir) {
  if (!sourcePath || !pdfDir) throw new Error('Usage: node manage.mjs pack <teacher-json> <pdf-directory>');
  const source = JSON.parse(await readFile(resolve(sourcePath), 'utf8'));
  if (!Array.isArray(source.lessons) || source.lessons.length !== 15) throw new Error('Expected fifteen lessons');
  const data = { course: COURSE, title: 'AI × 阅读思维训练营', lessons: [], files: {} };
  for (const raw of source.lessons) {
    const lesson = Object.fromEntries(['day', 'date', 'week', 'ref', 'title', 'level', 'types', 'focus', 'replay', 'password', 'announcement', 'thinking_text'].map((key) => [key, raw[key] ?? null]));
    if (!Number.isInteger(lesson.day) || lesson.day < 1 || lesson.day > 15 || data.lessons.some((l) => l.day === lesson.day)) throw new Error('Invalid lesson day');
    if (lesson.replay && !/^https:\/\/meeting\.tencent\.com\//.test(lesson.replay)) throw new Error('Unexpected replay origin');
    const material = raw.material;
    if (material) {
      const filename = basename(material.pdf_filename);
      if (filename !== material.pdf_filename) throw new Error('Unexpected PDF filename');
      const bytes = await readFile(resolve(pdfDir, filename));
      if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error('Not a PDF');
      const id = 'day-' + lesson.day;
      data.files[id] = { filename, base64: bytes.toString('base64') };
      lesson.material = {
        term_count: material.terms.length,
        sentence_count: material.sentences.length,
        terms: material.terms.map((t) => ({ term: t.term, meaning: t.meaning })),
        sentences: material.sentences.map((s) => Object.fromEntries(['id', 'original', 'main', 'layers', 'meaning', 'trap', 'check'].map((k) => [k, s[k]]))),
        pdfId: id
      };
    } else lesson.material = null;
    if (/\b[A-Za-z]:[\\/]/.test(JSON.stringify(lesson))) throw new Error('A local source path remains in lesson content; remove it before packaging');
    data.lessons.push(lesson);
  }
  data.lessons.sort((a, b) => a.day - b.day);
  const encrypted = sealContent(data, await localKey());
  await mkdir(resolve(DIR, 'private'), { recursive: true });
  await writeFile(resolve(DIR, 'private/course.enc'), encrypted);
  console.log(`Encrypted ${data.lessons.length} lessons and ${Object.keys(data.files).length} PDFs. No plaintext content or key was written to the repository.`);
}

try {
  if (command === 'init') {
    await mkdir(LOCAL, { recursive: true });
    await writeFile(resolve(LOCAL, 'env'), `CAMP_CONTENT_KEY=${randomBytes(32).toString('hex')}\nAPP_ORIGIN=http://127.0.0.1:4317\nNODE_ENV=development\nHOST=127.0.0.1\nPORT=4317\n`, { flag: 'wx', mode: 0o600 });
    await writeFile(ACCESS, '[]', { flag: 'wx', mode: 0o600 });
    console.log('Created ignored local configuration. Back up .local/env securely; it contains the content key.');
  } else if (command === 'pack') await pack(args[0], args[1]);
  else if (command === 'issue') {
    const records = validateRecords(JSON.parse(await readFile(ACCESS, 'utf8')));
    const id = 'student-' + randomBytes(5).toString('hex');
    const secret = randomBytes(24).toString('base64url');
    const expiresAt = args[0] ? Date.parse(args[0]) : null;
    if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= Date.now())) throw new Error('Supply a future ISO timestamp, or omit it for no access expiry');
    records.push({ id, ...await hashAccessCode(secret), active: true, version: 1, expiresAt });
    await saveAccess(records);
    await writeFile(resolve(LOCAL, id + '.txt'), `邓老师 AI × 阅读思维训练营\n个人学习码：${id}.${secret}\n入口：/training/reading-thinking\n请在老师发给你的知识站课程入口使用，勿公开转发。\n`, { flag: 'wx', mode: 0o600 });
    console.log('Created one personal code. Its plaintext is only in ignored .local/' + id + '.txt; share it privately with the enrolled learner.');
  } else if (command === 'revoke') {
    const records = validateRecords(JSON.parse(await readFile(ACCESS, 'utf8')));
    const record = records.find((r) => r.id === args[0]);
    if (!record) throw new Error('Unknown access ID');
    record.active = false; record.version++;
    await saveAccess(records); console.log('Revoked access and invalidated prior sessions for this code.');
  } else if (command === 'export-access') {
    const records = validateRecords(JSON.parse(await readFile(ACCESS, 'utf8')));
    await writeFile(resolve(LOCAL, 'CAMP_ACCESS_RECORDS.txt'), JSON.stringify(records), { mode: 0o600 });
    console.log('Wrote ignored .local/CAMP_ACCESS_RECORDS.txt for the hosting environment variable. No plaintext codes are included.');
  } else console.log('Commands: init | pack <teacher-json> <pdf-directory> | issue [future-ISO-timestamp] | revoke <access-id> | export-access');
} catch (error) { console.error(error.message); process.exitCode = 1; }
