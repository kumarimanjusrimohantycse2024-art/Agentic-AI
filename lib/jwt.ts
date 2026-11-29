import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
  type JWTPayload,
} from 'jose';
import { readCookie } from './cookies';

const keySets = new Map<string, JWTVerifyGetKey>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type VerifiedClaims = JWTPayload & {
  sub: string;
  email?: string;
  role: 'authenticated';
};

export function verifiedDisplayName(claims: VerifiedClaims): string | undefined {
  const metadata = claims.user_metadata;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return undefined;
  const name = 'name' in metadata ? metadata.name : undefined;
  return typeof name === 'string' ? name.slice(0, 100) : undefined;
}

export function getSupabaseIssuer(projectUrl: string): string {
  const url = new URL(projectUrl);
  if (
    (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== '/' && url.pathname !== '')
  ) {
    throw new Error('SUPABASE_URL must be an HTTPS project origin.');
  }
  return `${url.origin}/auth/v1`;
}

export function getSupabaseJwksUrl(projectUrl: string): URL {
  return new URL(`${getSupabaseIssuer(projectUrl)}/.well-known/jwks.json`);
}

export async function verifyClaims(
  token: string,
  keySet: JWTVerifyGetKey,
  issuer: string,
): Promise<VerifiedClaims> {
  const { payload } = await jwtVerify(token, keySet, {
    algorithms: ['ES256', 'RS256'],
    issuer,
    audience: 'authenticated',
    requiredClaims: ['sub', 'iss', 'aud', 'exp', 'iat', 'role'],
  });
  if (
    typeof payload.sub !== 'string' ||
    !UUID.test(payload.sub) ||
    payload.role !== 'authenticated' ||
    typeof payload.iat !== 'number' ||
    payload.iat > Math.floor(Date.now() / 1000) + 60
  ) {
    throw new Error('The access token is missing required user claims.');
  }
  return payload as VerifiedClaims;
}

export async function verifySupabaseAccessToken(
  token: string,
  projectUrl: string,
): Promise<VerifiedClaims> {
  const issuer = getSupabaseIssuer(projectUrl);
  let keySet = keySets.get(issuer);
  if (!keySet) {
    keySet = createRemoteJWKSet(getSupabaseJwksUrl(projectUrl));
    keySets.set(issuer, keySet);
  }
  return verifyClaims(token, keySet, issuer);
}

export async function verifyCookieAccessToken(
  headers: Pick<Headers, 'get'>,
  cookieName: string,
  projectUrl: string,
): Promise<VerifiedClaims | null> {
  const token = readCookie(headers, cookieName);
  return token ? verifySupabaseAccessToken(token, projectUrl) : null;
}
