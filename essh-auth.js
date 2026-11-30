(function (root, factory) {
  const authModule = factory();
  if (typeof module === 'object' && module.exports) module.exports = authModule;
  if (root) {
    root.ESSHAuth = authModule.createClient({
      url: 'https://echtvzpdsdbpbanibhrm.supabase.co',
      publicKey: 'sb_publishable_-57flYsRQ03z5MImSf764A_uT0a1GKF',
      fetchImpl: root.fetch.bind(root),
      storage: root.localStorage
    });
  }
})(typeof window !== 'undefined' ? window : null, function () {
  const SESSION_STORAGE_KEY = 'leo_essh_supabase_session_v1';

  function createClient(options) {
    const baseUrl = options.url.replace(/\/+$/, '');
    const publicKey = options.publicKey;
    const fetchImpl = options.fetchImpl;
    const storage = options.storage;
    const now = options.now || Date.now;

    async function request(path, method, body, accessToken) {
      const headers = {
        apikey: publicKey,
        Accept: 'application/json'
      };
      if (body) headers['Content-Type'] = 'application/json';
      if (accessToken) headers.Authorization = 'Bearer ' + accessToken;

      const response = await fetchImpl(baseUrl + path, {
        method: method,
        headers: headers,
        body: body ? JSON.stringify(body) : undefined
      });

      let payload = {};
      if (response.status !== 204) {
        try {
          payload = await response.json();
        } catch (error) {
          throw new Error('Supabase authentication returned an unreadable response.');
        }
      }

      if (!response.ok) {
        throw new Error(
          payload.msg ||
          payload.message ||
          payload.error_description ||
          payload.error ||
          'Supabase authentication failed.'
        );
      }
      return payload;
    }

    function saveSession(payload, previousSession) {
      const expiresIn = Number(payload.expires_in) || 3600;
      const session = Object.assign({}, previousSession || {}, payload, {
        expires_at: Number(payload.expires_at) || Math.floor(now() / 1000) + expiresIn
      });
      if (!session.access_token) {
        throw new Error('Supabase authentication response did not include an access token.');
      }
      storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      return session;
    }

    function readSession() {
      const rawSession = storage.getItem(SESSION_STORAGE_KEY);
      if (!rawSession) return null;
      try {
        const session = JSON.parse(rawSession);
        if (!session || typeof session.access_token !== 'string') {
          storage.removeItem(SESSION_STORAGE_KEY);
          return null;
        }
        return session;
      } catch (error) {
        storage.removeItem(SESSION_STORAGE_KEY);
        throw new Error('The saved sign-in session is invalid.');
      }
    }

    async function signIn(email, password) {
      const payload = await request(
        '/auth/v1/token?grant_type=password',
        'POST',
        { email: email.trim(), password: password }
      );
      return saveSession(payload);
    }

    async function getSession() {
      const session = readSession();
      if (!session) return null;

      const nowSeconds = Math.floor(now() / 1000);
      if (Number(session.expires_at) > nowSeconds + 30) return session;
      if (!session.refresh_token) {
        storage.removeItem(SESSION_STORAGE_KEY);
        return null;
      }

      const payload = await request(
        '/auth/v1/token?grant_type=refresh_token',
        'POST',
        { refresh_token: session.refresh_token }
      );
      return saveSession(payload, session);
    }

    async function signOut() {
      let session;
      try {
        session = readSession();
      } finally {
        storage.removeItem(SESSION_STORAGE_KEY);
      }
      if (session && session.access_token) {
        await request('/auth/v1/logout', 'POST', null, session.access_token);
      }
    }

    return {
      signIn: signIn,
      getSession: getSession,
      signOut: signOut
    };
  }

  return {
    SESSION_STORAGE_KEY: SESSION_STORAGE_KEY,
    createClient: createClient
  };
});
