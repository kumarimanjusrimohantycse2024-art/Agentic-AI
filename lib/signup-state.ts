import { readCookie } from './cookies';

export type AuthCallbackType = 'signup' | 'email' | 'recovery';

export function isAuthCallbackType(value: string): value is AuthCallbackType {
  return value === 'signup' || value === 'email' || value === 'recovery';
}

export function signupCookieName(appOrigin: string): string {
  return new URL(appOrigin).protocol === 'https:'
    ? '__Host-tracehire_signup'
    : 'tracehire_signup';
}

export function signupCallbackUrl(appOrigin: string, state: string): string {
  const callback = new URL('/api/auth/callback', appOrigin);
  callback.searchParams.set('state', state);
  return callback.toString();
}

export function authCallbackDestination(
  appOrigin: string,
  type: AuthCallbackType,
): string {
  return new URL(type === 'recovery' ? '/auth/reset-password' : '/', appOrigin).toString();
}

export function createSignupStateToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export async function hashSignupValue(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value.trim().toLowerCase()),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export async function createSignupState(email: string): Promise<{ state: string; cookie: string }> {
  const state = createSignupStateToken();
  const expiresAt = Math.floor(Date.now() / 1000) + 10 * 60;
  return { state, cookie: `${state}.${await hashSignupValue(email)}.${expiresAt}` };
}

export async function validateSignupCallbackPreflight(
  headers: Pick<Headers, 'get'>,
  returnedState: string,
  appOrigin: string,
  callbackEmail: string | null = null,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<{ valid: true; emailHash: string } | { valid: false }> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(returnedState)) return { valid: false };
  const value = readCookie(headers, signupCookieName(appOrigin));
  if (!value) return { valid: false };
  const separator = value.indexOf('.');
  if (separator !== 43) return { valid: false };
  const secondSeparator = value.indexOf('.', separator + 1);
  if (secondSeparator !== 108) return { valid: false };
  const state = value.slice(0, separator);
  const emailHash = value.slice(separator + 1, secondSeparator);
  const expiresAt = Number(value.slice(secondSeparator + 1));
  if (
    state !== returnedState ||
    !/^[0-9a-f]{64}$/.test(emailHash) ||
    !Number.isInteger(expiresAt) ||
    expiresAt <= nowSeconds
  ) return { valid: false };
  if (callbackEmail !== null) {
    if (emailHash !== await hashSignupValue(callbackEmail)) return { valid: false };
  }
  return { valid: true, emailHash };
}

export async function withValidatedSignupCallback<T>(
  headers: Pick<Headers, 'get'>,
  returnedState: string,
  appOrigin: string,
  exchange: () => Promise<T>,
  callbackEmail: string | null = null,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<{ valid: true; value: T; emailHash: string } | { valid: false }> {
  const preflight = await validateSignupCallbackPreflight(
    headers,
    returnedState,
    appOrigin,
    callbackEmail,
    nowSeconds,
  );
  if (!preflight.valid) return preflight;
  return {
    valid: true,
    value: await exchange(),
    emailHash: preflight.emailHash,
  };
}

export async function validateSignupCallback(
  headers: Pick<Headers, 'get'>,
  returnedState: string,
  confirmedEmail: string,
  appOrigin: string,
): Promise<boolean> {
  const preflight = await validateSignupCallbackPreflight(
    headers,
    returnedState,
    appOrigin,
  );
  if (!preflight.valid) return false;
  return preflight.emailHash === await hashSignupValue(confirmedEmail);
}
