/**
 * Installable app (Edison-style PWA) support.
 * Load in <head> on every production page, after the manifest link.
 *
 * 1. Registers the root sw.js (path resolved from this script, so it works from admin/ too).
 * 2. When the installed app opens at its start URL (index.html, no society in the URL),
 *    redirects to the last society that loaded successfully (saved by AppConfig).
 *    Only happens in standalone display mode, so the normal browser behaviour is unchanged.
 */
(function () {
  var LAST_SOCIETY_KEY = 'thegolfapp_last_society';
  var script = document.currentScript;
  if (!script || !script.src) return;

  // This file lives at <root>/assets/js/utils/pwa.js
  var root = new URL('../../../', script.src);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register(new URL('sw.js', root).href).catch(function () {});
  }

  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;
  if (!standalone) return;

  var path = location.pathname;
  var isStartPage = path === root.pathname || path === new URL('index.html', root).pathname;
  if (!isStartPage) return;

  var params = new URLSearchParams(location.search || '');
  if (params.get('societyId') || params.get('sociietyId')) return;

  var last = null;
  try { last = localStorage.getItem(LAST_SOCIETY_KEY); } catch (e) {}
  if (!last) return;

  params.set('societyId', last);
  location.replace(new URL('index.html', root).pathname + '?' + params.toString() + location.hash);
})();
