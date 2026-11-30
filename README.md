# Leo WorkSuite Safety & Compliance

This project is a static Progressive Web App (PWA), not a packaged desktop application. It has no desktop runtime, installer, release hosting configuration, or compile/build step. The deployable application is the set of static files in this directory.

## Data and offline behavior

Application records are stored in browser `localStorage` under the `essh_*_clean_v1` keys. The service worker caches application files separately and does not migrate or delete those records. Service-worker updates keep the same site origin, where browser storage remains available; do not change the production origin if users need their existing data. The current update has no data migration, so no migration backup or restore is needed.

The previously installed PWA continues to use its cached app when offline. Update checks are skipped while offline. For future releases that require a data migration, first export and verify a restorable backup of all `essh_*_clean_v1` values, then run the migration transactionally and retain the backup until the updated app confirms success. On migration failure, keep the old values and restore from that backup; do not activate a release that cannot safely recover data.

## Authentication

The landing-page sign-in uses Supabase Auth. Create and manage users in the Supabase dashboard; user passwords and service-role keys must never be embedded in the static app. `essh-auth.js` contains only the project URL and browser-safe publishable key. An authenticated session is stored in browser `localStorage` and is required to open either management page. ESSH records remain local to the browser: Supabase sign-in does not encrypt those records or provide server-side access control for them.

## Setup and local testing

Serve this directory over HTTPS (or from `localhost` during development); service workers do not work from arbitrary `file://` URLs. No build command is needed. Node.js is required only for the test suite:

```powershell
npm test
```

For local development, serve this directory using any static HTTP server on `localhost`, then open `index.html`.
The public login/landing page opens `index.html`; the existing management application opens as `essh_mgt_system.html`. When the landing page is opened as an installed app, it hides the Install App button while keeping Log in available.

## Publish a release

1. Choose a new numeric `MAJOR.MINOR.PATCH` version.
2. Update `ESSH_APP_VERSION` in `essh_mgt_system.html` and `essh.html`, `APP_VERSION` and `RELEASE_NOTES` in `sw.js`, and `version` in `package.json`.
3. Run `npm test`.
4. Publish the complete static app directory to the same HTTPS origin and path used by existing users. Configure your hosting provider to serve HTTPS and avoid stale caching of `sw.js` (revalidate it on each request); ordinary app assets may use normal cache headers.
5. Also publish a downloadable archive such as `Leo-WorkSuite-Safety-Compliance-<version>.zip` containing all runtime files: both HTML pages, `sw.js`, `update-manager.js`, `essh-auth.js`, `manifest.json`, the supplied logo, and the Leo WorkSuite PWA icons. Do not include development-only files as runtime dependencies.
6. Confirm the new URL and release metadata on the deployed HTTPS origin before announcing the release.

**Hosting placeholder:** the app is deployed as static files; no CI workflow or privileged server-side credentials are configured here. Keep the existing HTTPS origin and path, and never put user passwords or service-role keys in the client-side app.

The browser verifies the same-origin service worker through its secure-context and HTTPS/TLS rules. The PWA platform does not provide signed desktop installers or a separate publisher-signature verification channel for this static app. This implementation installs only files fetched/cached by the browser's service worker; it does not download or execute an installer.

## How users receive updates

When online, the app checks for a changed service worker at startup. The available version and release notes are shown before app files are downloaded. The user can choose **Install** to download and install now, or decline and start it later with **Check for updates** in the account menu. Files are precached in a separate cache only after the user chooses Install. The old worker remains active if the download/precache fails. After successful precaching, the waiting worker activates and the app reloads. Offline users continue using the currently cached version without an update prompt.

### Manual/offline update

The downloadable ZIP is a **static update package, not an installer**. If the user's computer has no internet access, transfer the ZIP using approved removable media or another available channel to the administrator of the same HTTPS site/intranet. Back up the deployed static files, extract the package, and replace the site's app files as one release; keep the same origin and path. When the offline computer next reaches that site over its existing network, use **Check for updates** to install it. An isolated computer with neither internet nor access to that same site cannot receive an in-app update; an administrator must first provide a compatible local HTTPS/localhost deployment. Do not open the ZIP's HTML directly with `file://` or move the app to a different origin, as the PWA update mechanism and browser-stored data are origin-bound.

If a native Windows/macOS desktop installer is required, choose and configure a desktop wrapper, release host, and platform code-signing certificates before adding that packaging workflow. Those details are intentionally not invented here.
