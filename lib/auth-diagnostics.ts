export type SignupDiagnosticStage =
  | 'route_auth_mode'
  | 'route_request'
  | 'origin_validation'
  | 'configuration'
  | 'signup_state'
  | 'supabase_request'
  | 'supabase_response'
  | 'response_parse'
  | 'session_validation'
  | 'confirmation_pending'
  | 'complete';

export type SignupDiagnosticCode =
  | 'invalid_request'
  | 'authentication_unavailable'
  | 'origin_rejected'
  | 'configuration_error'
  | 'upstream_timeout'
  | 'upstream_network_failure'
  | 'supabase_http_error'
  | 'supabase_email_address_not_authorized'
  | 'supabase_email_rate_limited'
  | 'supabase_unexpected_failure'
  | 'invalid_provider_response'
  | 'invalid_provider_session'
  | 'signup_failed';

export type SupabaseSignupDiagnosticCode = Extract<
  SignupDiagnosticCode,
  | 'supabase_http_error'
  | 'supabase_email_address_not_authorized'
  | 'supabase_email_rate_limited'
  | 'supabase_unexpected_failure'
>;

export interface SignupDiagnostic {
  requestId: string;
  stage: SignupDiagnosticStage;
  durationMs: number;
  upstreamStatus?: number;
  errorCode?: SignupDiagnosticCode;
}

export function classifySignupTransportError(error: unknown): 'upstream_timeout' | 'upstream_network_failure' {
  return error instanceof Error && error.name === 'TimeoutError'
    ? 'upstream_timeout'
    : 'upstream_network_failure';
}

export function normalizeSupabaseSignupErrorCode(value: unknown): SupabaseSignupDiagnosticCode {
  if (!value || typeof value !== 'object') return 'supabase_http_error';
  const body = value as Record<string, unknown>;
  const code = body.error_code ?? body.code;
  switch (code) {
    case 'email_address_not_authorized':
      return 'supabase_email_address_not_authorized';
    case 'email_rate_limit_exceeded':
    case 'over_email_send_rate_limit':
      return 'supabase_email_rate_limited';
    case 'unexpected_failure':
      return 'supabase_unexpected_failure';
    default:
      return 'supabase_http_error';
  }
}

export function formatSignupDiagnostic(diagnostic: SignupDiagnostic): string {
  return JSON.stringify({
    event: 'tracehire.auth.signup',
    requestId: diagnostic.requestId,
    stage: diagnostic.stage,
    durationMs: Math.max(0, Math.round(diagnostic.durationMs)),
    ...(Number.isInteger(diagnostic.upstreamStatus)
      ? { upstreamStatus: diagnostic.upstreamStatus }
      : {}),
    ...(diagnostic.errorCode ? { errorCode: diagnostic.errorCode } : {}),
  });
}

export function logSignupDiagnostic(
  diagnostic: SignupDiagnostic,
  write: (message: string) => void = (message) => console.info(message),
): void {
  write(formatSignupDiagnostic(diagnostic));
}
