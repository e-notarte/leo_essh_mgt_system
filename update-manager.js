(function (root, factory) {
  const manager = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = manager;
  } else {
    root.ESSHUpdateManager = manager;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function parseVersion(version) {
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
      throw new Error('Release version must use MAJOR.MINOR.PATCH format.');
    }
    return version.split('.').map(Number);
  }

  function compareVersions(current, candidate) {
    const currentParts = parseVersion(current);
    const candidateParts = parseVersion(candidate);
    for (let index = 0; index < currentParts.length; index += 1) {
      if (candidateParts[index] !== currentParts[index]) {
        return candidateParts[index] > currentParts[index] ? 1 : -1;
      }
    }
    return 0;
  }

  function isUpdateAvailable(current, candidate) {
    return compareVersions(current, candidate) > 0;
  }

  function isSecureOrigin(location) {
    return location.protocol === 'https:' ||
      (location.protocol === 'http:' &&
        (location.hostname === 'localhost' ||
          location.hostname === '127.0.0.1' ||
          location.hostname === '[::1]'));
  }

  function requestReleaseInfo(worker, MessageChannelType, timeoutMs) {
    const Channel = MessageChannelType || (typeof MessageChannel !== 'undefined' ? MessageChannel : null);
    if (!Channel) return Promise.reject(new Error('MessageChannel is unavailable.'));

    const waitMs = timeoutMs === undefined ? 5000 : timeoutMs;
    return new Promise((resolve, reject) => {
      const channel = new Channel();
      const timer = setTimeout(() => {
        channel.port1.close();
        reject(new Error('Timed out waiting for release information.'));
      }, waitMs);

      channel.port1.onmessage = (event) => {
        clearTimeout(timer);
        channel.port1.close();
        const data = event.data;
        if (!data || data.type !== 'RELEASE_INFO') {
          reject(new Error('The update did not provide valid release information.'));
          return;
        }
        try {
          parseVersion(data.version);
        } catch (error) {
          reject(error);
          return;
        }
        resolve({
          version: data.version,
          releaseNotes: typeof data.releaseNotes === 'string' ? data.releaseNotes : ''
        });
      };

      try {
        worker.postMessage({ action: 'GET_RELEASE_INFO' }, [channel.port2]);
      } catch (error) {
        clearTimeout(timer);
        channel.port1.close();
        reject(error);
      }
    });
  }

  function downloadAndInstall(worker, MessageChannelType, timeoutMs) {
    const Channel = MessageChannelType || (typeof MessageChannel !== 'undefined' ? MessageChannel : null);
    if (!Channel) return Promise.reject(new Error('MessageChannel is unavailable.'));
    if (!worker || typeof worker.postMessage !== 'function') {
      return Promise.reject(new Error('No verified update is available to install.'));
    }

    const waitMs = timeoutMs === undefined ? 120000 : timeoutMs;
    return new Promise((resolve, reject) => {
      const channel = new Channel();
      const timer = setTimeout(() => {
        channel.port1.close();
        reject(new Error('Timed out downloading the update.'));
      }, waitMs);

      channel.port1.onmessage = (event) => {
        clearTimeout(timer);
        channel.port1.close();
        if (event.data && event.data.type === 'UPDATE_READY') {
          resolve();
        } else if (event.data && event.data.type === 'UPDATE_FAILED') {
          reject(new Error(event.data.message || 'The update could not be downloaded.'));
        } else {
          reject(new Error('The update returned an invalid download response.'));
        }
      };

      try {
        worker.postMessage({ action: 'DOWNLOAD_AND_INSTALL' }, [channel.port2]);
      } catch (error) {
        clearTimeout(timer);
        channel.port1.close();
        reject(error);
      }
    });
  }

  return {
    compareVersions: compareVersions,
    downloadAndInstall: downloadAndInstall,
    isUpdateAvailable: isUpdateAvailable,
    isSecureOrigin: isSecureOrigin,
    requestReleaseInfo: requestReleaseInfo
  };
}));
