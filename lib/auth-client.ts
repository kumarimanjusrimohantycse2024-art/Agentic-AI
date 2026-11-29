function csrfToken(): string | null {
  const name = location.protocol === 'https:' ? '__Host-tracehire_csrf' : 'tracehire_csrf';
  const cookie = document.cookie.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!cookie) return null;
  try {
    return decodeURIComponent(cookie.slice(`${name}=`.length));
  } catch {
    return null;
  }
}

function requestWithCsrf(init: RequestInit): RequestInit {
  const headers = new Headers(init.headers);
  const method = (init.method || 'GET').toUpperCase();
  const token = method === 'GET' || method === 'HEAD' ? null : csrfToken();
  if (token) headers.set('x-csrf-token', token);
  return { ...init, headers, credentials: 'same-origin', cache: 'no-store' };
}

export async function fetchWithSession(path: string, init: RequestInit = {}): Promise<Response> {
  const first = await fetch(path, requestWithCsrf(init));
  if (
    first.status !== 401 ||
    path.startsWith('/api/auth/') ||
    path === '/api/auth/session'
  ) {
    return first;
  }
  const session = await fetch('/api/auth/session', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!session.ok) return first;
  return fetch(path, requestWithCsrf(init));
}

export async function fetchJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetchWithSession(path, init);
  let value: unknown;
  try {
    value = await response.json();
  } catch {
    throw new Error('The server returned an invalid response.');
  }
  if (!response.ok) {
    const message = value && typeof value === 'object' && 'error' in value
      ? String((value as { error: unknown }).error)
      : 'Request failed.';
    throw new Error(message);
  }
  return value as T;
}

export async function postJson<T>(path: string, value: unknown): Promise<T> {
  return fetchJson<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
}
