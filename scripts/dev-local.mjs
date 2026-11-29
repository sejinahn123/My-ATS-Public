import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { loadLocalEnv } from './load-local-env.mjs';

loadLocalEnv();
const apiPort = process.env.API_PORT || '8080';
const webPort = process.env.WEB_PORT || '5173';
if (apiPort === webPort) throw new Error('API_PORT and WEB_PORT must differ');
for (const key of ['DATABASE_URL', 'SESSION_SECRET']) {
  if (!process.env[key]) throw new Error(`Set ${key} in .env.local`);
}

const root = fileURLToPath(new URL('..', import.meta.url));
for (const port of [apiPort, webPort]) {
  if (!Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error(`Invalid local port: ${port}`);
  }
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', () => reject(new Error(`Port ${port} is already in use. Stop the existing server before pnpm dev.`)));
    probe.listen(Number(port), () => probe.close(resolve));
  });
}
const children = new Set();
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (process.platform === 'win32' && child.pid) {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else child.kill('SIGTERM');
  }
}
process.once('SIGINT', () => stop());
process.once('SIGTERM', () => stop());

function launch(relativePath, args, env) {
  const child = spawn(process.execPath, [fileURLToPath(new URL(relativePath, import.meta.url)), ...args], {
    cwd: root, stdio: 'inherit', env: { ...process.env, ...env }, windowsHide: true,
  });
  children.add(child);
  child.once('error', (error) => { console.error(error.message); stop(1); });
  child.once('exit', (code) => { children.delete(child); stop(code ?? 1); });
  return child;
}

launch('../artifacts/api-server/scripts/run.mjs', ['dev'], { PORT: apiPort });
let ready = false;
for (let attempt = 0; attempt < 120 && !stopping; attempt++) {
  try {
    const response = await fetch(`http://localhost:${apiPort}/api/healthz`, { signal: AbortSignal.timeout(1000) });
    if (response.ok) { ready = true; break; }
  } catch { /* The API is still building or connecting to PostgreSQL. */ }
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!stopping) {
  if (!ready) { console.error('API did not become ready. Check PostgreSQL and .env.local.'); stop(1); }
  else {
    launch('../artifacts/job-doc-check/node_modules/vite/bin/vite.js', ['--config', 'artifacts/job-doc-check/vite.config.ts'], {
      PORT: webPort, BASE_PATH: process.env.BASE_PATH || '/',
      API_PROXY_TARGET: process.env.API_PROXY_TARGET || `http://localhost:${apiPort}`,
    });
    console.log(`My ATS: http://localhost:${webPort} (API: http://localhost:${apiPort})`);
  }
}
