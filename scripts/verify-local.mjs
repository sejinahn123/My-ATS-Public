import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { loadLocalEnv } from './load-local-env.mjs';

loadLocalEnv();
const base = process.env.LOCAL_TEST_BASE_URL || `http://localhost:${process.env.WEB_PORT || 5173}`;
const require = createRequire(new URL('../lib/db/package.json', import.meta.url));
const { Client } = require('pg');
const db = new Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const users = [];
function session() {
  let cookie = '';
  return async (path, { method = 'GET', body, status = 200 } = {}) => {
    const headers = new Headers();
    if (cookie) headers.set('cookie', cookie);
    if (body && !(body instanceof FormData)) headers.set('content-type', 'application/json');
    const response = await fetch(`${base}/api${path}`, {
      method, headers, signal: AbortSignal.timeout(20_000),
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    });
    const setCookie = response.headers.getSetCookie()[0];
    if (setCookie) cookie = setCookie.split(';')[0];
    const text = await response.text();
    assert.equal(response.status, status, `${method} ${path}: ${text.slice(0, 300)}`);
    if (status === 204) return null;
    assert.match(response.headers.get('content-type') || '', /application\/json/, `${path} returned HTML instead of JSON`);
    return JSON.parse(text);
  };
}

export function samplePdf() {
  const content = 'BT /F1 12 Tf 50 750 Td (Local QA resume: React TypeScript Express PostgreSQL developer with project experience.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  return Buffer.from(`${pdf}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

try {
  const api = session();
  assert.equal((await api('/healthz')).status, 'ok');
  await api('/dashboard', { status: 401 });
  await api('/auth/me', { status: 401 });
  console.log('PASS: frontend proxy, DB health, unauthenticated access');

  const password = randomBytes(18).toString('hex');
  const email = `local-qa-${Date.now()}@example.test`;
  const account = await api('/auth/register', { method: 'POST', status: 201, body: { email, password, name: '로컬 기능 검증' } });
  users.push(account.id);
  assert.equal((await api('/auth/me')).id, account.id);
  await api('/auth/logout', { method: 'POST' });
  await api('/auth/me', { status: 401 });
  await api('/auth/login', { method: 'POST', status: 401, body: { email, password: 'wrong-password' } });
  await api('/auth/login', { method: 'POST', body: { email, password } });
  assert.equal((await api('/auth/me')).subscriptionStatus, 'free');
  console.log('PASS: registration, login, invalid password, session persistence, logout');

  const resume = await api('/resumes', { method: 'POST', status: 201, body: { title: '로컬 검증 이력서', content: '<p>React와 TypeScript, Express, PostgreSQL 프로젝트 경험이 있습니다.</p>' } });
  const company = await api('/companies', { method: 'POST', status: 201, body: { name: '로컬 검증 회사', jobDescription: 'React와 Express 개발자' } });
  assert.equal((await api(`/resumes/${resume.id}`)).title, resume.title);
  await api(`/resumes/${resume.id}`, { method: 'PATCH', body: { title: '수정된 검증 이력서' } });
  assert.equal((await api(`/resumes/${resume.id}`)).title, '수정된 검증 이력서');
  await api(`/companies/${company.id}`, { method: 'PATCH', body: { notes: '수정 검증' } });
  assert.equal((await api(`/companies/${company.id}`)).notes, '수정 검증');
  const dashboard = await api('/dashboard');
  assert.equal(dashboard.totalResumes, 1);
  assert.equal(dashboard.totalCompanies, 1);
  for (const key of ['recentAnalyses', 'recentInterviews']) assert.ok(Array.isArray(dashboard[key]));
  for (const route of ['/resumes', '/companies', '/analyses', '/interviews', '/subscription/plans']) assert.ok(Array.isArray(await api(route)));
  assert.equal((await api('/subscription/me')).status, 'free');
  console.log('PASS: resume/company create, read, update; dashboard, lists, subscription');

  const other = session();
  const second = await other('/auth/register', { method: 'POST', status: 201, body: { email: `other-${email}`, password, name: '접근 권한 검증' } });
  users.push(second.id);
  await other(`/resumes/${resume.id}`, { status: 404 });
  await other(`/companies/${company.id}`, { status: 404 });
  console.log('PASS: records are isolated between users');

  const aiKey = await db.query("SELECT value FROM settings WHERE key = 'ai_api_key'");
  if (!process.env.AI_INTEGRATIONS_OPENAI_API_KEY && !aiKey.rows[0]?.value) {
    const failure = await api('/analyses', { method: 'POST', status: 503, body: { resumeId: resume.id, companyId: company.id } });
    assert.match(failure.error, /API/);
    assert.equal((await api('/subscription/me')).analysesUsed, 0);
    const guided = await api('/cover-letter/guided-prompts', { method: 'POST', body: { resumeId: resume.id } });
    assert.equal(guided.usedFallback, true);
    assert.ok(guided.prompts.length > 0);
    console.log('PASS: missing AI key gives guidance without consuming quota; guided questions fall back');
  } else console.log('SKIP: live paid AI generation (configured key)');

  const form = new FormData();
  form.set('file', new Blob([samplePdf()], { type: 'application/pdf' }), 'local-qa.pdf');
  const uploaded = await api('/resumes/upload', { method: 'POST', status: 201, body: form });
  assert.match(uploaded.content, /React/);
  console.log('PASS: PDF upload and text extraction');
  await api(`/resumes/${uploaded.id}`, { method: 'DELETE', status: 204 });
  await api(`/resumes/${resume.id}`, { method: 'DELETE', status: 204 });
  await api(`/companies/${company.id}`, { method: 'DELETE', status: 204 });
  assert.equal((await api('/dashboard')).totalResumes, 0);
  console.log('PASS: deletion and updated dashboard counts');
} finally {
  // Delete only accounts and rows created by this run.
  for (const id of users) {
    for (const table of ['analyses', 'resumes', 'companies']) await db.query(`DELETE FROM ${table} WHERE user_id = $1`, [id]);
    await db.query("DELETE FROM user_sessions WHERE sess->>'userId' = $1", [String(id)]);
    await db.query('DELETE FROM users WHERE id = $1', [id]);
  }
  await db.end();
}
