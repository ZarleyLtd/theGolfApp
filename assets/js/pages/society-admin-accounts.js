/**
 * Accounts tab for admin/society-admin.html: which players have accounts, one-time invite and
 * reset codes, and (admins only) captain roles. Uses the account actions in golfapp-api.
 * The username is shown as "Nickname".
 */
(function (global) {
  'use strict';

  var state = { societyId: '', players: [], invites: [], loaded: false };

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

  function load() {
    var el = container();
    if (!el || !state.societyId) return Promise.resolve();
    if (!state.loaded) el.innerHTML = '<div class="loading">Loading accounts...</div>';
    return post('listSocietyAccounts', {})
      .then(function (res) {
        state.players = res.players || [];
        state.invites = res.invites || [];
        state.loaded = true;
        render();
      })
      .catch(function (err) {
        el.innerHTML = '<div class="empty-state">' + esc(err.message || 'Could not load accounts') + '</div>';
      });
  }

  function pendingFor(playerId) {
    return state.invites.filter(function (i) { return i.purpose === 'invite' && i.playerId === playerId; })[0] || null;
  }

  function pendingResetFor(handle) {
    return state.invites.filter(function (i) { return i.purpose === 'reset' && i.handle === handle; })[0] || null;
  }

  function render() {
    var el = container();
    if (!el) return;
    if (!state.players.length) {
      el.innerHTML = '<div class="empty-state">Add players first, then invite them to register.</div>';
      return;
    }
    var linked = state.players.filter(function (p) { return p.account; }).length;
    var html = '<p class="accounts-summary">' + linked + ' of ' + state.players.length +
      ' players have registered. Give a player their invite code; they choose a nickname and password under <strong>Connect → Register</strong>.</p>';
    html += '<div id="accounts-code-box"></div>';
    html += '<table class="accounts-table"><thead><tr><th>Player</th><th>Account</th><th></th></tr></thead><tbody>';
    state.players.forEach(function (p) {
      var pid = esc(p.playerId);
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
        if (reset) {
          status += '<br><small>Reset code issued, expires ' + esc(fmtDate(reset.expiresAt)) + '</small>';
        }
        if (!acc.isAdmin || isAdmin()) {
          actions += '<button type="button" class="btn btn-small btn-secondary" data-act="reset" data-account="' + esc(acc.id) + '">Reset code</button>';
        }
        if (isAdmin()) {
          actions += acc.role === 'captain'
            ? '<button type="button" class="btn btn-small btn-secondary" data-act="role" data-role="player" data-account="' + esc(acc.id) + '">Make player</button>'
            : '<button type="button" class="btn btn-small btn-secondary" data-act="role" data-role="captain" data-account="' + esc(acc.id) + '">Make captain</button>';
        }
        if (acc.role !== 'captain' || isAdmin()) {
          actions += '<button type="button" class="btn btn-small btn-danger-outline" data-act="unlink" data-account="' + esc(acc.id) + '" data-handle="' + esc(acc.handle) + '" data-name="' + esc(p.playerName) + '">Unlink</button>';
        }
      } else {
        var inv = pendingFor(p.playerId);
        status = inv
          ? '<small>' + (inv.role === 'captain' ? 'Captain invite' : 'Invite') + ' issued, expires ' + esc(fmtDate(inv.expiresAt)) + '</small>'
          : '<small>Not registered</small>';
        actions += '<button type="button" class="btn btn-small" data-act="invite" data-role="player" data-player="' + pid + '">' + (inv ? 'New invite' : 'Invite') + '</button>';
        if (isAdmin()) {
          actions += '<button type="button" class="btn btn-small btn-secondary" data-act="invite" data-role="captain" data-player="' + pid + '">Captain invite</button>';
        }
        if (inv) {
          actions += '<button type="button" class="btn btn-small btn-danger-outline" data-act="revoke" data-invite="' + esc(inv.id) + '">Revoke</button>';
        }
      }
      html += '<tr><td>' + esc(p.playerName) + '</td><td>' + status + '</td><td class="accounts-actions">' + actions + '</td></tr>';
    });
    html += '</tbody></table>';
    el.innerHTML = html;
  }

  function registerLink() {
    try {
      return new URL('../index.html?societyId=' + encodeURIComponent(state.societyId), global.location.href).href;
    } catch (e) {
      return '';
    }
  }

  function showCode(res, playerName) {
    var box = document.getElementById('accounts-code-box');
    if (!box) return;
    var societyName = (document.getElementById('societyName') || {}).textContent || state.societyId;
    var message;
    if (res.purpose === 'reset') {
      message = 'Your theGolfApp password reset code is ' + res.code + ' (nickname: ' + res.handle +
        '). Open ' + registerLink() + ', tap Connect → Forgot password, and enter it within 24 hours.';
    } else {
      message = 'Your theGolfApp invite code for ' + societyName + ' is ' + res.code +
        '. Open ' + registerLink() + ', tap Connect → Register, and choose a nickname and password.' +
        ' Already registered? Tap your nickname → Add a society instead.';
    }
    box.innerHTML =
      '<div class="accounts-code">' +
      '<p><strong>' + (res.purpose === 'reset' ? 'Reset code for ' + esc(res.handle) : (res.role === 'captain' ? 'Captain invite' : 'Invite') + ' for ' + esc(playerName)) + '</strong>' +
      ' — shown once, expires ' + esc(fmtDate(res.expiresAt)) + '</p>' +
      '<p class="accounts-code__value">' + esc(res.code) + '</p>' +
      '<textarea readonly rows="3" class="accounts-code__message">' + esc(message) + '</textarea>' +
      '<button type="button" class="btn btn-small" data-act="copy">Copy message</button>' +
      '</div>';
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function playerName(playerId) {
    var p = state.players.filter(function (x) { return x.playerId === playerId; })[0];
    return p ? p.playerName : '';
  }

  function onClick(e) {
    var btn = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!btn || !container().contains(btn)) return;
    var act = btn.getAttribute('data-act');
    if (act === 'copy') {
      var ta = container().querySelector('.accounts-code__message');
      if (!ta) return;
      var done = function () { flash('Copied', btn); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(done, function () { ta.select(); });
      else { ta.select(); try { document.execCommand('copy'); done(); } catch (err) {} }
      return;
    }
    var run;
    if (act === 'invite') {
      var pid = btn.getAttribute('data-player');
      run = post('issueInvite', { purpose: 'invite', playerId: pid, role: btn.getAttribute('data-role') })
        .then(function (res) { return load().then(function () { showCode(res, playerName(pid)); }); });
    } else if (act === 'reset') {
      run = post('issueInvite', { purpose: 'reset', accountId: btn.getAttribute('data-account') })
        .then(function (res) { return load().then(function () { showCode(res); }); });
    } else if (act === 'revoke') {
      run = post('revokeInvite', { inviteId: btn.getAttribute('data-invite') })
        .then(function () { flash('Invite revoked', btn); return load(); });
    } else if (act === 'role') {
      run = post('setSocietyRole', { accountId: btn.getAttribute('data-account'), role: btn.getAttribute('data-role') })
        .then(function () { flash('Role updated', btn); return load(); });
    } else if (act === 'unlink') {
      var message = 'Unlink ' + btn.getAttribute('data-handle') + ' from ' + btn.getAttribute('data-name') +
        '? Their account stays, but it will no longer be linked to this society.';
      var ask = typeof global.showConfirmModal === 'function'
        ? global.showConfirmModal({ message: message, confirmLabel: 'Unlink' })
        : Promise.resolve(global.confirm(message));
      run = ask.then(function (yes) {
        if (!yes) return;
        return post('unlinkAccount', { accountId: btn.getAttribute('data-account') })
          .then(function () { flash('Unlinked', btn); return load(); });
      });
    }
    if (!run) return;
    btn.disabled = true;
    run.catch(function (err) {
      if (typeof global.showAlert === 'function') global.showAlert('error', err.message || 'Something went wrong');
      else flash(err.message || 'Something went wrong', btn);
    }).then(function () { btn.disabled = false; });
  }

  function init(societyId) {
    state.societyId = societyId;
    var el = container();
    if (el && !el._accountsBound) {
      el.addEventListener('click', onClick);
      el._accountsBound = true;
    }
    // Tab opened before the page finished its checks: load now.
    var tab = document.getElementById('accounts-tab');
    if (tab && tab.classList.contains('active')) load();
  }

  global.SocietyAdminAccounts = { init: init, load: load };
})(typeof window !== 'undefined' ? window : this);
