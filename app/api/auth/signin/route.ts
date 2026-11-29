import { z } from 'zod';
import { body, failure } from '@/lib/server';
import { ensureAuthMode, signIn } from '@/lib/auth-routes';

const signinSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(128),
});

export async function POST(request: Request) {
  try {
    await ensureAuthMode();
    return await signIn(request, signinSchema.parse(await body(request)));
  } catch (error) {
    return failure(error);
  }
}
