import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const expectedProjectUrl = 'https://sotgbohwocaxajbdguov.supabase.co';
const validEnvironment: NodeJS.ProcessEnv = {
  PATH: process.env.PATH || '',
  NODE_ENV: 'test',
  AUTH_MODE: 'supabase',
  APP_ORIGIN: 'https://tracehire-agentic-ai.kumarimanjusrimohantycse2024.workers.dev',
  SUPABASE_URL: expectedProjectUrl,
  SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
  SUPABASE_STORAGE_SECRET_KEY: 'test-storage-secret',
  CLOUDFLARE_D1_DATABASE_ID: '01234567-89ab-4cde-8f01-234567890123',
};

function validateDeployment(environment: NodeJS.ProcessEnv) {
  return spawnSync(
    process.execPath,
    ['scripts/validate-deployment-config.mjs'],
    { cwd: process.cwd(), env: environment, encoding: 'utf8' },
  );
}

test('deployment validation accepts the configured production Supabase project', () => {
  const result = validateDeployment(validEnvironment);
  assert.equal(result.status, 0, result.stderr);
});

test('deployment validation rejects a different Supabase project', () => {
  const result = validateDeployment({
    ...validEnvironment,
    SUPABASE_URL: 'https://wrong-project.supabase.co',
  });
  assert.notEqual(result.status, 0);
});
