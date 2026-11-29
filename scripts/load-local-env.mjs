import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

// Resolve from this file so pnpm's per-package cwd works on every platform.
// Existing environment variables take precedence over the local file.
export function loadLocalEnv() {
  try {
    loadEnvFile(fileURLToPath(new URL('../.env.local', import.meta.url)));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
