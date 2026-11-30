import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { verifyClaims, verifyCookieAccessToken } from '../lib/jwt';
import { ownedCandidateQuery } from '../lib/ownership';
import { RefreshCoordinator } from '../lib/auth-refresh';
import {
  authCallbackDestination,
  createSignupState,
  isAuthCallbackType,
  signupCallbackUrl,
  validateSignupCallback,
  validateSignupCallbackPreflight,
  withValidatedSignupCallback,
} from '../lib/signup-state';
import { performLogout } from '../lib/logout';
import {
  classifySignupTransportError,
  formatSignupDiagnostic,
  normalizeSupabaseSignupErrorCode,
} from '../lib/auth-diagnostics';

const issuer = 'https://tracehire-test.supabase.co/auth/v1';
const subject = '6ba7b810-9dad-41d1-80b4-00c04fd430c8';
const now = Math.floor(Date.now() / 1000);
const { privateKey, publicKey } = await generateKeyPair('ES256');
const wrongPair = await generateKeyPair('ES256');
const keySet = async () => publicKey;

test('signup confirmation redirects use configured production origin and callback path', () => {
  const state = 'A'.repeat(43);
  assert.equal(
    signupCallbackUrl('https://tracehire-agentic-ai.kumarimanjusrimohantycse2024.workers.dev', state),
    `https://tracehire-agentic-ai.kumarimanjusrimohantycse2024.workers.dev/api/auth/callback?state=${state}`,
  );
  assert.equal(
    signupCallbackUrl('http://localhost:5173', state),
    `http://localhost:5173/api/auth/callback?state=${state}`,
  );
});

test('password recovery redirects to reset form without changing the configured origin', () => {
  const productionOrigin = 'https://tracehire-agentic-ai.kumarimanjusrimohantycse2024.workers.dev';
  assert.equal(authCallbackDestination(productionOrigin, 'recovery'), `${productionOrigin}/auth/reset-password`);
  assert.equal(authCallbackDestination('http://localhost:5173', 'recovery'), 'http://localhost:5173/auth/reset-password');
  assert.equal(authCallbackDestination(productionOrigin, 'signup'), `${productionOrigin}/`);
  assert.equal(isAuthCallbackType('recovery'), true);
  assert.equal(isAuthCallbackType('magiclink'), false);
});

test('signup diagnostics contain correlation and stage metadata but no request data', () => {
  const diagnostic = formatSignupDiagnostic({
    requestId: '44d9b581-2558-4012-a344-e5fa40e1bd34',
    stage: 'supabase_response',
    durationMs: 12012.4,
    upstreamStatus: 503,
    errorCode: 'supabase_http_error',
  });
  assert.deepEqual(JSON.parse(diagnostic), {
    event: 'tracehire.auth.signup',
    requestId: '44d9b581-2558-4012-a344-e5fa40e1bd34',
    stage: 'supabase_response',
    durationMs: 12012,
    upstreamStatus: 503,
    errorCode: 'supabase_http_error',
  });
  assert.doesNotMatch(diagnostic, /email|password|token|key|authorization/i);
});

test('signup diagnostics distinguish upstream timeouts from network failures', () => {
  assert.equal(classifySignupTransportError(new DOMException('timed out', 'TimeoutError')), 'upstream_timeout');
  assert.equal(classifySignupTransportError(new TypeError('fetch failed')), 'upstream_network_failure');
});

test('signup diagnostics map only known Supabase error codes', () => {
  assert.equal(
    normalizeSupabaseSignupErrorCode({ code: 'email_address_not_authorized', message: 'do not log this' }),
    'supabase_email_address_not_authorized',
  );
  assert.equal(normalizeSupabaseSignupErrorCode({ error_code: 'unexpected_failure' }), 'supabase_unexpected_failure');
  assert.equal(normalizeSupabaseSignupErrorCode({ code: 'user@example.com' }), 'supabase_http_error');
});

async function token(options: {
  signingKey?: typeof privateKey;
  iss?: string;
  iat?: number;
  exp?: number;
  role?: string;
} = {}) {
  return new SignJWT({ role: options.role || 'authenticated', user_metadata: { name: 'Recruiter' } })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
    .setSubject(subject)
    .setIssuer(options.iss || issuer)
    .setAudience('authenticated')
    .setIssuedAt(options.iat || now)
    .setExpirationTime(options.exp || now + 60)
    .sign(options.signingKey || privateKey);
}

test('accepts a correctly signed Supabase access token with required claims', async () => {
  const claims = await verifyClaims(await token(), keySet, issuer);
  assert.equal(claims.sub, subject);
  assert.equal(claims.role, 'authenticated');
});

test('rejects invalid signatures, expired tokens, wrong issuers, and missing required roles', async () => {
  await assert.rejects(verifyClaims(await token({ signingKey: wrongPair.privateKey }), keySet, issuer));
  await assert.rejects(verifyClaims(await token({ exp: now - 1 }), keySet, issuer), { name: 'JWTExpired' });
  await assert.rejects(verifyClaims(await token({ iss: 'https://attacker.example/auth/v1' }), keySet, issuer));
  await assert.rejects(verifyClaims(await token({ role: 'anon' }), keySet, issuer));
  await assert.rejects(verifyClaims(await token({ iat: now + 120 }), keySet, issuer));
});

test('forged identity headers do not authenticate without the signed access cookie', async () => {
  const headers = new Headers({
    'x-user-id': subject,
    'x-chatgpt-user-id': subject,
    'x-authenticated-user': subject,
  });
  assert.equal(
    await verifyCookieAccessToken(headers, 'tracehire_access', 'https://tracehire-test.supabase.co'),
    null,
  );
});

test('candidate lookup binds both candidate ID and authenticated owner', async () => {
  const row = { id: 'candidate-1', owner: 'owner-a' };
  let sql = '';
  let bindings: unknown[] = [];
  const database = {
    prepare(statement: string) {
      sql = statement;
      return {
        bind(...values: unknown[]) {
          bindings = values;
          return {
            async first() {
              const [id, owner] = bindings;
              return row.id === id && row.owner === owner ? row : null;
            },
          };
        },
      };
    },
  } as unknown as D1Database;

  const crossUser = await ownedCandidateQuery(database, row.id, 'owner-b').first();
  assert.match(sql, /WHERE id=\? AND owner=\?/);
  assert.deepEqual(bindings, [row.id, 'owner-b']);
  assert.equal(crossUser, null);
  assert.equal(await ownedCandidateQuery(database, row.id, row.owner).first(), row);
});

test('crafted confirmation links are rejected in the wrong browser', async () => {
  const signup = await createSignupState('Recruiter@Example.com');
  const headers = new Headers({
    cookie: `tracehire_signup=${encodeURIComponent(signup.cookie)}`,
  });
  assert.equal(
    await validateSignupCallback(headers, signup.state, 'recruiter@example.com', 'http://localhost:5173'),
    true,
  );
  assert.equal(
    await validateSignupCallback(headers, signup.state, 'attacker@example.com', 'http://localhost:5173'),
    false,
  );
  assert.equal(
    await validateSignupCallback(headers, 'A'.repeat(43), 'recruiter@example.com', 'http://localhost:5173'),
    false,
  );
  assert.equal(
    await validateSignupCallback(new Headers(), signup.state, 'recruiter@example.com', 'http://localhost:5173'),
    false,
  );
});

test('confirmation callback replay is rejected after browser state is consumed', async () => {
  const signup = await createSignupState('recruiter@example.com');
  let cookie: string | null = `tracehire_signup=${encodeURIComponent(signup.cookie)}`;
  const headers = () => new Headers(cookie ? { cookie } : {});
  assert.equal(
    await validateSignupCallback(headers(), signup.state, 'recruiter@example.com', 'http://localhost:5173'),
    true,
  );
  cookie = null;
  assert.equal(
    await validateSignupCallback(headers(), signup.state, 'recruiter@example.com', 'http://localhost:5173'),
    false,
  );
});

test('invalid signup state is rejected before any provider exchange', async () => {
  const signup = await createSignupState('recruiter@example.com');
  const wrongState = 'A'.repeat(43);
  let exchangeCount = 0;
  const result = await withValidatedSignupCallback(
    new Headers({
      cookie: `tracehire_signup=${encodeURIComponent(signup.cookie)}`,
    }),
    wrongState,
    'http://localhost:5173',
    async () => {
      exchangeCount++;
      return 'unexpected';
    },
  );
  assert.equal(result.valid, false);
  assert.equal(exchangeCount, 0);
});

test('expired signup state is rejected before provider exchange', async () => {
  const signup = await createSignupState('recruiter@example.com');
  const parts = signup.cookie.split('.');
  parts[2] = String(Math.floor(Date.now() / 1000) - 1);
  const expiredCookie = parts.join('.');
  let exchangeCount = 0;
  const result = await withValidatedSignupCallback(
    new Headers({
      cookie: `tracehire_signup=${encodeURIComponent(expiredCookie)}`,
    }),
    signup.state,
    'http://localhost:5173',
    async () => {
      exchangeCount++;
      return 'unexpected';
    },
  );
  assert.equal(result.valid, false);
  assert.equal(exchangeCount, 0);
});

test('mismatched callback email is rejected during browser preflight', async () => {
  const signup = await createSignupState('recruiter@example.com');
  const result = await validateSignupCallbackPreflight(
    new Headers({
      cookie: `tracehire_signup=${encodeURIComponent(signup.cookie)}`,
    }),
    signup.state,
    'http://localhost:5173',
    'attacker@example.com',
  );
  assert.deepEqual(result, { valid: false });
});

test('password recovery requires matching browser state and email before provider exchange', async () => {
  const reset = await createSignupState('recruiter@example.com');
  const headers = new Headers({
    cookie: `tracehire_signup=${encodeURIComponent(reset.cookie)}`,
  });
  let exchangeCount = 0;
  const mismatched = await withValidatedSignupCallback(
    headers,
    reset.state,
    'http://localhost:5173',
    async () => {
      exchangeCount++;
      return 'unexpected';
    },
    'attacker@example.com',
  );
  assert.equal(mismatched.valid, false);
  assert.equal(exchangeCount, 0);

  const valid = await withValidatedSignupCallback(
    headers,
    reset.state,
    'http://localhost:5173',
    async () => {
      exchangeCount++;
      return 'recovery-session';
    },
    'recruiter@example.com',
  );
  assert.equal(valid.valid, true);
  assert.equal(exchangeCount, 1);
});

test('logout handles expired access cookies and records only confirmed server revocation', async () => {
  const expired = await performLogout({
    accessToken: 'expired-access',
    refreshToken: 'valid-refresh',
    verifyAccess: async () => { throw new Error('expired'); },
    refreshAccess: async () => ({ access_token: 'fresh-access' }),
    revokeAccess: async () => true,
  });
  assert.deepEqual(expired, { serverRevoked: true });

  const providerFailure = await performLogout({
    accessToken: 'expired-access',
    refreshToken: 'valid-refresh',
    verifyAccess: async () => { throw new Error('expired'); },
    refreshAccess: async () => { throw new Error('refresh rejected'); },
    revokeAccess: async () => true,
  });
  assert.deepEqual(providerFailure, { serverRevoked: false });

  const logoutFailure = await performLogout({
    accessToken: 'valid-access',
    refreshToken: 'valid-refresh',
    verifyAccess: async () => undefined,
    refreshAccess: async () => ({ access_token: 'unused' }),
    revokeAccess: async () => false,
  });
  assert.deepEqual(logoutFailure, { serverRevoked: false });
});

test('refresh rotation coalesces concurrent requests and rejects replay', async () => {
  const coordinator = new RefreshCoordinator(60_000);
  let resolveRefresh!: (value: string) => void;
  const operation = new Promise<string>((resolve) => { resolveRefresh = resolve; });
  const first = coordinator.refresh('refresh-token', () => operation);
  const second = coordinator.refresh('refresh-token', () => Promise.resolve('wrong-duplicate'));
  resolveRefresh('rotated-session');
  assert.equal(await first, 'rotated-session');
  assert.equal(await second, 'rotated-session');
  let reuseError: unknown;
  try {
    await coordinator.refresh('refresh-token', () => Promise.resolve('replayed-session'));
  } catch (error) {
    reuseError = error;
  }
  assert.equal((reuseError as Error)?.name, 'RefreshTokenReuse');
});

test('failed refresh providers do not mark a token consumed', async () => {
  const coordinator = new RefreshCoordinator(60_000);
  await assert.rejects(
    coordinator.refresh('refresh-token', () => Promise.reject(new Error('provider rejected'))),
  );
  assert.equal(
    await coordinator.refresh('refresh-token', () => Promise.resolve('rotated-session')),
    'rotated-session',
  );
});
