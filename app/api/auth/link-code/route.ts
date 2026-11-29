import { env } from 'cloudflare:workers';
import { assertSameOrigin, getAuthMode } from '@/lib/auth';
import { identity, db, failure, json, HttpError } from '@/lib/server';

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function hashCode(code: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function POST(request: Request) {
  try {
    if (getAuthMode() !== 'chatgpt-hosted') {
      throw new HttpError(404, 'Account-link codes can only be created from the trusted ChatGPT-hosted session.');
    }
    assertSameOrigin(request);
    const user = await identity(request);
    if (!env.DB) throw new HttpError(503, 'Database unavailable.');
    const code = randomCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
    await db().prepare('DELETE FROM account_link_challenges WHERE expires_at<? OR used_at IS NOT NULL').bind(now.toISOString()).run();
    await db().prepare('INSERT INTO account_link_challenges (id,owner,token_hash,expires_at,created_at) VALUES (?,?,?,?,?)')
      .bind(crypto.randomUUID(), user.userId, await hashCode(code), expiresAt, now.toISOString()).run();
    return json({ code, expiresAt });
  } catch (error) {
    return failure(error);
  }
}
