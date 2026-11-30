import { z } from 'zod';
import { logSignupDiagnostic, type SignupDiagnosticStage } from '@/lib/auth-diagnostics';
import { body, failure } from '@/lib/server';
import { ensureAuthMode, signUp } from '@/lib/auth-routes';

const signupSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128),
  name: z.string().trim().max(100).optional(),
});

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  const startedAt = Date.now();
  let stage: SignupDiagnosticStage = 'route_auth_mode';
  try {
    await ensureAuthMode();
    stage = 'route_request';
    const credentials = signupSchema.parse(await body(request));
    stage = 'origin_validation';
    const response = await signUp(request, credentials, requestId);
    response.headers.set('X-Request-ID', requestId);
    return response;
  } catch (error) {
    if (stage !== 'origin_validation') {
      logSignupDiagnostic({
        requestId,
        stage,
        durationMs: Date.now() - startedAt,
        errorCode: stage === 'route_request' ? 'invalid_request' : 'authentication_unavailable',
      });
    }
    const response = failure(error);
    response.headers.set('X-Request-ID', requestId);
    return response;
  }
}
