import { z } from 'zod';
import { assertCsrf, getAuthMode } from '@/lib/auth';
import { identity, db, body, failure, json, HttpError } from '@/lib/server';

const linkSchema = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

async function hashCode(code: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function POST(request: Request) {
  try {
    if (getAuthMode() !== 'supabase') throw new HttpError(404, 'Account linking is available after signing in with Supabase.');
    assertCsrf(request);
    const user = await identity(request);
    const { code } = linkSchema.parse(await body(request));
    const tokenHash = await hashCode(code);
    const now = new Date().toISOString();
    const challenge = await db().prepare('SELECT owner FROM account_link_challenges WHERE token_hash=? AND used_at IS NULL AND expires_at>?')
      .bind(tokenHash, now).first<{ owner: string }>();
    if (!challenge) throw new HttpError(400, 'The account-link code is invalid, expired, or already used.');

    const linkedIdentity = await db().prepare("SELECT owner FROM auth_identities WHERE provider='supabase' AND subject=?")
      .bind(user.userId).first<{ owner: string }>();
    if (!linkedIdentity) throw new HttpError(401, 'Please sign in again before linking accounts.');
    if (linkedIdentity.owner !== `supabase:${user.userId}`) {
      throw new HttpError(409, linkedIdentity.owner === challenge.owner
        ? 'This Supabase account is already linked to that workspace.'
        : 'This Supabase account is already linked to another workspace.');
    }
    const conflict = await db().prepare("SELECT subject FROM auth_identities WHERE provider='supabase' AND owner=? AND subject<>?")
      .bind(challenge.owner, user.userId).first();
    if (conflict) throw new HttpError(409, 'That ChatGPT workspace is already linked to another Supabase account.');

    const guard = `EXISTS (SELECT 1 FROM account_link_challenges WHERE token_hash=? AND used_at=? AND owner=?)`;
    const statements = [
      db().prepare('UPDATE account_link_challenges SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?')
        .bind(now, tokenHash, now),
      db().prepare(`UPDATE jobs SET owner=? WHERE owner=? AND ${guard}`)
        .bind(challenge.owner, linkedIdentity.owner, tokenHash, now, challenge.owner),
      db().prepare(`UPDATE candidates SET owner=? WHERE owner=? AND ${guard}`)
        .bind(challenge.owner, linkedIdentity.owner, tokenHash, now, challenge.owner),
      db().prepare(`UPDATE tasks SET owner=? WHERE owner=? AND ${guard}`)
        .bind(challenge.owner, linkedIdentity.owner, tokenHash, now, challenge.owner),
      db().prepare(`UPDATE audit SET owner=? WHERE owner=? AND ${guard}`)
        .bind(challenge.owner, linkedIdentity.owner, tokenHash, now, challenge.owner),
      db().prepare(`UPDATE profiles SET id=? WHERE id=? AND NOT EXISTS (SELECT 1 FROM profiles WHERE id=?) AND ${guard}`)
        .bind(challenge.owner, linkedIdentity.owner, challenge.owner, tokenHash, now, challenge.owner),
      db().prepare(`DELETE FROM profiles WHERE id=? AND EXISTS (SELECT 1 FROM profiles WHERE id=?) AND ${guard}`)
        .bind(linkedIdentity.owner, challenge.owner, tokenHash, now, challenge.owner),
      db().prepare(`UPDATE auth_identities SET owner=? WHERE provider='supabase' AND subject=? AND owner=? AND ${guard}`)
        .bind(challenge.owner, user.userId, linkedIdentity.owner, tokenHash, now, challenge.owner),
    ];
    const result = await db().batch(statements);
    if (!result[0]?.meta.changes) throw new HttpError(400, 'The account-link code was already used or expired.');
    return json({ linked: true });
  } catch (error) {
    return failure(error);
  }
}
