export type LogoutResult = { serverRevoked: boolean };

export async function performLogout(options: {
  accessToken: string | null;
  refreshToken: string | null;
  verifyAccess: (accessToken: string) => Promise<unknown>;
  refreshAccess: (refreshToken: string) => Promise<{ access_token: string }>;
  revokeAccess: (accessToken: string) => Promise<boolean>;
}): Promise<LogoutResult> {
  let accessToken = options.accessToken;
  if (accessToken) {
    try {
      await options.verifyAccess(accessToken);
    } catch {
      accessToken = null;
    }
  }
  if (!accessToken && options.refreshToken) {
    try {
      accessToken = (await options.refreshAccess(options.refreshToken)).access_token;
    } catch {
      accessToken = null;
    }
  }
  if (!accessToken) return { serverRevoked: false };
  return { serverRevoked: await options.revokeAccess(accessToken) };
}
