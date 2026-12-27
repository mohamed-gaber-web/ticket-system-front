/**
 * Renews the access token exactly once, however many requests fail together.
 *
 * The backend rotates the refresh token on every renewal, so a refresh token
 * works only once. After an idle hour a page sends several requests at the same
 * time and all of them get a 401; if each one renewed on its own, the first
 * would win and the rest would be refused and sign the user out. So:
 *   - inside a tab, simultaneous failures share one renewal;
 *   - across tabs, renewals queue on a Web Lock, and a tab that finds a newer
 *     token already stored uses it instead of renewing again;
 *   - only a refusal from the server ends the session. A network error or a 5xx
 *     (laptop waking up, server restarting) keeps it, so a later request works.
 */

export interface RefreshedSession {
  token: string;
  refreshToken?: string;
  userType?: string;
  data?: unknown;
}

export interface TokenRefreshDeps {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  request: (body: { refreshToken: string; userType: string }) => Promise<RefreshedSession>;
  /** Runs the job while no other tab is renewing. */
  withLock: <T>(job: () => Promise<T>) => Promise<T>;
}

/** The session is really over: the user has to sign in again. */
export class SessionEndedError extends Error {
  constructor() {
    super('Session ended');
    this.name = 'SessionEndedError';
  }
}

const isRefusal = (err: unknown) => {
  const status = (err as { response?: { status?: number } })?.response?.status;
  return status === 400 || status === 401 || status === 403;
};

export function createTokenRefresher({ storage, request, withLock }: TokenRefreshDeps) {
  let pending: Promise<string> | null = null;

  const renew = async (failedToken: string | null): Promise<string> => {
    const stored = storage.getItem('token');
    // Another request or tab renewed it while this one was in flight.
    if (stored && stored !== failedToken) return stored;

    const refreshToken = storage.getItem('refreshToken');
    const userType = storage.getItem('userType');
    if (!refreshToken || !userType) throw new SessionEndedError();

    let session: RefreshedSession;
    try {
      session = await request({ refreshToken, userType });
    } catch (err) {
      if (!isRefusal(err)) throw err;
      // Refused, but a newer sign-in may have been stored in the meantime.
      const latest = storage.getItem('token');
      if (latest && latest !== failedToken) return latest;
      throw new SessionEndedError();
    }
    if (!session?.token) throw new Error('The server did not return a new token');

    storage.setItem('token', session.token);
    if (session.refreshToken) storage.setItem('refreshToken', session.refreshToken);
    if (session.userType) storage.setItem('userType', session.userType);
    if (session.data) storage.setItem('user', JSON.stringify(session.data));
    return session.token;
  };

  /** Resolves to a usable token. `failedToken` is the one that got the 401. */
  return (failedToken: string | null): Promise<string> => {
    pending ??= withLock(() => renew(failedToken)).finally(() => {
      pending = null;
    });
    return pending;
  };
}
