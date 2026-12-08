/**
 * Connect-style user accounts (cursor-sites-shared/account/USER_ACCOUNT.md).
 *
 * - Guests can view everything and enter scores; Connect (nickname + password) adds identity.
 * - Roles: admin (global), captain or player (per society). One account links to one player
 *   in any number of societies; the account menu switches between them.
 * - Session token + account summary live in localStorage and are re-checked with whoAmI.
 * - Fires `golfapp-account-change` on window whenever the session changes.
 *
 * UI wording: the username is called "Nickname" (API field `handle`).
 * Load after app-config.js and api-client.js; brief-message.js is optional.
 */
(function (global) {
  'use strict';

  var TOKEN_KEY = 'golfapp_session_token';
  var ACCOUNT_KEY = 'golfapp_session_account';
  var CHECKED_KEY = 'golfapp_session_checked_at';
  var EVENT_NAME = 'golfapp-account-change';
  var RECHECK_MS = 5 * 60 * 1000;

  var dialog = null;
  var onKeyDown = null;
  var readyPromise = null;

  /* ---------- storage ---------- */

  function token() {
    try {
      return global.localStorage.getItem(TOKEN_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function account() {
    try {
      var raw = global.localStorage.getItem(ACCOUNT_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      return parsed && parsed.id && parsed.handle ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function isSignedIn() {
    return !!(token() && account());
  }

  function dispatchChange() {
    refreshChrome();
    try {
      global.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { account: account() } }));
    } catch (e) {}
  }

  function store(newToken, acc) {
    try {
      if (newToken) global.localStorage.setItem(TOKEN_KEY, newToken);
      global.localStorage.setItem(ACCOUNT_KEY, JSON.stringify(acc));
      global.sessionStorage.setItem(CHECKED_KEY, String(Date.now()));
    } catch (e) {}
    dispatchChange();
  }

  function clearLocal() {
    try {
      global.localStorage.removeItem(TOKEN_KEY);
      global.localStorage.removeItem(ACCOUNT_KEY);
      global.sessionStorage.removeItem(CHECKED_KEY);
    } catch (e) {}
  }

  /** The server says the session is gone (expired, reset, disabled). */
  function expire() {
    var had = isSignedIn();
    clearLocal();
    if (had) dispatchChange();
  }

  /* ---------- roles ---------- */

  function currentSocietyId() {
    var sid = '';
    if (typeof AppConfig !== 'undefined') {
      sid = (AppConfig.getSocietyId && AppConfig.getSocietyId()) ||
        (AppConfig.parseSocietyIdFromPath && AppConfig.parseSocietyIdFromPath()) ||
        (AppConfig.parseSocietyIdFromQuery && AppConfig.parseSocietyIdFromQuery()) || '';
    }
    return String(sid || '').trim().toLowerCase();
  }

  function isAdmin() {
    var acc = isSignedIn() ? account() : null;
    return !!(acc && acc.isAdmin);
  }

  function membership(societyId) {
    var acc = isSignedIn() ? account() : null;
    var sid = String(societyId || currentSocietyId()).toLowerCase();
    if (!acc || !sid || !acc.societies) return null;
    for (var i = 0; i < acc.societies.length; i++) {
      if (String(acc.societies[i].societyId).toLowerCase() === sid) return acc.societies[i];
    }
    return null;
  }

  /** Captain of the society, or an admin (admins can manage every society). */
  function isCaptainOf(societyId) {
    if (isAdmin()) return true;
    var m = membership(societyId);
    return !!(m && m.role === 'captain');
  }

  /** Captains of the society and admins see leaderboards the society has blurred. */
  function canSeeHiddenResults(societyId) {
    return isCaptainOf(societyId);
  }

  /** The signed-in user's linked player in the society, or null. */
  function playerFor(societyId) {
    var m = membership(societyId);
    return m ? { playerId: m.playerId, playerName: m.playerName } : null;
  }

  /**
   * Short label for an account's society links (listAccounts shape): the player's name when there is
   * one link, "Multiple Societies" for more, "No society" for none.
   */
  function linksLabel(societies) {
    var socs = societies || [];
    if (!socs.length) return 'No society';
    if (socs.length > 1) return 'Multiple Societies';
    return socs[0].playerName || socs[0].playerId || '';
  }

  /* ---------- server calls ---------- */

  function post(action, data) {
    return ApiClient.post(action, data || {}, currentSocietyId() || undefined);
  }

  /** Re-check the stored session (at most every few minutes per tab). Resolves when known. */
  function ready() {
    if (readyPromise) return readyPromise;
    if (!token()) {
      readyPromise = Promise.resolve(null);
      return readyPromise;
    }
    var last = 0;
    try {
      last = parseInt(global.sessionStorage.getItem(CHECKED_KEY) || '0', 10) || 0;
    } catch (e) {}
    if (account() && Date.now() - last < RECHECK_MS) {
      readyPromise = Promise.resolve(account());
      return readyPromise;
    }
    readyPromise = post('whoAmI', {})
      .then(function (res) {
        store(null, res.account);
        return res.account;
      })
      .catch(function (err) {
        // Only drop the session when the server rejected it; keep it through network errors.
        if (err && (err.code === 'AUTH_REQUIRED' || err.code === 'FORBIDDEN')) expire();
        return account();
      });
    return readyPromise;
  }

  /** Re-read the account from the server now (e.g. after its society links changed). */
  function refresh() {
    readyPromise = null;
    try {
      global.sessionStorage.removeItem(CHECKED_KEY);
    } catch (e) {}
    return ready();
  }

  function signOut() {
    var t = token();
    clearLocal();
    dispatchChange();
    if (t) {
      var body = new URLSearchParams();
      body.append('data', JSON.stringify({ action: 'signOut', sessionToken: t, data: {} }));
      try {
        fetch(AppConfig.apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString()
        }).catch(function () {});
      } catch (e) {}
    }
  }

  /* ---------- paths ---------- */

  function rootPath() {
    return /\/admin\/[^/]*$/.test(global.location.pathname || '') ? '../' : '';
  }

  var PUBLIC_PAGES = ['index.html', 'outings.html', 'scorecard.html', 'scorecard-sidescroll.html', 'group-score.html',
    'leaderboard.html', 'all-results.html', 'handicap-history.html'];

  function societyUrl(page, societyId) {
    return rootPath() + page + '?societyId=' + encodeURIComponent(societyId);
  }

  /** URL of the current page for another society (falls back to Home). */
  function switchUrl(societyId) {
    var path = global.location.pathname || '';
    var file = path.replace(/^.*\//, '') || 'index.html';
    if (rootPath()) {
      if (file === 'society-admin.html' && isCaptainOf(societyId)) {
        return 'society-admin.html?societyId=' + encodeURIComponent(societyId);
      }
      return societyUrl('index.html', societyId);
    }
    var fromPath = typeof AppConfig !== 'undefined' && AppConfig.parseSocietyIdFromPath && AppConfig.parseSocietyIdFromPath();
    if (fromPath) {
      return path.replace('/' + fromPath + '/', '/' + encodeURIComponent(societyId) + '/').replace(/\/[^/]*$/, '/index.html');
    }
    return (PUBLIC_PAGES.indexOf(file) !== -1 ? file : 'index.html') + '?societyId=' + encodeURIComponent(societyId);
  }

  function lastSocietyId() {
    var key = (typeof AppConfig !== 'undefined' && AppConfig.lastSocietyKey) || 'thegolfapp_last_society';
    try {
      return String(global.localStorage.getItem(key) || '').trim();
    } catch (e) {
      return '';
    }
  }

  /**
   * After an admin connects on a public page with no valid society, and no society has been
   * opened on this device before, open Manage Societies so they can pick one.
   * Admin pages are left alone (their gate reloads them). Returns true when navigating away.
   */
  function openSocietiesIfNoSociety(acc) {
    if (!acc || !acc.isAdmin || rootPath()) return false;
    var pageHasSociety = !!currentSocietyId() && !document.body.classList.contains('society-invalid');
    if (pageHasSociety || lastSocietyId()) return false;
    global.location.href = 'admin/societies.html';
    return true;
  }

  /* ---------- dialogs ---------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function brief(text, anchor) {
    if (global.BriefMessage && typeof global.BriefMessage.show === 'function') {
      global.BriefMessage.show(text, anchor || document.body, { durationMs: 1400 });
    }
  }

  function closeMobileNav() {
    var toggle = document.querySelector('.navbar__toggle.is-active');
    if (toggle) toggle.click();
  }

  function closeDialog() {
    if (onKeyDown) {
      document.removeEventListener('keydown', onKeyDown);
      onKeyDown = null;
    }
    if (dialog && dialog.parentNode) dialog.parentNode.removeChild(dialog);
    dialog = null;
  }

  /**
   * Open a modal card. opts: { title, headerAside (html, right of the title), body (html), submitLabel,
   *   onSubmit(form, btn) -> Promise, footer (html), className (extra class on the card) }
   */
  function openDialog(opts) {
    closeDialog();
    closeMobileNav();
    dialog = document.createElement('div');
    dialog.className = 'account-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'account-dialog-title');
    dialog.innerHTML =
      '<form class="account-dialog__card' + (opts.className ? ' ' + esc(opts.className) : '') + '" novalidate>' +
      '<div class="account-dialog__head">' +
      '<p id="account-dialog-title" class="account-dialog__title">' + esc(opts.title) + '</p>' +
      (opts.headerAside ? '<div class="account-dialog__aside">' + opts.headerAside + '</div>' : '') +
      '</div>' +
      '<div class="account-dialog__body">' + (opts.body || '') + '</div>' +
      '<p class="account-dialog__error" role="alert" hidden></p>' +
      '<div class="account-dialog__actions">' +
      '<button type="button" class="account-dialog__cancel">' + (opts.submitLabel ? 'Cancel' : 'Close') + '</button>' +
      (opts.submitLabel ? '<button type="submit" class="account-dialog__submit">' + esc(opts.submitLabel) + '</button>' : '') +
      '</div>' +
      (opts.footer ? '<div class="account-dialog__footer">' + opts.footer + '</div>' : '') +
      '</form>';
    document.body.appendChild(dialog);
    var form = dialog.querySelector('form');
    var submitBtn = dialog.querySelector('.account-dialog__submit');
    dialog.querySelector('.account-dialog__cancel').addEventListener('click', closeDialog);
    dialog.addEventListener('mousedown', function (ev) {
      if (ev.target === dialog) closeDialog();
    });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!opts.onSubmit || !submitBtn || submitBtn.disabled) return;
      showError('');
      submitBtn.disabled = true;
      Promise.resolve()
        .then(function () { return opts.onSubmit(form, submitBtn); })
        .catch(function (err) { showError(err && err.message ? err.message : String(err)); })
        .then(function () { if (submitBtn) submitBtn.disabled = false; });
    });
    onKeyDown = function (ev) {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeDialog();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    setTimeout(function () {
      var first = form.querySelector('input');
      if (first) first.focus();
    }, 0);
    return form;
  }

  function showError(msg) {
    var el = dialog && dialog.querySelector('.account-dialog__error');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function field(name, label, type, autocomplete, extra) {
    return '<label class="account-dialog__label">' + esc(label) +
      '<input class="account-dialog__input" name="' + name + '" type="' + type + '" autocomplete="' + autocomplete + '"' +
      ' autocapitalize="off" spellcheck="false"' + (extra || '') + ' /></label>';
  }

  function val(form, name) {
    var el = form.elements[name];
    return el ? String(el.value || '').trim() : '';
  }

  function wireLinks(form) {
    form.querySelectorAll('[data-account-open]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        var which = a.getAttribute('data-account-open');
        if (which === 'connect') openConnect();
        else if (which === 'register') openRegister();
        else if (which === 'reset') openReset();
      });
    });
  }

  function openConnect() {
    var form = openDialog({
      title: 'Connect',
      body:
        field('handle', 'Nickname', 'text', 'username', ' maxlength="20"') +
        field('password', 'Password', 'password', 'current-password', ' maxlength="72"'),
      headerAside: '<a href="#" data-account-open="register">Or Register new user</a>',
      submitLabel: 'Connect',
      footer: '<a href="#" data-account-open="reset">Forgot password?</a>',
      onSubmit: function (f, btn) {
        return post('connectAccount', { handle: val(f, 'handle'), password: f.elements.password.value })
          .then(function (res) {
            store(res.sessionToken, res.account);
            closeDialog();
            if (openSocietiesIfNoSociety(res.account)) return;
            brief('Connected as ' + res.account.handle, document.querySelector('.js-account-chip'));
          });
      }
    });
    wireLinks(form);
  }

  function describeInvite(inv) {
    if (!inv) return '';
    var parts = [];
    if (inv.playerName) parts.push('For <strong>' + esc(inv.playerName) + '</strong>');
    if (inv.societyName) parts.push('in ' + esc(inv.societyName));
    if (inv.role === 'captain') parts.push('as Captain');
    var text = parts.join(' ');
    if (inv.makeAdmin) text += (text ? ', with ' : 'Gives ') + 'admin access';
    return text + '.';
  }

  function wireInvitePreview(form) {
    var input = form.elements.inviteCode;
    var out = form.querySelector('.account-dialog__invite');
    var lastCode = '';
    function preview() {
      var code = String(input.value || '').trim();
      if (!code || code === lastCode) return;
      lastCode = code;
      out.textContent = 'Checking code…';
      post('previewInvite', { inviteCode: code })
        .then(function (res) { out.innerHTML = describeInvite(res.invite); })
        .catch(function (err) { out.textContent = err.message || 'Invite code not recognised'; });
    }
    input.addEventListener('blur', preview);
    input.addEventListener('input', function () {
      if (String(input.value || '').replace(/[\s-]/g, '').length >= 8) preview();
    });
  }

  function openRegister() {
    var form = openDialog({
      title: 'Register',
      body:
        '<p class="account-dialog__hint">Your captain gives you a one-time invite code for your player.</p>' +
        field('inviteCode', 'Invite code', 'text', 'off', ' maxlength="12"') +
        '<p class="account-dialog__invite" aria-live="polite"></p>' +
        field('handle', 'Choose a nickname', 'text', 'username', ' maxlength="20"') +
        '<p class="account-dialog__hint">3 to 20 letters or digits, no spaces. Others will see it.</p>' +
        field('password', 'Choose a password', 'password', 'new-password', ' maxlength="72"') +
        '<p class="account-dialog__hint">At least 8 characters.</p>',
      submitLabel: 'Register',
      footer: '<a href="#" data-account-open="connect">Already registered? Connect</a>',
      onSubmit: function (f) {
        return post('registerAccount', {
          inviteCode: val(f, 'inviteCode'),
          handle: val(f, 'handle'),
          password: f.elements.password.value
        }).then(function (res) {
          store(res.sessionToken, res.account);
          closeDialog();
          if (openSocietiesIfNoSociety(res.account)) return;
          brief('Welcome, ' + res.account.handle, document.querySelector('.js-account-chip'));
        });
      }
    });
    wireInvitePreview(form);
    wireLinks(form);
  }

  function openReset() {
    var form = openDialog({
      title: 'Reset password',
      body:
        '<p class="account-dialog__hint">Ask your captain for a one-time reset code.</p>' +
        field('handle', 'Nickname', 'text', 'username', ' maxlength="20"') +
        field('resetCode', 'Reset code', 'text', 'off', ' maxlength="12"') +
        field('newPassword', 'New password', 'password', 'new-password', ' maxlength="72"'),
      submitLabel: 'Reset',
      footer: '<a href="#" data-account-open="connect">Back to Connect</a>',
      onSubmit: function (f) {
        var handle = val(f, 'handle');
        var pw = f.elements.newPassword.value;
        return post('resetPassword', { handle: handle, resetCode: val(f, 'resetCode'), newPassword: pw })
          .then(function () { return post('connectAccount', { handle: handle, password: pw }); })
          .then(function (res) {
            store(res.sessionToken, res.account);
            closeDialog();
            if (openSocietiesIfNoSociety(res.account)) return;
            brief('Password changed', document.querySelector('.js-account-chip'));
          });
      }
    });
    wireLinks(form);
  }

  function openAddSociety() {
    var acc = account();
    var form = openDialog({
      title: (acc && acc.societies && acc.societies.length) ? 'Add another society' : 'Add a society',
      body:
        '<p class="account-dialog__hint">Enter the invite code from that society\'s captain to link your account to your player there.</p>' +
        field('inviteCode', 'Invite code', 'text', 'off', ' maxlength="12"') +
        '<p class="account-dialog__invite" aria-live="polite"></p>',
      submitLabel: 'Add',
      onSubmit: function (f) {
        return post('redeemInvite', { inviteCode: val(f, 'inviteCode') }).then(function (res) {
          store(null, res.account);
          closeDialog();
          brief('Society added', document.querySelector('.js-account-chip'));
        });
      }
    });
    wireInvitePreview(form);
  }

  function roleLabel(m) {
    return m.role === 'captain' ? 'Captain' : 'Player';
  }

  function openAccountMenu() {
    var acc = account();
    if (!acc) return openConnect();
    var sid = currentSocietyId();
    var root = rootPath();
    var items = '';
    (acc.societies || []).forEach(function (m) {
      var current = String(m.societyId).toLowerCase() === sid;
      var who = esc(m.playerName || m.playerId) + ' · ' + roleLabel(m);
      items += current
        ? '<li class="account-menu__society is-current"><span>' + esc(m.societyName) + '</span><small>' + who + ' · current</small></li>'
        : '<li class="account-menu__society"><a href="' + esc(switchUrl(m.societyId)) + '">' + esc(m.societyName) + '</a><small>' + who + '</small></li>';
    });
    var html = '';
    if (items) {
      html += '<p class="account-menu__heading">' + ((acc.societies.length > 1) ? 'Switch society' : 'Your society') + '</p>' +
        '<ul class="account-menu__list">' + items + '</ul>';
    } else {
      html += '<p class="account-dialog__hint">Your account is not linked to a player yet.</p>';
    }
    html += '<ul class="account-menu__actions">';
    if (sid && isCaptainOf(sid)) {
      html += '<li><a href="' + root + 'admin/society-admin.html?societyId=' + encodeURIComponent(sid) + '">Manage society</a></li>';
    }
    var addLabel = (acc.societies && acc.societies.length) ? 'Add another society' : 'Add a society';
    html += '<li><a href="#" class="js-account-add-society">' + addLabel + ' (invite code)</a></li>';
    html += '</ul>';
    if (acc.isAdmin) {
      html += '<p class="account-menu__heading">Admin</p><ul class="account-menu__actions">' +
        '<li><a href="' + root + 'admin/societies.html">Manage societies</a></li>' +
        '<li><a href="' + root + 'admin/courses.html">Courses</a></li>' +
        '<li><a href="' + root + 'admin/settings.html">Settings</a></li>' +
        '<li><a href="' + root + 'admin/accounts.html">Accounts</a></li>' +
        '<li><a href="' + root + 'admin/feedback.html' + (sid ? '?societyId=' + encodeURIComponent(sid) : '') + '">Feedback reports</a></li>' +
        '</ul>';
    }
    html += '<ul class="account-menu__actions"><li><a href="#" class="js-account-sign-out">Sign out</a></li></ul>';
    var form = openDialog({ title: 'Connected as ' + acc.handle, body: html });
    form.classList.add('account-menu');
    form.querySelector('.js-account-add-society').addEventListener('click', function (e) {
      e.preventDefault();
      openAddSociety();
    });
    form.querySelector('.js-account-sign-out').addEventListener('click', function (e) {
      e.preventDefault();
      closeDialog();
      signOut();
      brief('Signed out', document.querySelector('.js-account-chip'));
    });
  }

  /* ---------- chrome ---------- */

  function refreshChrome() {
    var acc = isSignedIn() ? account() : null;
    var els = document.querySelectorAll('.js-account-chip');
    for (var i = 0; i < els.length; i++) {
      els[i].textContent = acc ? acc.handle : 'Connect';
      els[i].classList.toggle('is-signed-in', !!acc);
      els[i].setAttribute('aria-label', acc ? 'Account: ' + acc.handle : 'Connect');
    }
    if (document.body) {
      document.body.classList.toggle('account-signed-in', !!acc);
      document.body.classList.toggle('account-admin', !!(acc && acc.isAdmin));
      document.body.classList.toggle('account-captain', !!(acc && isCaptainOf(currentSocietyId())));
    }
  }

  function onChipClick(e) {
    var chip = e.target && e.target.closest ? e.target.closest('.js-account-chip') : null;
    if (!chip) return;
    e.preventDefault();
    if (isSignedIn()) openAccountMenu();
    else openConnect();
  }

  /**
   * Restrict a page to admins, captains, or any connected account. Hides `content` and shows a
   * Connect prompt until the signed-in account qualifies; reloads the page when it does.
   * opts: { role: 'admin' | 'captain' | 'connected', societyId, content: Element|selector }
   * Resolves true when allowed.
   */
  function gatePage(opts) {
    var content = typeof opts.content === 'string' ? document.querySelector(opts.content) : opts.content;
    function allowed() {
      if (opts.role === 'connected') return isSignedIn();
      return opts.role === 'admin' ? isAdmin() : isCaptainOf(opts.societyId);
    }
    return ready().then(function () {
      if (allowed()) return true;
      if (content) {
        content.hidden = true;
        content.style.display = 'none'; // requireSociety sets an inline display that beats [hidden]
      }
      document.body.classList.add('account-gated');
      var box = document.createElement('div');
      box.className = 'account-gate';
      var who = opts.role === 'admin' ? 'an admin'
        : opts.role === 'connected' ? 'connected players'
        : 'a captain of this society (or an admin)';
      box.innerHTML =
        '<h2>Connect to continue</h2>' +
        '<p>This page is only for ' + who + '.' +
        (isSignedIn() ? ' You are connected as <strong>' + esc(account().handle) + '</strong>, which does not have access.' : '') +
        '</p><p><button type="button" class="account-gate__btn js-account-chip">' + (isSignedIn() ? esc(account().handle) : 'Connect') + '</button></p>';
      if (content && content.parentNode) content.parentNode.insertBefore(box, content);
      else document.body.appendChild(box);
      global.addEventListener(EVENT_NAME, function () {
        if (allowed()) global.location.reload();
      });
      return false;
    });
  }

  function init() {
    refreshChrome();
    document.addEventListener('click', onChipClick);
    ready();
  }

  global.AccountSession = {
    EVENT_NAME: EVENT_NAME,
    token: token,
    account: account,
    isSignedIn: isSignedIn,
    isAdmin: isAdmin,
    isCaptainOf: isCaptainOf,
    canSeeHiddenResults: canSeeHiddenResults,
    membership: membership,
    playerFor: playerFor,
    linksLabel: linksLabel,
    ready: ready,
    refresh: refresh,
    expire: expire,
    signOut: signOut,
    gatePage: gatePage,
    openConnect: openConnect,
    openRegister: openRegister,
    openAccountMenu: openAccountMenu,
    /** Shared modal card for page modules: { title, body, submitLabel, onSubmit(form) -> Promise }. */
    openDialog: openDialog,
    closeDialog: closeDialog,
    escapeHtml: esc
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
