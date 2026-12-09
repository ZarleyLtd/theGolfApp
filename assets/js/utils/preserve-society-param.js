/**
 * Preserve ?societyId=xxx when navigating between app pages.
 * Rewrites internal nav/footer links to include the current societyId so it stays in the URL.
 * On admin pages (admin/*.html) with no society in the URL, the header's society links use the last
 * society opened on this device, or are hidden (body.nav-no-society) when there is none.
 */
(function() {
  var inAdmin = /\/admin\/[^/]*$/.test(window.location.pathname || '');
  /** Match requireSociety / AppConfig.init: query param, then path segment, then AppConfig after sync init. */
  var sid = (function() {
    if (typeof AppConfig !== 'undefined') {
      var fromQuery = AppConfig.parseSocietyIdFromQuery && AppConfig.parseSocietyIdFromQuery();
      if (fromQuery) return fromQuery;
      var fromPath = AppConfig.parseSocietyIdFromPath && AppConfig.parseSocietyIdFromPath();
      if (fromPath) return fromPath;
      if (AppConfig.getSocietyId && AppConfig.getSocietyId()) return AppConfig.getSocietyId();
    }
    var p = new URLSearchParams(window.location.search || '');
    var fromUrl = p.get('societyId') || p.get('sociietyId');
    if (fromUrl || !inAdmin) return fromUrl;
    // Admin pages often have no society in the URL: use the last society opened on this device.
    try {
      var key = (typeof AppConfig !== 'undefined' && AppConfig.lastSocietyKey) || 'thegolfapp_last_society';
      return String(localStorage.getItem(key) || '').trim();
    } catch (e) {
      return '';
    }
  })();
  if (!sid) {
    // An admin page with no society to go back to: hide the society links (li.nav-society) in the header.
    if (inAdmin) {
      var hide = function() { document.body.classList.add('nav-no-society'); };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hide);
      else hide();
    }
    return;
  }

  var appPages = [
    'index.html',
    'outings.html',
    'scorecard.html',
    'scorecard-sidescroll.html',
    'group-score.html',
    'leaderboard.html',
    'all-results.html',
    'handicap-history.html',
    'feedback.html'
  ];

  function run() {
    document.querySelectorAll('a[href]').forEach(function(a) {
      var href = a.getAttribute('href');
      if (!href || href.indexOf('http') === 0 || href.indexOf('//') === 0 || href === '#' || href.charAt(0) === '?') return;
      var path = href.split('?')[0];
      var filename = path.replace(/^.*\//, '');
      if (appPages.indexOf(filename) === -1) return;
      try {
        var url = new URL(href, window.location.href);
        url.searchParams.set('societyId', sid);
        // Keep the folder (admin/feedback.html): only the query changes.
        a.setAttribute('href', path + (url.search ? url.search : ''));
      } catch (e) {}
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
})();
