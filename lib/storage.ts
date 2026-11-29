export type StorageArtifact = 'source.json' | 'original' | 'report.json';
export type StorageObjectKey = string & { readonly __storageObjectKey: unique symbol };

export interface StorageConfig {
  supabaseUrl?: string;
  secretKey?: string;
}

export class StorageError extends Error {
  constructor(message = 'Document storage request failed.', public status?: number) {
    super(message);
    this.name = 'StorageError';
  }
}

const bucketName = 'tracehire-resumes';

function safeSegment(value: string) {
  return value.length > 0
    && value.length <= 256
    && value !== '.'
    && value !== '..'
    && !/[\/\\\u0000-\u001f\u007f]/.test(value);
}

export function storageObjectKey(
  owner: string,
  jobId: string,
  taskId: string,
  artifact: StorageArtifact,
): StorageObjectKey {
  if (![owner, jobId, taskId].every(safeSegment)) {
    throw new StorageError('Invalid document storage identifier.');
  }
  return `${owner}/${jobId}/${taskId}/${artifact}` as StorageObjectKey;
}

function validateKey(key: StorageObjectKey) {
  const segments = String(key).split('/');
  if (
    segments.length !== 4
    || !segments.slice(0, 3).every(safeSegment)
    || !(['source.json', 'original', 'report.json'] as string[]).includes(segments[3])
  ) {
    throw new StorageError('Invalid document storage path.');
  }
  return segments.map(encodeURIComponent).join('/');
}

function endpoint(config: StorageConfig, key: StorageObjectKey, action: 'upload' | 'download' | 'delete') {
  if (!config.supabaseUrl || !config.secretKey) {
    throw new StorageError('Document storage is not configured.');
  }

  let project: URL;
  try {
    project = new URL(config.supabaseUrl);
  } catch {
    throw new StorageError('Document storage is not configured.');
  }
  if (project.protocol !== 'https:' || project.username || project.password || project.search || project.hash || (project.pathname !== '/' && project.pathname !== '')) {
    throw new StorageError('Document storage is not configured.');
  }

  const route = action === 'download' ? 'authenticated/' : '';
  return {
    url: `${project.origin}/storage/v1/object/${route}${bucketName}/${validateKey(key)}`,
    headers: {
      apikey: config.secretKey,
      'Cache-Control': 'no-store',
    },
  };
}

export function createSupabaseStorage(config: StorageConfig, fetcher: typeof fetch = fetch) {
  async function send(url: string, init: RequestInit) {
    try {
      const response = await fetcher(url, { ...init, redirect: 'error' });
      if (!response.ok) throw new StorageError(undefined, response.status);
      return response;
    } catch (error) {
      if (error instanceof StorageError) throw error;
      throw new StorageError();
    }
  }

  return {
    async upload(key: StorageObjectKey, body: string | Uint8Array, contentType: string, upsert = false) {
      const target = endpoint(config, key, 'upload');
      const payload = typeof body === 'string' ? body : Uint8Array.from(body).buffer;
      const response = await send(target.url, {
        method: 'POST',
        headers: { ...target.headers, 'Content-Type': contentType, ...(upsert ? {'x-upsert': 'true'} : {}) },
        body: payload,
      });
      await response.body?.cancel();
    },

    async download(key: StorageObjectKey) {
      const target = endpoint(config, key, 'download');
      const response = await fetcher(target.url, { method: 'GET', headers: target.headers, redirect: 'error' }).catch(() => {
        throw new StorageError();
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new StorageError(undefined, response.status);
      return response;
    },

    async remove(keys: StorageObjectKey[]) {
      if (keys.length === 0) return;
      const checkedKeys = keys.map(key => validateKey(key));
      const first = endpoint(config, keys[0], 'delete');
      const response = await send(`${new URL(first.url).origin}/storage/v1/object/${bucketName}`, {
        method: 'DELETE',
        headers: { ...first.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: checkedKeys }),
      });
      await response.body?.cancel();
    },
  };
}
