const assert = require('node:assert/strict');
const test = require('node:test');
const { createClient, SESSION_STORAGE_KEY } = require('../essh-auth.js');

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  };
}

function createResponse(payload, status) {
  return {
    ok: status >= 200 && status < 300,
    status: status,
    json: async () => payload
  };
}

test('sign-in exchanges credentials with Supabase and stores the returned session', async () => {
  const storage = createStorage();
  let requestUrl;
  let requestOptions;
  const auth = createClient({
    url: 'https://project.supabase.co/',
    publicKey: 'public-key',
    storage: storage,
    now: () => 1000000,
    fetchImpl: async (url, options) => {
      requestUrl = url;
      requestOptions = options;
      return createResponse({
        access_token: 'access-token',
        refresh_token: 'refresh-token',
        expires_in: 3600,
        user: { id: 'user-id' }
      }, 200);
    }
  });

  const session = await auth.signIn(' admin@example.test ', 'temporary-password');

  assert.equal(requestUrl, 'https://project.supabase.co/auth/v1/token?grant_type=password');
  assert.equal(requestOptions.headers.apikey, 'public-key');
  assert.deepEqual(JSON.parse(requestOptions.body), {
    email: 'admin@example.test',
    password: 'temporary-password'
  });
  assert.equal(session.access_token, 'access-token');
  assert.equal(session.expires_at, 4600);
  assert.equal(JSON.parse(storage.getItem(SESSION_STORAGE_KEY)).refresh_token, 'refresh-token');
});

test('failed sign-in reports the server error and does not create a session', async () => {
  const storage = createStorage();
  const auth = createClient({
    url: 'https://project.supabase.co',
    publicKey: 'public-key',
    storage: storage,
    fetchImpl: async () => createResponse({ msg: 'Invalid login credentials' }, 400)
  });

  await assert.rejects(auth.signIn('admin@example.test', 'wrong-password'), /Invalid login credentials/);
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), null);
});

test('expired sessions refresh using Supabase and replace the saved tokens', async () => {
  const storage = createStorage();
  storage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
    access_token: 'expired-token',
    refresh_token: 'old-refresh-token',
    expires_at: 900
  }));
  let requestUrl;
  let requestOptions;
  const auth = createClient({
    url: 'https://project.supabase.co',
    publicKey: 'public-key',
    storage: storage,
    now: () => 1000000,
    fetchImpl: async (url, options) => {
      requestUrl = url;
      requestOptions = options;
      return createResponse({
        access_token: 'new-access-token',
        refresh_token: 'new-refresh-token',
        expires_in: 3600
      }, 200);
    }
  });

  const session = await auth.getSession();

  assert.equal(requestUrl, 'https://project.supabase.co/auth/v1/token?grant_type=refresh_token');
  assert.deepEqual(JSON.parse(requestOptions.body), { refresh_token: 'old-refresh-token' });
  assert.equal(session.access_token, 'new-access-token');
  assert.equal(JSON.parse(storage.getItem(SESSION_STORAGE_KEY)).refresh_token, 'new-refresh-token');
});

test('sign-out clears the local session and revokes the Supabase session', async () => {
  const storage = createStorage();
  storage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ access_token: 'access-token' }));
  let requestOptions;
  const auth = createClient({
    url: 'https://project.supabase.co',
    publicKey: 'public-key',
    storage: storage,
    fetchImpl: async (url, options) => {
      requestOptions = options;
      return createResponse({}, 204);
    }
  });

  await auth.signOut();

  assert.equal(storage.getItem(SESSION_STORAGE_KEY), null);
  assert.equal(requestOptions.headers.Authorization, 'Bearer access-token');
});
