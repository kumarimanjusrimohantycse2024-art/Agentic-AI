import { env } from 'cloudflare:workers';
import {
  logSignupDiagnostic,
  normalizeSupabaseSignupErrorCode,
  type SignupDiagnosticCode,
  type SignupDiagnosticStage,
} from './auth-diagnostics';
import {
  AuthError,
  assertSameOrigin,
  assertSameOriginRead,
  authConfiguration,
  clearSignupStateCookie,
  authCookieName,
  callSupabaseAuth,
  clearSessionCookies,
  createCsrfToken,
  getAuthMode,
  getRequestUser,
  readCookie,
  responseJson,
  sessionFromAuthResponse,
  setSessionCookies,
  setSignupStateCookie,
  validateSignupCallback,
  performLogout,
  createSignupState,
  verifySessionToken,
  type AuthDiagnosticCode,
  type AuthSession,
} from './auth';
import { verifiedDisplayName, verifySupabaseAccessToken } from './jwt';
import { RefreshCoordinator } from './auth-refresh';
import {
  authCallbackDestination,
  isAuthCallbackType,
  signupCallbackUrl,
  validateSignupCallbackPreflight,
} from './signup-state';

const refreshCoordinator = new RefreshCoordinator();

function authJson(data: unknown, status = 200, cookies: string[] = []): Response {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return Response.json(data, { status, headers });
}

function authRedirect(location: string, cookies: string[]): Response {
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}

function providerError(status: number, diagnosticCode: AuthDiagnosticCode = 'supabase_http_error'): AuthError {
  if (status === 429) return new AuthError(429, 'Too many authentication attempts. Please wait and try again.', diagnosticCode);
  if (status >= 500) return new AuthError(503, 'The authentication service is temporarily unavailable.', diagnosticCode);
  return new AuthError(401, 'Email or password could not be verified.', diagnosticCode);
}

async function providerSignupError(response: Response): Promise<AuthError> {
  let diagnosticCode: AuthDiagnosticCode = 'supabase_http_error';
  try {
    diagnosticCode = normalizeSupabaseSignupErrorCode(await response.clone().json());
  } catch {
    // Keep diagnostics generic when the provider response is not JSON.
  }
  await response.body?.cancel();
  return providerError(response.status, diagnosticCode);
}

function safeUser(claims: Awaited<ReturnType<typeof verifySessionToken>>) {
  return {
    id: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : '',
    name: verifiedDisplayName(claims) || claims.email || 'Tracehire user',
  };
}

async function verifiedSession(response: Response): Promise<AuthSession> {
  if (!response.ok) throw providerError(response.status);
  const session = sessionFromAuthResponse(await responseJson(response));
  if (!session) throw new AuthError(502, 'The authentication service did not return a usable session.');
  await verifySessionToken(session.access_token);
  return session;
}

export async function signUp(
  request: Request,
  credentials: { email: string; password: string; name?: string },
  requestId = crypto.randomUUID(),
): Promise<Response> {
  const startedAt = Date.now();
  let stage: SignupDiagnosticStage = 'origin_validation';
  let upstreamStatus: number | undefined;
  try {
    assertSameOrigin(request);
    stage = 'configuration';
    const { appOrigin } = authConfiguration();
    stage = 'signup_state';
    const signupState = await createSignupState(credentials.email);
    const callback = signupCallbackUrl(appOrigin, signupState.state);
    stage = 'supabase_request';
    const response = await callSupabaseAuth(
      `signup?redirect_to=${encodeURIComponent(callback)}`,
      {
        email: credentials.email,
        password: credentials.password,
        ...(credentials.name ? { data: { name: credentials.name } } : {}),
      },
    );
    upstreamStatus = response.status;
    stage = 'supabase_response';
    if (!response.ok) throw await providerSignupError(response);
    stage = 'response_parse';
    const result = await responseJson(response) as Record<string, unknown>;
    const session = sessionFromAuthResponse(result);
    if (!session) {
      stage = 'confirmation_pending';
      logSignupDiagnostic({
        requestId,
        stage,
        durationMs: Date.now() - startedAt,
        upstreamStatus,
      });
      return authJson({
        authenticated: false,
        confirmationRequired: true,
        message: 'If confirmation is required, instructions may be sent to this address. Delivery depends on the configured email service.',
      }, 202, [setSignupStateCookie(signupState.cookie)]);
    }
    stage = 'session_validation';
    const claims = await verifySessionToken(session.access_token);
    stage = 'complete';
    logSignupDiagnostic({
      requestId,
      stage,
      durationMs: Date.now() - startedAt,
      upstreamStatus,
    });
    return authJson({ authenticated: true, user: safeUser(claims) }, 201, setSessionCookies(session));
  } catch (error) {
    const errorCode: SignupDiagnosticCode = error instanceof AuthError && error.diagnosticCode
      ? error.diagnosticCode
      : stage === 'origin_validation'
        ? 'origin_rejected'
        : stage === 'configuration'
          ? 'configuration_error'
          : stage === 'supabase_response'
            ? 'supabase_http_error'
            : stage === 'response_parse'
              ? 'invalid_provider_response'
              : stage === 'session_validation'
                ? 'invalid_provider_session'
                : 'signup_failed';
    logSignupDiagnostic({
      requestId,
      stage,
      durationMs: Date.now() - startedAt,
      ...(upstreamStatus === undefined ? {} : { upstreamStatus }),
      errorCode,
    });
    throw error;
  }
}

export async function requestPasswordReset(
  request: Request,
  credentials: { email: string },
): Promise<Response> {
  assertSameOrigin(request);
  const { appOrigin } = authConfiguration();
  const resetState = await createSignupState(credentials.email);
  const callback = signupCallbackUrl(appOrigin, resetState.state);
  const response = await callSupabaseAuth(
    `recover?redirect_to=${encodeURIComponent(callback)}`,
    { email: credentials.email },
  );
  if (!response.ok) throw providerError(response.status);
  await response.body?.cancel();
  return authJson({
    accepted: true,
    message: 'If an account exists, a reset request was accepted. Check its inbox; delivery depends on the configured email service.',
  }, 202, [setSignupStateCookie(resetState.cookie)]);
}

export async function updatePassword(request: Request, password: string): Promise<Response> {
  await getRequestUser(request);
  const accessToken = readCookie(request.headers, authCookieName('access'));
  if (!accessToken) throw new AuthError(401, 'Your recovery session has expired. Request a new reset link.');
  const response = await callSupabaseAuth('user', { password }, accessToken, 'PUT');
  if (!response.ok) {
    if (response.status === 401) {
      throw new AuthError(401, 'Your recovery session has expired. Request a new reset link.');
    }
    if (response.status === 400 || response.status === 422) {
      throw new AuthError(400, 'The password was not accepted. Use at least 12 characters and try again.');
    }
    throw providerError(response.status);
  }
  await response.body?.cancel();
  return authJson({ updated: true });
}

export async function signIn(request: Request, credentials: { email: string; password: string }): Promise<Response> {
  assertSameOrigin(request);
  const response = await callSupabaseAuth('token?grant_type=password', credentials);
  const session = await verifiedSession(response);
  const claims = await verifySessionToken(session.access_token);
  return authJson({ authenticated: true, user: safeUser(claims) }, 200, setSessionCookies(session));
}

async function refreshSession(refreshToken: string): Promise<AuthSession> {
  const response = await callSupabaseAuth('token?grant_type=refresh_token', {
    refresh_token: refreshToken,
  });
  return verifiedSession(response);
}

export async function getSession(request: Request): Promise<Response> {
  assertSameOriginRead(request);
  const accessToken = readCookie(request.headers, authCookieName('access'));
  const refreshToken = readCookie(request.headers, authCookieName('refresh'));
  const priorCsrf = readCookie(request.headers, authCookieName('csrf'));
  const csrfToken = priorCsrf || createCsrfToken();
  const setCsrf = !priorCsrf;
  const cookies: string[] = [];

  if (accessToken) {
    try {
      const claims = await verifySupabaseAccessToken(accessToken, env.SUPABASE_URL || '');
      if (claims.exp && claims.exp > Math.floor(Date.now() / 1000) + 60) {
        if (setCsrf) {
          cookies.push(...setSessionCookies({
            access_token: accessToken,
            refresh_token: refreshToken || '',
            expires_at: claims.exp,
          }, csrfToken).slice(2));
        }
        return authJson({ authenticated: true, user: safeUser(claims) }, 200, cookies);
      }
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'JWTExpired') {
        if (!refreshToken) return authJson({ authenticated: false }, 401, clearSessionCookies());
      }
    }
  }

  if (!refreshToken) {
    return authJson({ authenticated: false }, 401, clearSessionCookies());
  }
  try {
    refreshCoordinator.clearExpired();
    const session = await refreshCoordinator.refresh(
      refreshToken,
      () => refreshSession(refreshToken),
    );
    const claims = await verifySessionToken(session.access_token);
    return authJson(
      { authenticated: true, user: safeUser(claims) },
      200,
      setSessionCookies(session, csrfToken),
    );
  } catch {
    return authJson({ authenticated: false }, 401, clearSessionCookies());
  }
}

async function revokeSupabaseSession(accessToken: string): Promise<boolean> {
  try {
    const response = await callSupabaseAuth('logout?scope=global', undefined, accessToken);
    return response.ok;
  } catch {
    return false;
  }
}

export async function signOut(request: Request): Promise<Response> {
  assertSameOrigin(request);
  let serverRevoked = false;
  if (getAuthMode() === 'supabase') {
    const accessToken = readCookie(request.headers, authCookieName('access'));
    const refreshToken = readCookie(request.headers, authCookieName('refresh'));
    const result = await performLogout({
      accessToken,
      refreshToken,
      verifyAccess: (token) => verifySupabaseAccessToken(
        token,
        env.SUPABASE_URL || '',
      ),
      refreshAccess: (token) => refreshCoordinator.refresh(
        token,
        () => refreshSession(token),
      ),
      revokeAccess: revokeSupabaseSession,
    });
    serverRevoked = result.serverRevoked;
  }
  return authJson(
    { authenticated: false, serverRevoked },
    200,
    clearSessionCookies(),
  );
}

export async function confirmEmail(request: Request): Promise<Response> {
  const requestUrl = new URL(request.url);
  const tokenHash = requestUrl.searchParams.get('token_hash') || '';
  const type = requestUrl.searchParams.get('type') || '';
  const state = requestUrl.searchParams.get('state') || '';
  const callbackEmail = requestUrl.searchParams.get('email')?.trim().toLowerCase() || '';
  if (!callbackEmail || callbackEmail.length > 254) {
    return authJson(
      { error: 'This confirmation link is missing browser-bound account information.' },
      400,
      [clearSignupStateCookie()],
    );
  }
  if (!tokenHash || tokenHash.length > 512 || !isAuthCallbackType(type)) {
    return authJson(
      { error: 'This confirmation link is invalid or expired.' },
      400,
      [clearSignupStateCookie()],
    );
  }
  const preflight = await validateSignupCallbackPreflight(
    request.headers,
    state,
    authConfiguration().appOrigin,
    callbackEmail,
  );
  if (!preflight.valid) {
    return authJson(
      { error: 'This confirmation link does not belong to this browser or has already been used.' },
      400,
      [clearSignupStateCookie()],
    );
  }
  const response = await callSupabaseAuth('verify', { token_hash: tokenHash, type });
  const session = await verifiedSession(response);
  const claims = await verifySessionToken(session.access_token);
  const stateValid = await validateSignupCallback(
    request.headers,
    state,
    typeof claims.email === 'string' ? claims.email : '',
  );
  if (!stateValid) {
    return authJson(
      { error: 'This confirmation link does not belong to this browser or has already been used.' },
      400,
      [clearSignupStateCookie()],
    );
  }
  const { appOrigin } = authConfiguration();
  return authRedirect(
    authCallbackDestination(appOrigin, type),
    [...setSessionCookies(session), clearSignupStateCookie()],
  );
}

export async function ensureAuthMode(): Promise<void> {
  if (getAuthMode() !== 'supabase') {
    throw new AuthError(404, 'This authentication flow is not enabled.');
  }
}
