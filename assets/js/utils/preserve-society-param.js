/**
 * Preserve ?societyId=xxx when navigating between app pages.
 * Rewrites internal nav/footer links to include the current societyId so it stays in the URL.
 */
(function() {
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
    return p.get('societyId') || p.get('sociietyId');
  })();
  if (!sid) return;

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
