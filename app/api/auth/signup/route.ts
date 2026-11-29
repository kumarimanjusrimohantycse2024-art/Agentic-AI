import { z } from 'zod';
import { body, failure } from '@/lib/server';
import { ensureAuthMode, signUp } from '@/lib/auth-routes';

const signupSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128),
  name: z.string().trim().max(100).optional(),
});

export async function POST(request: Request) {
  try {
    await ensureAuthMode();
    return await signUp(request, signupSchema.parse(await body(request)));
  } catch (error) {
    return failure(error);
  }
}
