import { z } from 'zod';
import { body, failure } from '@/lib/server';
import { ensureAuthMode, updatePassword } from '@/lib/auth-routes';

const passwordSchema = z.object({
  password: z.string().min(12).max(128),
});

export async function POST(request: Request) {
  try {
    await ensureAuthMode();
    const { password } = passwordSchema.parse(await body(request));
    return await updatePassword(request, password);
  } catch (error) {
    return failure(error);
  }
}
