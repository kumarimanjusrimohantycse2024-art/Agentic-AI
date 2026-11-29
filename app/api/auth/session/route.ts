import { failure } from '@/lib/server';
import { ensureAuthMode, getSession } from '@/lib/auth-routes';

export async function GET(request: Request) {
  try {
    await ensureAuthMode();
    return await getSession(request);
  } catch (error) {
    return failure(error);
  }
}
