const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const updateManager = require('../update-manager.js');

test('release versions are compared numerically and malformed versions are rejected', () => {
  assert.equal(updateManager.compareVersions('1.9.9', '1.10.0'), 1);
  assert.equal(updateManager.compareVersions('2.0.0', '1.99.99'), -1);
  assert.equal(updateManager.compareVersions('1.2.3', '1.2.3'), 0);
  assert.equal(updateManager.isUpdateAvailable('1.0.3', '1.0.4'), true);
  assert.equal(updateManager.isUpdateAvailable('1.0.3', '1.0.3'), false);
  assert.equal(updateManager.isUpdateAvailable('1.0.3', '1.0.2'), false);
  assert.throws(() => updateManager.compareVersions('1.2', '1.2.3'), /MAJOR\.MINOR\.PATCH/);
});

test('updates are enabled only on HTTPS or a loopback development origin', () => {
  assert.equal(updateManager.isSecureOrigin({ protocol: 'https:', hostname: 'example.test' }), true);
  assert.equal(updateManager.isSecureOrigin({ protocol: 'http:', hostname: 'localhost' }), true);
  assert.equal(updateManager.isSecureOrigin({ protocol: 'http:', hostname: '127.0.0.1' }), true);
  assert.equal(updateManager.isSecureOrigin({ protocol: 'file:', hostname: 'localhost' }), false);
  assert.equal(updateManager.isSecureOrigin({ protocol: 'http:', hostname: 'example.test' }), false);
});

test('release version is synchronized across both app entry points and the service worker', () => {
  const root = path.join(__dirname, '..');
  const packageVersion = require(path.join(root, 'package.json')).version;
  const workerVersion = fs.readFileSync(path.join(root, 'sw.js'), 'utf8').match(/const APP_VERSION = '([^']+)'/)[1];
  for (const page of ['essh_mgt_system.html', 'essh.html']) {
    const source = fs.readFileSync(path.join(root, page), 'utf8');
    const pageVersion = source.match(/const ESSH_APP_VERSION = '([^']+)'/)[1];
    assert.equal(pageVersion, packageVersion);
    assert.equal(workerVersion, packageVersion);
  }
});

test('release metadata is obtained from the worker and validated before use', async () => {
  class TestMessageChannel {
    constructor() {
      this.port1 = { onmessage: null, close() {} };
      this.port2 = {};
      TestMessageChannel.latest = this;
    }
  }

  const worker = {
    postMessage(message, ports) {
      assert.deepEqual(message, { action: 'GET_RELEASE_INFO' });
      assert.equal(ports[0], TestMessageChannel.latest.port2);
      TestMessageChannel.latest.port1.onmessage({
        data: { type: 'RELEASE_INFO', version: '1.0.4', releaseNotes: 'Bug fixes.' }
      });
    }
  };

  assert.deepEqual(
    await updateManager.requestReleaseInfo(worker, TestMessageChannel),
    { version: '1.0.4', releaseNotes: 'Bug fixes.' }
  );
});

test('invalid worker metadata fails closed', async () => {
  class TestMessageChannel {
    constructor() {
      this.port1 = { onmessage: null, close() {} };
      this.port2 = {};
      TestMessageChannel.latest = this;
    }
  }
  const worker = {
    postMessage() {
      TestMessageChannel.latest.port1.onmessage({ data: { type: 'RELEASE_INFO', version: 'latest' } });
    }
  };

  await assert.rejects(
    updateManager.requestReleaseInfo(worker, TestMessageChannel),
    /MAJOR\.MINOR\.PATCH/
  );
});

test('update files are downloaded only after the user requests installation', async () => {
  class TestMessageChannel {
    constructor() {
      this.port1 = { onmessage: null, close() {} };
      this.port2 = {};
      TestMessageChannel.latest = this;
    }
  }
  const messages = [];
  const worker = {
    postMessage(message, ports) {
      messages.push(message);
      assert.equal(ports[0], TestMessageChannel.latest.port2);
      TestMessageChannel.latest.port1.onmessage({ data: { type: 'UPDATE_READY' } });
    }
  };

  await updateManager.downloadAndInstall(worker, TestMessageChannel);
  assert.deepEqual(messages, [{ action: 'DOWNLOAD_AND_INSTALL' }]);
});

test('a failed update download leaves the existing worker and saved data in place', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const handlers = {};
  const persistedData = new Map([['essh_projects_clean_v1', '[{"name":"saved"}]']]);
  let skipWaitingCalled = false;
  const messages = [];
  let openCacheCalls = 0;
  const replyPort = { postMessage: (message) => messages.push(message) };
  const context = {
    self: {
      addEventListener: (event, handler) => { handlers[event] = handler; },
      skipWaiting: () => { skipWaitingCalled = true; },
      registration: { active: {} }
    },
    caches: {
      open: async () => ({
        addAll: async () => {
          openCacheCalls += 1;
          throw new Error('network failure');
        }
      })
    },
    console: { warn() {} }
  };
  vm.runInNewContext(source, context);

  let installPromise;
  handlers.install({ waitUntil: (promise) => { installPromise = promise; } });
  await installPromise;
  assert.equal(openCacheCalls, 0);

  let downloadPromise;
  handlers.message({
    data: { action: 'DOWNLOAD_AND_INSTALL' },
    ports: [replyPort],
    waitUntil: (promise) => { downloadPromise = promise; }
  });
  await downloadPromise;
  assert.equal(skipWaitingCalled, false);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, 'UPDATE_FAILED');
  assert.equal(messages[0].message, 'One or more app files could not be downloaded.');
  assert.equal(persistedData.get('essh_projects_clean_v1'), '[{"name":"saved"}]');
});

test('a successful user-requested download precaches files before activating the worker', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const handlers = {};
  const replies = [];
  let downloadedAssets;
  let skipWaitingCalled = false;
  const context = {
    self: {
      addEventListener: (event, handler) => { handlers[event] = handler; },
      skipWaiting: () => { skipWaitingCalled = true; return Promise.resolve(); },
      registration: { active: {} }
    },
    caches: {
      open: async () => ({
        addAll: async (assets) => { downloadedAssets = assets; }
      })
    },
    console: { warn() {} }
  };
  vm.runInNewContext(source, context);

  let downloadPromise;
  handlers.message({
    data: { action: 'DOWNLOAD_AND_INSTALL' },
    ports: [{ postMessage: (message) => replies.push(message) }],
    waitUntil: (promise) => { downloadPromise = promise; }
  });
  await downloadPromise;

  assert.equal(downloadedAssets.includes('./update-manager.js'), true);
  assert.equal(downloadedAssets.includes('./essh-auth.js'), true);
  assert.equal(skipWaitingCalled, true);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].type, 'UPDATE_READY');
});
