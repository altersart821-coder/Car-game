import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchUserIdTokenWithRetry, type TokenProviderUser } from './authToken.ts';

test('fetchUserIdTokenWithRetry returns cached token immediately when available', async () => {
  const calls: Array<boolean | undefined> = [];
  const user: TokenProviderUser = {
    getIdToken: async (force) => {
      calls.push(force);
      return 'cached-jwt-token';
    },
  };

  const token = await fetchUserIdTokenWithRetry(user, { timeoutMs: 200 });
  assert.equal(token, 'cached-jwt-token');
  assert.deepEqual(calls, [false]);
});

test('fetchUserIdTokenWithRetry retries with toggled forceRefresh if first attempt times out or fails', async () => {
  const calls: Array<boolean | undefined> = [];
  const user: TokenProviderUser = {
    getIdToken: (force) => {
      calls.push(force);
      if (!force) {
        return new Promise(() => {
          // Simulate hung initial token fetch
        });
      }
      return Promise.resolve('refreshed-jwt-token');
    },
  };

  const token = await fetchUserIdTokenWithRetry(user, { forceRefresh: false, timeoutMs: 60 });
  assert.equal(token, 'refreshed-jwt-token');
  assert.deepEqual(calls, [false, true]);
});

test('fetchUserIdTokenWithRetry falls back to cached token when forced refresh stalls', async () => {
  const calls: Array<boolean | undefined> = [];
  const user: TokenProviderUser = {
    getIdToken: (force) => {
      calls.push(force);
      if (force) {
        return new Promise(() => {
          // Simulate unreachable STS refresh endpoint
        });
      }
      return Promise.resolve('valid-cached-token');
    },
  };

  const token = await fetchUserIdTokenWithRetry(user, { forceRefresh: true, timeoutMs: 60 });
  assert.equal(token, 'valid-cached-token');
  assert.deepEqual(calls, [true, false]);
});

test('fetchUserIdTokenWithRetry throws clean timeout error if both attempts stall', async () => {
  const user: TokenProviderUser = {
    getIdToken: () => new Promise(() => {}),
  };

  await assert.rejects(
    () => fetchUserIdTokenWithRetry(user, { timeoutMs: 60 }),
    /Sign-in token request timed out\./,
  );
});
