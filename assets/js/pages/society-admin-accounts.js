/**
 * Accounts for admin/society-admin.html.
 *
 * - Edit Player modal: Link / Unlink / Invite controls next to the Player Name label, with the linked
 *   account's nickname. This is the only place invites are issued (captains and admins).
 *   Link (admins only) attaches any existing account, including the admin's own, to the player.
 * - Accounts tab: which players have accounts, pending codes, reset codes, unlink and (admins) roles.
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

  function container() {
    return document.getElementById('accounts-container');
  }

  function post(action, data) {
    return ApiClient.post(action, data || {}, state.societyId);
  }

  function flash(text, anchor) {
    if (global.BriefMessage) global.BriefMessage.show(text, anchor || container(), { durationMs: 1400 });
  }

  function reportError(err, anchor) {
    var msg = (err && err.message) || 'Something went wrong';
    if (typeof global.showAlert === 'function') global.showAlert('error', msg);
    else flash(msg, anchor);
  }

  /* ---------- data ---------- */

  function load() {
    if (!state.societyId) return Promise.resolve();
    var el = container();
    if (el && !state.loaded) el.innerHTML = '<div class="loading">Loading accounts...</div>';
    state.loading = post('listSocietyAccounts', {})
      .then(function (res) {
        state.players = res.players || [];
        state.invites = res.invites || [];
        state.loaded = true;
        render();
        renderPlayerControls();
      })
      .catch(function (err) {
        if (el) el.innerHTML = '<div class="empty-state">' + esc(err.message || 'Could not load accounts') + '</div>';
        throw err;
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

  function pendingFor(playerId) {
    return state.invites.filter(function (i) { return i.purpose === 'invite' && i.playerId === playerId; })[0] || null;
  }

  function pendingResetFor(handle) {
    return state.invites.filter(function (i) { return i.purpose === 'reset' && i.handle === handle; })[0] || null;
  }

  function canUnlink(acc) {
    return !!acc && (isAdmin() || acc.role !== 'captain');
  }

  /* ---------- one-time code display ---------- */

  function siteLink() {
    try {
      return new URL('../index.html?societyId=' + encodeURIComponent(state.societyId), global.location.href).href;
    } catch (e) {
      return '';
    }
  }

  function codeHtml(res, playerName) {
    var societyName = (document.getElementById('societyName') || {}).textContent || state.societyId;
    var message = res.purpose === 'reset'
      ? 'Your theGolfApp password reset code is ' + res.code + ' (nickname: ' + res.handle +
        '). Open ' + siteLink() + ', tap Connect → Forgot password, and enter it within 24 hours.'
      : 'Your theGolfApp invite code for ' + societyName + ' is ' + res.code +
        '. Open ' + siteLink() + ', tap Connect → Register, and choose a nickname and password.' +
        ' Already registered? Tap your nickname → Add a society instead.';
    var title = res.purpose === 'reset' ? 'Reset code for ' + esc(res.handle) : 'Invite for ' + esc(playerName);
    return '<div class="accounts-code">' +
      '<p><strong>' + title + '</strong> — shown once, expires ' + esc(fmtDate(res.expiresAt)) + '</p>' +
      '<p class="accounts-code__value">' + esc(res.code) + '</p>' +
      '<textarea readonly rows="3" class="accounts-code__message">' + esc(message) + '</textarea>' +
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

  /* ---------- Accounts tab ---------- */

  function render() {
    var el = container();
    if (!el) return;
    if (!state.players.length) {
      el.innerHTML = '<div class="empty-state">Add players first, then invite them from Edit Player.</div>';
      return;
    }
    var linked = state.players.filter(function (p) { return p.account; }).length;
    var html = '<p class="accounts-summary">' + linked + ' of ' + state.players.length +
      ' players have registered. To invite or link a player, open them on the <strong>Players</strong> tab.</p>';
    html += '<div id="accounts-code-box"></div>';
    html += '<table class="accounts-table"><thead><tr><th>Player</th><th>Account</th><th></th></tr></thead><tbody>';
    state.players.forEach(function (p) {
      var acc = p.account;
      var status = '';
      var actions = '';
      if (acc) {
        status = '<strong>' + esc(acc.handle) + '</strong>' +
          (acc.role === 'captain' ? ' <span class="accounts-badge">Captain</span>' : '') +
          (acc.isAdmin ? ' <span class="accounts-badge accounts-badge--admin">Admin</span>' : '') +
          (acc.disabled ? ' <span class="accounts-badge accounts-badge--off">Disabled</span>' : '') +
          (acc.lastSeenAt ? '<br><small>Last seen ' + esc(fmtDate(acc.lastSeenAt)) + '</small>' : '');
        var reset = pendingResetFor(acc.handle);
        if (reset) status += '<br><small>Reset code issued, expires ' + esc(fmtDate(reset.expiresAt)) + '</small>';
        if (!acc.isAdmin || isAdmin()) {
          actions += '<button type="button" class="btn btn-small btn-secondary" data-act="reset" data-account="' + esc(acc.id) + '">Reset code</button>';
        }
        if (isAdmin()) {
          actions += acc.role === 'captain'
            ? '<button type="button" class="btn btn-small btn-secondary" data-act="role" data-role="player" data-account="' + esc(acc.id) + '">Make player</button>'
            : '<button type="button" class="btn btn-small btn-secondary" data-act="role" data-role="captain" data-account="' + esc(acc.id) + '">Make captain</button>';
        }
        if (canUnlink(acc)) {
          actions += '<button type="button" class="btn btn-small btn-danger-outline" data-act="unlink" data-player="' + esc(p.playerId) + '">Unlink</button>';
        }
      } else {
        var inv = pendingFor(p.playerId);
        status = inv
          ? '<small>Invite issued, expires ' + esc(fmtDate(inv.expiresAt)) + '</small>'
          : '<small>Not registered</small>';
        if (inv) {
          actions += '<button type="button" class="btn btn-small btn-danger-outline" data-act="revoke" data-invite="' + esc(inv.id) + '">Revoke invite</button>';
        }
      }
      html += '<tr><td>' + esc(p.playerName) + '</td><td>' + status + '</td><td class="accounts-actions">' + actions + '</td></tr>';
    });
    html += '</tbody></table>';
    el.innerHTML = html;
  }

  /* ---------- shared actions ---------- */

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
        return post('unlinkAccount', { accountId: p.account.id }).then(function () { return load(); }).then(function () { return true; });
      });
  }

  function runButton(btn, promise) {
    btn.disabled = true;
    return promise
      .catch(function (err) { reportError(err, btn); })
      .then(function () { btn.disabled = false; });
  }

  function onTabClick(e) {
    var btn = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!btn || !container().contains(btn)) return;
    var act = btn.getAttribute('data-act');
    if (act === 'copy') return copyFrom(container(), btn);
    var run = null;
    if (act === 'reset') {
      run = post('issueInvite', { purpose: 'reset', accountId: btn.getAttribute('data-account') })
        .then(function (res) {
          return load().then(function () {
            var box = document.getElementById('accounts-code-box');
            if (box) {
              box.innerHTML = codeHtml(res);
              box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
          });
        });
    } else if (act === 'revoke') {
      run = post('revokeInvite', { inviteId: btn.getAttribute('data-invite') })
        .then(function () { flash('Invite revoked', btn); return load(); });
    } else if (act === 'role') {
      run = post('setSocietyRole', { accountId: btn.getAttribute('data-account'), role: btn.getAttribute('data-role') })
        .then(function () { flash('Role updated', btn); return load(); });
    } else if (act === 'unlink') {
      run = unlinkPlayer(btn.getAttribute('data-player')).then(function (done) { if (done) flash('Unlinked', btn); });
    }
    if (run) runButton(btn, run);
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
        var where = (a.societies || []).map(function (m) { return m.societyName; }).join(', ');
        return '<option value="' + esc(a.id) + '">' + esc(a.handle) + (a.id === me ? ' (you)' : '') +
          (where ? ' — ' + esc(where) : '') + '</option>';
      }).join('');
      AccountSession.openDialog({
        title: 'Link ' + p.playerName,
        body:
          '<p class="account-dialog__hint">Link an existing account to this player. Use this to join a society yourself, or to attach someone who has already registered elsewhere.</p>' +
          '<label class="account-dialog__label">Account (nickname)<select class="account-dialog__input" name="accountId">' + options + '</select></label>',
        submitLabel: 'Link',
        onSubmit: function (form) {
          return post('linkAccount', { accountId: form.elements.accountId.value, playerId: p.playerId })
            .then(function (r) {
              AccountSession.closeDialog();
              flash('Linked ' + r.handle, controlsEl());
              // Linking yourself changes your own memberships: refresh the session summary.
              if (form.elements.accountId.value === me) return AccountSession.refresh();
            })
            .then(function () { return load(); });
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
    if (run) runButton(btn, run);
  }

  function init(societyId) {
    state.societyId = societyId;
    var el = container();
    if (el && !el._accountsBound) {
      el.addEventListener('click', onTabClick);
      el._accountsBound = true;
    }
    var modal = document.getElementById('playerModal');
    if (modal && !modal._accountsBound) {
      modal.addEventListener('click', onModalClick);
      modal._accountsBound = true;
    }
    // Tab opened before the page finished its checks: load now.
    var tab = document.getElementById('accounts-tab');
    if (tab && tab.classList.contains('active')) load();
  }

  global.SocietyAdminAccounts = { init: init, load: load, showForPlayer: showForPlayer };
})(typeof window !== 'undefined' ? window : this);
