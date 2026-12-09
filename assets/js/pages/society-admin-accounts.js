/**
 * Accounts on admin/society-admin.html.
 *
 * - Players list: a link icon after the name of any player linked to an account (linkedHandle()).
 * - Edit Player modal: Link / Unlink / Invite controls beside the Player Name label, with the linked
 *   account's nickname. This is the only place invites are issued (captains and admins).
 *   Link (admins only) attaches any existing account, including the admin's own, to the player.
 * Account details (reset codes, roles, admin, disable) live on admin/accounts.html.
 *
 * Uses the account actions in golfapp-api. The username is shown as "Nickname".
 */
(function (global) {
  'use strict';

  var state = { societyId: '', players: [], invites: [], loaded: false, loading: null };
  var modalPlayerId = '';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtDate(v) {
    if (!v) return '';
    var d = new Date(v);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function isAdmin() {
    return typeof AccountSession !== 'undefined' && AccountSession.isAdmin();
  }

  function post(action, data) {
    return ApiClient.post(action, data || {}, state.societyId);
  }

  function flash(text, anchor) {
    if (global.BriefMessage) global.BriefMessage.show(text, anchor || document.body, { durationMs: 1400 });
  }

  function reportError(err, anchor) {
    var msg = (err && err.message) || 'Something went wrong';
    if (typeof global.showAlert === 'function') global.showAlert('error', msg);
    else flash(msg, anchor);
  }

  /* ---------- data ---------- */

  function load() {
    if (!state.societyId) return Promise.resolve();
    state.loading = post('listSocietyAccounts', {}).then(function (res) {
      state.players = res.players || [];
      state.invites = res.invites || [];
      state.loaded = true;
      // Players list shows a link icon for linked players.
      if (typeof global.renderPlayers === 'function' && global.players && global.players.length) global.renderPlayers();
      renderPlayerControls();
    });
    return state.loading;
  }

  function ensureLoaded() {
    if (state.loaded) return Promise.resolve();
    return state.loading || load();
  }

  function playerRow(playerId) {
    return state.players.filter(function (p) { return p.playerId === playerId; })[0] || null;
  }

  /** Nickname of the account linked to the player, or '' (used by renderPlayers). */
  function linkedHandle(playerId) {
    var p = playerRow(playerId);
    return p && p.account ? p.account.handle : '';
  }

  function pendingFor(playerId) {
    return state.invites.filter(function (i) { return i.purpose === 'invite' && i.playerId === playerId; })[0] || null;
  }

  function canUnlink(acc) {
    return !!acc && (isAdmin() || acc.role !== 'captain');
  }

  /* ---------- one-time code display ---------- */

  /**
   * The invite link: opens Register with the code filled in, or links an account that is already connected.
   * When the society has its own website (res.websiteUrl, player invites only), the link goes there instead.
   */
  function inviteLink(code, websiteUrl) {
    try {
      if (websiteUrl) return new URL('?invite=' + encodeURIComponent(code), websiteUrl).href;
      return new URL('../index.html?societyId=' + encodeURIComponent(state.societyId) +
        '&invite=' + encodeURIComponent(code), global.location.href).href;
    } catch (e) {
      return '';
    }
  }

  function codeHtml(res, playerName) {
    var societyName = (document.getElementById('societyName') || {}).textContent || state.societyId;
    var where = res.websiteUrl ? '' : ' on theGolfApp';
    var message = 'You\'re invited to join ' + societyName + where + '. Tap this link: ' + inviteLink(res.code, res.websiteUrl) +
      ' — new to the app? Choose a nickname and password. Already have an account? Connect with it.' +
      ' (Or enter invite code ' + res.code + ' under Connect → Register.)';
    return '<div class="accounts-code">' +
      '<p><strong>Invite for ' + esc(playerName) + '</strong> — shown once, expires ' + esc(fmtDate(res.expiresAt)) + '</p>' +
      '<p class="accounts-code__value">' + esc(res.code) + '</p>' +
      '<textarea readonly rows="4" class="accounts-code__message">' + esc(message) + '</textarea>' +
      '<button type="button" class="btn btn-small" data-act="copy">Copy message</button>' +
      '</div>';
  }

  function copyFrom(scope, btn) {
    var ta = scope.querySelector('.accounts-code__message');
    if (!ta) return;
    var done = function () { flash('Copied', btn); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ta.value).then(done, function () { ta.select(); });
    } else {
      ta.select();
      try { document.execCommand('copy'); done(); } catch (err) {}
    }
  }

  /* ---------- Edit Player modal ---------- */

  function controlsEl() {
    return document.getElementById('playerAccountControls');
  }

  function codeEl() {
    return document.getElementById('playerAccountCode');
  }

  /** Called when the player modal opens: playerId for Edit Player, '' for Add Player. */
  function showForPlayer(playerId) {
    modalPlayerId = playerId || '';
    var el = controlsEl();
    var code = codeEl();
    if (code) code.innerHTML = '';
    if (!el) return;
    el.hidden = !modalPlayerId;
    if (!modalPlayerId) {
      el.innerHTML = '';
      return;
    }
    if (!state.loaded) el.innerHTML = '<small class="player-account-muted">Checking account…</small>';
    ensureLoaded().then(renderPlayerControls, function (err) {
      el.innerHTML = '<small class="player-account-muted">' + esc(err.message || 'Accounts unavailable') + '</small>';
    });
  }

  function renderPlayerControls() {
    var el = controlsEl();
    if (!el || !modalPlayerId) return;
    var p = playerRow(modalPlayerId);
    if (!p) {
      el.innerHTML = '';
      return;
    }
    var acc = p.account;
    var html = '';
    if (acc) {
      if (canUnlink(acc)) html += '<button type="button" class="player-account-btn" data-pact="unlink">Unlink</button>';
      html += '<span class="player-account-nick" title="Linked account">' + esc(acc.handle) +
        (acc.role === 'captain' ? ' <span class="accounts-badge">Captain</span>' : '') + '</span>';
    } else {
      if (isAdmin()) html += '<button type="button" class="player-account-btn" data-pact="link">Link</button>';
      var inv = pendingFor(p.playerId);
      html += '<button type="button" class="player-account-btn player-account-btn--primary" data-pact="invite">' + (inv ? 'New invite' : 'Invite') + '</button>';
      if (inv) html += '<small class="player-account-muted">Invite pending until ' + esc(fmtDate(inv.expiresAt)) + '</small>';
    }
    el.innerHTML = html;
  }

  function confirmAsk(message, label) {
    return typeof global.showConfirmModal === 'function'
      ? global.showConfirmModal({ message: message, confirmLabel: label })
      : Promise.resolve(global.confirm(message));
  }

  function unlinkPlayer(playerId) {
    var p = playerRow(playerId);
    if (!p || !p.account) return Promise.resolve(false);
    return confirmAsk('Unlink ' + p.account.handle + ' from ' + p.playerName +
      '? Their account stays, but it will no longer be linked to this player.', 'Unlink')
      .then(function (yes) {
        if (!yes) return false;
        var mine = p.account.id === (AccountSession.account() || {}).id;
        return post('unlinkAccount', { accountId: p.account.id })
          .then(function () { return mine ? AccountSession.refresh() : null; })
          .then(load)
          .then(function () { return true; });
      });
  }

  function openLinkPicker(anchor) {
    var p = playerRow(modalPlayerId);
    if (!p) return Promise.resolve();
    var me = (AccountSession.account() || {}).id;
    return ApiClient.post('listAccounts', {}).then(function (res) {
      var linkedHere = {};
      (res.accounts || []).forEach(function (a) {
        (a.societies || []).forEach(function (m) {
          if (m.societyId === state.societyId) linkedHere[a.id] = true;
        });
      });
      var choices = (res.accounts || []).filter(function (a) { return !linkedHere[a.id] && !a.disabled; });
      choices.sort(function (a, b) {
        if (a.id === me) return -1;
        if (b.id === me) return 1;
        return a.handle.localeCompare(b.handle);
      });
      if (!choices.length) {
        flash('Every account is already linked in this society', anchor);
        return;
      }
      var options = choices.map(function (a) {
        // Nickname, then the player's name (one society) or "Multiple Societies".
        var socs = a.societies || [];
        return '<option value="' + esc(a.id) + '">' + esc(a.handle) + (a.id === me ? ' (you)' : '') +
          (socs.length ? ' — ' + esc(AccountSession.linksLabel(socs)) : '') + '</option>';
      }).join('');
      AccountSession.openDialog({
        title: 'Link ' + p.playerName,
        body:
          '<p class="account-dialog__hint">Link an existing account to this player. Use this to join a society yourself, or to attach someone who has already registered elsewhere.</p>' +
          '<label class="account-dialog__label">Account (nickname)<select class="account-dialog__input" name="accountId">' + options + '</select></label>',
        submitLabel: 'Link',
        onSubmit: function (form) {
          var accountId = form.elements.accountId.value;
          return post('linkAccount', { accountId: accountId, playerId: p.playerId })
            .then(function (r) {
              AccountSession.closeDialog();
              flash('Linked ' + r.handle, controlsEl());
              // Linking yourself changes your own memberships: refresh the session summary.
              if (accountId === me) return AccountSession.refresh();
            })
            .then(load);
        }
      });
    });
  }

  function onModalClick(e) {
    var btn = e.target.closest ? e.target.closest('[data-pact], [data-act="copy"]') : null;
    if (!btn) return;
    var code = codeEl();
    if (btn.getAttribute('data-act') === 'copy') return copyFrom(code, btn);
    var act = btn.getAttribute('data-pact');
    var p = playerRow(modalPlayerId);
    if (!p) return;
    var run = null;
    if (act === 'invite') {
      run = post('issueInvite', { purpose: 'invite', playerId: p.playerId, role: 'player' })
        .then(function (res) {
          return load().then(function () {
            if (code) code.innerHTML = codeHtml(res, p.playerName);
          });
        });
    } else if (act === 'link') {
      run = openLinkPicker(btn);
    } else if (act === 'unlink') {
      run = unlinkPlayer(p.playerId).then(function (done) {
        if (done) flash('Unlinked', controlsEl());
      });
    }
    if (!run) return;
    btn.disabled = true;
    run.catch(function (err) { reportError(err, btn); }).then(function () { btn.disabled = false; });
  }

  function init(societyId) {
    state.societyId = societyId;
    var modal = document.getElementById('playerModal');
    if (modal && !modal._accountsBound) {
      modal.addEventListener('click', onModalClick);
      modal._accountsBound = true;
    }
    load().catch(function (err) { console.warn('Accounts not loaded:', err); });
  }

  global.SocietyAdminAccounts = { init: init, load: load, showForPlayer: showForPlayer, linkedHandle: linkedHandle };
})(typeof window !== 'undefined' ? window : this);
