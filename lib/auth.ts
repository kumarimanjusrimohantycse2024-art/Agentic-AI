import { env } from 'cloudflare:workers';
import { headers } from 'next/headers';
import { classifySignupTransportError } from './auth-diagnostics';
import { getChatGPTUser, type ChatGPTUser } from '@/app/chatgpt-auth';
import { readCookie } from './cookies';
import { createSignupState as createSignupStateValue, validateSignupCallback as validateSignupCallbackValue } from './signup-state';
import { performLogout as performLogoutValue } from './logout';
export { performLogoutValue as performLogout };
export { createSignupStateValue as createSignupState };
import {
  verifiedDisplayName,
  verifyCookieAccessToken,
  verifySupabaseAccessToken,
  type VerifiedClaims,
} from './jwt';

export { readCookie } from './cookies';

export type AuthMode = 'chatgpt-hosted' | 'supabase';
export type AuthUser = ChatGPTUser;
export type AuthSession = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
};

export type AuthDiagnosticCode =
  | 'upstream_timeout'
  | 'upstream_network_failure'
  | 'supabase_http_error'
  | 'supabase_email_address_not_authorized'
  | 'supabase_email_rate_limited'
  | 'supabase_unexpected_failure'
  | 'invalid_provider_response'
  | 'invalid_provider_session';

export class AuthError extends Error {
  constructor(
    public status: number,
    message: string,
    public readonly diagnosticCode?: AuthDiagnosticCode,
  ) {
    super(message);
  }
}

export function getAuthMode(): AuthMode {
  if (env.AUTH_MODE === 'chatgpt-hosted' || env.AUTH_MODE === 'supabase') {
    return env.AUTH_MODE;
  }
  throw new AuthError(503, 'Authentication is not configured.');
}

function configuredAppOrigin(): string {
  const appOrigin = env.APP_ORIGIN?.trim();
  if (!appOrigin) throw new AuthError(503, 'The application origin is not configured.');
  let origin: URL;
  try {
    origin = new URL(appOrigin);
  } catch {
    throw new AuthError(503, 'The application origin is not configured correctly.');
  }
  if (
    origin.origin !== appOrigin.replace(/\/$/, '') ||
    (origin.protocol !== 'https:' &&
      origin.hostname !== 'localhost' &&
      origin.hostname !== '127.0.0.1')
  ) {
    throw new AuthError(503, 'The application origin is not configured correctly.');
  }
  return origin.origin;
}

function supabaseConfig() {
  const projectUrl = env.SUPABASE_URL?.trim();
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!projectUrl || !publishableKey) {
    throw new AuthError(503, 'Supabase authentication is not configured.');
  }
  return { projectUrl, publishableKey, appOrigin: configuredAppOrigin() };
}

export function isSupabaseMode(): boolean {
  return env.AUTH_MODE === 'supabase';
}

export function assertSameOrigin(request: Request): void {
  const appOrigin = configuredAppOrigin();
  if (request.headers.get('origin') !== appOrigin) {
    throw new AuthError(403, 'Request origin is not allowed.');
  }
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new AuthError(403, 'Cross-site requests are not allowed.');
  }
}

export function assertSameOriginRead(request: Request): void {
  const appOrigin = configuredAppOrigin();
  const origin = request.headers.get('origin');
  if ((origin && origin !== appOrigin) || request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new AuthError(403, 'Cross-site requests are not allowed.');
  }
}

export function assertCsrf(request: Request): void {
  const cookie = readCookie(request.headers, authCookieName('csrf'));
  const header = request.headers.get('x-csrf-token');
  if (!cookie || !header || cookie !== header || cookie.length < 32) {
    throw new AuthError(403, 'The request could not be verified. Reload and retry.');
  }
}

export function authCookieName(name: 'access' | 'refresh' | 'csrf' | 'signup'): string {
  const appOrigin = configuredAppOrigin();
  return new URL(appOrigin).protocol === 'https:'
    ? `__Host-tracehire_${name}`
    : `tracehire_${name}`;
}

export async function getRequestUser(request: Request): Promise<AuthUser> {
  const mode = getAuthMode();
  if (mode === 'chatgpt-hosted') {
    const user = await getChatGPTUser(request.headers);
    if (!user) throw new AuthError(401, 'Please sign in to access your workspace.');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const origin = request.headers.get('origin');
      if (origin && origin !== new URL(request.url).origin) {
        throw new AuthError(403, 'Request origin is not allowed.');
      }
    }
    return user;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    assertSameOrigin(request);
    assertCsrf(request);
  }
  const { projectUrl } = supabaseConfig();
  let claims: VerifiedClaims;
  try {
    const verified = await verifyCookieAccessToken(
      request.headers,
      authCookieName('access'),
      projectUrl,
    );
    if (!verified) throw new AuthError(401, 'Please sign in to access your workspace.');
    claims = verified;
  } catch (error) {
    if (error instanceof Error && error.name === 'JWTExpired') {
      throw new AuthError(401, 'Your session has expired. Please sign in again.');
    }
    if (error instanceof AuthError) throw error;
    throw new AuthError(401, 'Your session could not be verified. Please sign in again.');
  }
  return {
    userId: claims.sub,
    displayName: verifiedDisplayName(claims) || claims.email || 'Tracehire user',
    email: typeof claims.email === 'string' ? claims.email : '',
    fullName: null,
  };
}

export async function getPageUser(): Promise<AuthUser | null> {
  const mode = getAuthMode();
  if (mode === 'chatgpt-hosted') return getChatGPTUser();
  const requestHeaders = await headers();
  const { projectUrl } = supabaseConfig();
  try {
    const claims = await verifyCookieAccessToken(
      requestHeaders,
      authCookieName('access'),
      projectUrl,
    );
    if (!claims) return null;
    return {
      userId: claims.sub,
      displayName: verifiedDisplayName(claims) || claims.email || 'Tracehire user',
      email: typeof claims.email === 'string' ? claims.email : '',
      fullName: null,
    };
  } catch {
    return null;
  }
}

export function authConfiguration() {
  return supabaseConfig();
}

export async function callSupabaseAuth(
  path: string,
  body?: Record<string, unknown>,
  accessToken?: string,
  method: 'POST' | 'PUT' = 'POST',
): Promise<Response> {
  const { projectUrl, publishableKey } = supabaseConfig();
  const endpoint = new URL(`/auth/v1/${path.replace(/^\/+/, '')}`, projectUrl);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method,
      headers: {
        apikey: publishableKey,
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(12_000),
    });
  } catch (error) {
    throw new AuthError(
      503,
      'The authentication service is temporarily unavailable.',
      classifySignupTransportError(error),
    );
  }
  return response;
}

export async function verifySessionToken(token: string): Promise<VerifiedClaims> {
  const { projectUrl } = supabaseConfig();
  try {
    return await verifySupabaseAccessToken(token, projectUrl);
  } catch {
    throw new AuthError(
      401,
      'The authentication service returned an invalid session.',
      'invalid_provider_session',
    );
  }
}

export function createCsrfToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function cookieAttributes(maxAge: number, httpOnly: boolean): string {
  const appOrigin = configuredAppOrigin();
  const secure = new URL(appOrigin).protocol === 'https:' ? '; Secure' : '';
  return `Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}${httpOnly ? '; HttpOnly' : ''}`;
}

export function setSessionCookies(session: AuthSession, csrfToken = createCsrfToken()): string[] {
  const accessAge = Math.max(0, Math.min(session.expires_at - Math.floor(Date.now() / 1000), 3600));
  return [
    `${authCookieName('access')}=${encodeURIComponent(session.access_token)}; ${cookieAttributes(accessAge, true)}`,
    `${authCookieName('refresh')}=${encodeURIComponent(session.refresh_token)}; ${cookieAttributes(30 * 24 * 60 * 60, true)}`,
    `${authCookieName('csrf')}=${encodeURIComponent(csrfToken)}; ${cookieAttributes(30 * 24 * 60 * 60, false)}`,
  ];
}

export function clearSessionCookies(): string[] {
  return [
    `${authCookieName('access')}=; ${cookieAttributes(0, true)}`,
    `${authCookieName('refresh')}=; ${cookieAttributes(0, true)}`,
    `${authCookieName('csrf')}=; ${cookieAttributes(0, false)}`,
  ];
}

export function setSignupStateCookie(value: string): string {
  return `${authCookieName('signup')}=${encodeURIComponent(value)}; ${cookieAttributes(10 * 60, true)}`;
}

export function clearSignupStateCookie(): string {
  return `${authCookieName('signup')}=; ${cookieAttributes(0, true)}`;
}

export async function validateSignupCallback(
  requestHeaders: Pick<Headers, 'get'>,
  returnedState: string,
  confirmedEmail: string,
): Promise<boolean> {
  return validateSignupCallbackValue(
    requestHeaders,
    returnedState,
    confirmedEmail,
    configuredAppOrigin(),
  );
}

export function sessionFromAuthResponse(
  value: unknown,
): AuthSession | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  if (typeof data.access_token !== 'string' || typeof data.refresh_token !== 'string') {
    return null;
  }
  const expiresAt = typeof data.expires_at === 'number'
    ? data.expires_at
    : typeof data.expires_in === 'number'
      ? Math.floor(Date.now() / 1000) + data.expires_in
      : 0;
  if (!expiresAt || expiresAt <= Math.floor(Date.now() / 1000)) return null;
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: expiresAt,
  };
}

export async function responseJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new AuthError(
      503,
      'The authentication service returned an invalid response.',
      'invalid_provider_response',
    );
  }
}
