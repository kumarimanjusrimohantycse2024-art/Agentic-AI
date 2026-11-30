import { z } from 'zod';
import { body, failure } from '@/lib/server';
import { ensureAuthMode, requestPasswordReset } from '@/lib/auth-routes';

const recoverySchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
});

export async function POST(request: Request) {
  try {
    await ensureAuthMode();
    return await requestPasswordReset(request, recoverySchema.parse(await body(request)));
  } catch (error) {
    return failure(error);
  }
}
