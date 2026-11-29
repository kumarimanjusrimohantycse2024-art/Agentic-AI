import { failure } from '@/lib/server';
import { ensureAuthMode, confirmEmail } from '@/lib/auth-routes';

export async function GET(request: Request) {
  try {
    await ensureAuthMode();
    return await confirmEmail(request);
  } catch (error) {
    return failure(error);
  }
}
