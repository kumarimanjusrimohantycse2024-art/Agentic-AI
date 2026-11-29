import test from 'node:test';
import assert from 'node:assert/strict';
import {createSupabaseStorage, storageObjectKey, type StorageObjectKey} from '../lib/storage';

const config = {
  supabaseUrl: 'https://sotgbohwocaxajbdugov.supabase.co',
  secretKey: 'test-server-secret',
};
const key = storageObjectKey('owner-1', 'job-1', 'task-1', 'source.json');

test('uploads through the private Storage API with server-only authorization', async () => {
  let request: {url: string; init?: RequestInit} | undefined;
  const client = createSupabaseStorage(config, (async (input, init) => {
    request = {url: String(input), init};
    return new Response(null, {status: 200});
  }) as typeof fetch);

  await client.upload(key, '{"text":"private"}', 'application/json');

  assert.equal(request?.url, `${config.supabaseUrl}/storage/v1/object/tracehire-resumes/owner-1/job-1/task-1/source.json`);
  assert.equal(request?.init?.method, 'POST');
  const headers = new Headers(request?.init?.headers);
  assert.equal(headers.get('apikey'), config.secretKey);
  assert.equal(headers.get('Authorization'), null);
  assert.equal(headers.get('x-upsert'), null);
  assert.equal(headers.get('Content-Type'), 'application/json');
  assert.equal(request?.init?.redirect, 'error');
});

test('allows processing reports to be replaced after an authorized retry', async () => {
  let headers: Headers | undefined;
  const client = createSupabaseStorage(config, (async (_input, init) => {
    headers = new Headers(init?.headers);
    return new Response(null, {status: 200});
  }) as typeof fetch);

  await client.upload(storageObjectKey('owner-1', 'job-1', 'task-1', 'report.json'), '{}', 'application/json', true);
  assert.equal(headers?.get('x-upsert'), 'true');
});

test('downloads private objects through the authenticated endpoint and treats 404 as absent', async () => {
  let requestedUrl = '';
  const client = createSupabaseStorage(config, (async input => {
    requestedUrl = String(input);
    return new Response('private');
  }) as typeof fetch);

  const response = await client.download(storageObjectKey('owner-1', 'job-1', 'task-1', 'original'));
  assert.equal(requestedUrl, `${config.supabaseUrl}/storage/v1/object/authenticated/tracehire-resumes/owner-1/job-1/task-1/original`);
  assert.equal(await response?.text(), 'private');

  const missing = createSupabaseStorage(config, (async () => new Response(null, {status: 404})) as typeof fetch);
  assert.equal(await missing.download(key), null);
});

test('deletes only internally validated object keys', async () => {
  let request: {url: string; init?: RequestInit} | undefined;
  const client = createSupabaseStorage(config, (async (input, init) => {
    request = {url: String(input), init};
    return new Response(null, {status: 200});
  }) as typeof fetch);

  await client.remove([key, storageObjectKey('owner-1', 'job-1', 'task-1', 'original')]);
  assert.equal(request?.url, `${config.supabaseUrl}/storage/v1/object/tracehire-resumes`);
  assert.equal(request?.init?.method, 'DELETE');
  assert.deepEqual(JSON.parse(String(request?.init?.body)), {
    prefixes: [
      'owner-1/job-1/task-1/source.json',
      'owner-1/job-1/task-1/original',
    ],
  });
});

test('rejects unsafe storage paths and non-HTTPS project URLs', async () => {
  const client = createSupabaseStorage(config, (async () => {
    throw new Error('fetch must not run');
  }) as typeof fetch);
  const forged = '../other-user/report.json' as StorageObjectKey;
  await assert.rejects(client.download(forged), /Invalid document storage path/);
  await assert.rejects(
    createSupabaseStorage({...config, supabaseUrl: 'http://example.test'}, fetch).download(key),
    /Document storage is not configured/,
  );
});

test('does not expose provider response bodies in storage errors', async () => {
  const client = createSupabaseStorage(config, (async () =>
    new Response('sensitive provider diagnostics', {status: 500})) as typeof fetch);
  await assert.rejects(client.upload(key, 'x', 'text/plain'), error => {
    assert.equal((error as Error).message, 'Document storage request failed.');
    assert.equal((error as Error).message.includes('sensitive'), false);
    assert.equal((error as {status?: number}).status, 500);
    return true;
  });
});
