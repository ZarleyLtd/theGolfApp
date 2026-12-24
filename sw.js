// Installable app service worker (Edison-style). Precaches the app shell,
// network-first for same-origin GET, cache fallback when offline.
// Bump CACHE whenever SHELL changes or a page gains a JS/CSS file.
var CACHE_PREFIX = 'thegolfapp-shell-';
var CACHE = CACHE_PREFIX + 'v15';
var SHELL = [
  './',
  './index.html',
  './all-results.html',
  './handicap-history.html',
  './leaderboard.html',
  './outings.html',
  './group-score.html',
  './scorecard-sidescroll.html',
  './scorecard.html',
  './admin/accounts.html',
  './admin/courses.html',
  './admin/feedback.html',
  './admin/settings.html',
  './admin/societies.html',
  './admin/society-admin.html',
  './manifest.json',
  './assets/css/style.css',
  './assets/css/account.css',
  './assets/css/brief-message.css',
  './assets/css/jp-logo.css',
  './assets/css/feedback-report.css',
  './assets/css/feedback.css',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/jpLogo-white-rotated-2000.png',
  './assets/js/scripts.min.js',
  './assets/js/config/app-config.js',
  './assets/js/config/sheets-config.js',
  './assets/js/config/feedback-config.js',
  './assets/js/utils/pwa.js',
  './assets/js/utils/sheets-read.js',
  './assets/js/utils/api-client.js',
  './assets/js/utils/formatters.js',
  './assets/js/utils/outing-timing.js',
  './assets/js/utils/stableford.js',
  './assets/js/utils/require-society.js',
  './assets/js/utils/leaderboard-shared.js',
  './assets/js/utils/handicap-rules.js',
  './assets/js/utils/image-loader.js',
  './assets/js/utils/csv-loader.js',
  './assets/js/utils/courses-loader.js',
  './assets/js/utils/nav-active.js',
  './assets/js/utils/brief-message.js',
  './assets/js/utils/account-session.js',
  './assets/js/utils/preserve-society-param.js',
  './assets/js/utils/image-compress.js',
  './assets/js/utils/ai-models.js',
  './assets/js/utils/course-lookup-prompt.js',
  './assets/js/components/jp-logo.js',
  './assets/js/components/feedback-report.js',
  './assets/js/components/editor-notes.js',
  './assets/js/components/next-outing.js',
  './assets/js/components/season-picker.js',
  './assets/js/components/image-lightbox.js',
  './assets/js/components/scorecard-photo-upload.js',
  './assets/js/pages/all-results.js',
  './assets/js/pages/feedback.js',
  './assets/js/pages/handicap-history.js',
  './assets/js/pages/scorecard.js',
  './assets/js/pages/group-score.js',
  './assets/js/pages/scorecard-sidescroll.js',
  './assets/js/pages/admin-settings.js',
  './assets/js/pages/society-admin-handicap.js',
  './assets/js/pages/society-admin-outing-report.js',
  './assets/js/pages/society-admin-accounts.js',
  './assets/js/pages/admin-accounts.js',
  './assets/js/main.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    // cache: 'reload' so the shell is fetched from the server, not the browser's HTTP cache.
    return cache.addAll(SHELL.map(function (path) { return new Request(path, { cache: 'reload' }); }));
  }));
  self.skipWaiting();
});

// Other CursorSites apps share this origin (zarleyltd.github.io), so only
// delete this app's own old caches.
self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (key) {
      return key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE;
    }).map(function (key) {
      return caches.delete(key);
    }));
  }));
  self.clients.claim();
});

self.addEventListener('fetch', function (event) {
  var url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  // Revalidate with the server (ETag, usually a cheap 304) instead of trusting the browser's HTTP cache.
  // GitHub Pages sends max-age=600, so after a deploy the browser could otherwise mix a new page script
  // with an old shared util (e.g. "AccountSession.linksLabel is not a function").
  var fresh = new Request(event.request.url, { cache: 'no-cache', credentials: 'same-origin' });
  event.respondWith(fetch(fresh).then(function (response) {
    var copy = response.clone();
    caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
    return response;
  }).catch(function () {
    // Pages carry ?societyId=..., so match the cached page without its query string.
    return caches.match(event.request, { ignoreSearch: true });
  }));
});
