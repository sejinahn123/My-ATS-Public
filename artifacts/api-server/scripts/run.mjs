import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadLocalEnv } from '../../../scripts/load-local-env.mjs';

loadLocalEnv();
const mode = process.argv[2];
if (!['dev', 'start'].includes(mode)) throw new Error('Expected dev or start');
if (mode === 'dev') process.env.NODE_ENV = 'development';
process.env.PORT ??= process.env.API_PORT ?? '8080';

async function run(relativePath, args = []) {
  const entry = fileURLToPath(new URL(relativePath, import.meta.url));
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [entry, ...args], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      stdio: 'inherit',
    });
    const stop = () => child.kill('SIGTERM');
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      process.removeListener('SIGINT', stop);
      process.removeListener('SIGTERM', stop);
      if (code === 0) resolve();
      else reject(new Error(`${relativePath} exited (${signal ?? code})`));
    });
  });
}

if (mode === 'dev') await run('../build.mjs');
await run('../../../lib/db/scripts/migrate-guided-prompt-monitor.mjs');
await run('../../../lib/db/scripts/migrate-guided-prompt-monitor.mjs', ['../migrations/0002_project_evidence.sql']);
await run('../../../lib/db/scripts/migrate-guided-prompt-monitor.mjs', ['../migrations/0003_evidence_feedback.sql']);
await run('../../../lib/db/scripts/migrate-guided-prompt-monitor.mjs', ['../migrations/0004_project_interviews.sql']);
await run('../../../lib/db/scripts/migrate-guided-prompt-monitor.mjs', ['../migrations/0005_salary_profiles.sql']);
await run('../../../lib/db/scripts/migrate-guided-prompt-monitor.mjs', ['../migrations/0006_career_dashboard.sql']);
await import('../dist/index.mjs');
