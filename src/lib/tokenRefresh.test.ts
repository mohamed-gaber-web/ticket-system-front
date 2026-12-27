import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTokenRefresher, SessionEndedError, type RefreshedSession } from './tokenRefresh.ts';

const memory = (init: Record<string, string>) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

/** Like the backend: each refresh token works once. */
const server = (first: string) => {
  let valid = first;
  let calls = 0;
  return {
    calls: () => calls,
    request: async ({ refreshToken }: { refreshToken: string }): Promise<RefreshedSession> => {
      calls += 1;
      const n = calls;
      await new Promise((r) => setTimeout(r, 5));
      if (refreshToken !== valid) throw { response: { status: 401 } };
      valid = `r${n}`;
      return { token: `t${n}`, refreshToken: valid, userType: 'employee' };
    },
  };
};

/** A lock shared by "tabs", like navigator.locks. */
const sharedLock = () => {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const run = tail.then(job, job);
    tail = run.catch(() => undefined);
    return run;
  };
};

const session = () => memory({ token: 'old', refreshToken: 'r0', userType: 'employee' });

test('requests that fail together share one renewal', async () => {
  const s = server('r0');
  const refresh = createTokenRefresher({ storage: session(), request: s.request, withLock: sharedLock() });
  assert.deepEqual(await Promise.all([refresh('old'), refresh('old'), refresh('old')]), ['t1', 't1', 't1']);
  assert.equal(s.calls(), 1);
});

test('two tabs renewing at once do not use the same refresh token twice', async () => {
  const s = server('r0');
  const deps = { storage: session(), request: s.request, withLock: sharedLock() };
  const [a, b] = [createTokenRefresher(deps), createTokenRefresher(deps)];
  assert.deepEqual(await Promise.all([a('old'), b('old')]), ['t1', 't1']);
  assert.equal(s.calls(), 1);
});

test('a late 401 uses the token that is already renewed; the next expiry renews again', async () => {
  const s = server('r0');
  const refresh = createTokenRefresher({ storage: session(), request: s.request, withLock: sharedLock() });
  await refresh('old');
  assert.equal(await refresh('old'), 't1');
  assert.equal(await refresh('t1'), 't2');
  assert.equal(s.calls(), 2);
});

test('a refused renewal or a missing refresh token ends the session', async () => {
  const withLock = sharedLock();
  const refused = createTokenRefresher({ storage: session(), request: server('other').request, withLock });
  await assert.rejects(refused('old'), SessionEndedError);
  const none = createTokenRefresher({ storage: memory({ token: 'old' }), request: server('r0').request, withLock });
  await assert.rejects(none('old'), SessionEndedError);
});

test('a network or server error keeps the session and the next try works', async () => {
  const s = server('r0');
  const errors: unknown[] = [new Error('Network Error'), { response: { status: 502 } }];
  const refresh = createTokenRefresher({
    storage: session(),
    request: async (b) => {
      if (errors.length) throw errors.shift();
      return s.request(b);
    },
    withLock: sharedLock(),
  });
  for (let i = 0; i < 2; i++) {
    await assert.rejects(refresh('old'), (e) => !(e instanceof SessionEndedError));
  }
  assert.equal(await refresh('old'), 't1');
});
