export class RefreshCoordinator {
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly consumed = new Map<string, number>();

  constructor(
    private readonly ttlMilliseconds = 30 * 24 * 60 * 60 * 1000,
  ) {}

  async refresh<T>(refreshToken: string, operation: () => Promise<T>): Promise<T> {
    const key = refreshToken;
    const now = Date.now();
    const consumedUntil = this.consumed.get(key);
    if (consumedUntil !== undefined) {
      if (consumedUntil > now) {
        const error = new Error('The refresh token is invalid or has already been reused.');
        error.name = 'RefreshTokenReuse';
        throw error;
      }
      this.consumed.delete(key);
    }

    const existing = this.inflight.get(key);
    if (existing) return existing as Promise<T>;

    const pending = operation()
      .then((result) => {
        this.consumed.set(key, now + this.ttlMilliseconds);
        return result;
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, pending);
    return pending;
  }

  clearExpired(now = Date.now()) {
    for (const [key, expiresAt] of this.consumed) {
      if (expiresAt <= now) this.consumed.delete(key);
    }
  }
}
