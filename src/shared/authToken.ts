export interface TokenProviderUser {
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
}

export interface FetchTokenRetryOptions {
  forceRefresh?: boolean;
  timeoutMs?: number;
  getCurrentUser?: () => TokenProviderUser | null | undefined;
  isCancelled?: () => boolean;
}

export function withTimeoutReject<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function fetchUserIdTokenWithRetry(
  user: TokenProviderUser,
  options: FetchTokenRetryOptions = {},
): Promise<string> {
  const timeoutMs = Math.max(50, options.timeoutMs ?? 15_000);
  const firstForce = Boolean(options.forceRefresh);
  const attempts = [firstForce, !firstForce];

  let lastErr: unknown = new Error('Sign-in token request timed out.');
  for (const force of attempts) {
    if (options.isCancelled?.()) {
      throw new Error('Sign-in token request cancelled.');
    }
    const targetUser = options.getCurrentUser?.() ?? user;
    try {
      const token = await withTimeoutReject(
        targetUser.getIdToken(force),
        timeoutMs,
        'Sign-in token request timed out.',
      );
      if (token) return token;
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Sign-in token request timed out.');
}
