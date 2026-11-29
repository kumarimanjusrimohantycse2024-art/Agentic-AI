import { failure } from '@/lib/server';
import { assertCsrf } from '@/lib/auth';
import { ensureAuthMode, signOut } from '@/lib/auth-routes';

export async function POST(request: Request) {
  try {
    await ensureAuthMode();
    assertCsrf(request);
    return await signOut(request);
  } catch (error) {
    return failure(error);
  }
}
