/**
 * Season picker for the outings, leaderboard and all-results pages.
 *
 * Pages ask the API for a season straight away with SeasonPicker.param(fallback): `?season=YYYY` from the URL, or the
 * page's default ('current' = the schedule, 'results' = the latest season with scores). The API works seasons out
 * (golfapp-api season.ts); the browser never does.
 *
 * SeasonPicker.mount(el, fallback) then fills `el` with a "Season" select. It stays hidden while the society has only
 * one season. Picking a season reloads the page with ?season=YYYY (other query params, e.g. societyId, are kept).
 */
var SeasonPicker = {
  /**
   * @param {'current'|'results'} fallback
   * @returns {string} a year, or `fallback`
   */
  param: function(fallback) {
    var v = new URLSearchParams(window.location.search || '').get('season') || '';
    return /^\d{4}$/.test(v) ? v : fallback;
  },

  /**
   * @param {HTMLElement|null} el — container, hidden until there are two or more seasons
   * @param {'current'|'results'} fallback — the page's default season
   * @returns {Promise<Object|null>} the getSeasons response, or null if it failed
   */
  mount: async function(el, fallback) {
    if (!el) return null;
    var res;
    try {
      res = await ApiClient.get({ action: 'getSeasons' });
    } catch (e) {
      console.warn('SeasonPicker: getSeasons failed', e);
      el.hidden = true;
      return null;
    }
    var seasons = (res && res.seasons) || [];
    if (seasons.length < 2) {
      el.hidden = true;
      return res;
    }

    var p = this.param(fallback);
    var def = res[fallback] || res.current || seasons[0];
    var selected = /^\d{4}$/.test(p) ? parseInt(p, 10) : def.seasonYear;

    el.innerHTML = '';
    el.className = (el.className ? el.className + ' ' : '') + 'season-picker';
    var label = document.createElement('label');
    label.textContent = 'Season ';
    label.style.cssText = 'font-weight: 600; display: inline-flex; align-items: center; gap: 0.5em;';
    var select = document.createElement('select');
    select.setAttribute('aria-label', 'Season');
    select.style.cssText = 'font-size: 1em; padding: 0.3em 0.5em; border-radius: 6px;';
    seasons.forEach(function(s) {
      var opt = new Option(s.seasonLabel || String(s.seasonYear), String(s.seasonYear));
      if (s.seasonYear === selected) opt.selected = true;
      select.add(opt);
    });
    if (!seasons.some(function(s) { return s.seasonYear === selected; })) {
      // A ?season= with no outings: show it, so the page's empty result makes sense.
      var none = new Option(String(selected), String(selected));
      none.selected = true;
      select.add(none, 0);
    }
    select.addEventListener('change', function() {
      var url = new URL(window.location.href);
      if (parseInt(select.value, 10) === def.seasonYear) url.searchParams.delete('season');
      else url.searchParams.set('season', select.value);
      window.location.assign(url.toString());
    });
    label.appendChild(select);
    el.appendChild(label);
    el.style.cssText = 'text-align: center; margin: 0.5em 0 1em;';
    el.hidden = false;
    return res;
  }
};

if (typeof window !== 'undefined') {
  window.SeasonPicker = SeasonPicker;
}
