/**
 * Page module for admin/accounts.html (admins only): every account with its society links,
 * admin rights, disable/enable, password reset codes, and admin invites.
 * The username is shown as "Nickname".
 */
(function (global) {
  'use strict';

  var state = { accounts: [], adminInvites: [], filter: '' };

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

  function $(id) {
    return document.getElementById(id);
  }

  function showAlert(type, message) {
    var box = $('alertContainer');
    if (!box) return;
    box.innerHTML = '<div class="alert alert-' + type + '">' + esc(message) + '</div>';
    setTimeout(function () { box.innerHTML = ''; }, 5000);
  }

  function flash(text, anchor) {
    if (global.BriefMessage) global.BriefMessage.show(text, anchor, { durationMs: 1400 });
  }

  function post(action, data) {
    return ApiClient.post(action, data || {});
  }

  function load() {
    return post('listAccounts', {})
      .then(function (res) {
        state.accounts = res.accounts || [];
        state.adminInvites = res.adminInvites || [];
        render();
      })
      .catch(function (err) {
        $('accountsContainer').innerHTML = '<div class="empty-state">' + esc(err.message) + '</div>';
      });
  }

  function siteLink() {
    try {
      return new URL('../index.html', global.location.href).href;
    } catch (e) {
      return '';
    }
  }

  function showCode(res, title) {
    var message = res.purpose === 'reset'
      ? 'Your theGolfApp password reset code is ' + res.code + ' (nickname: ' + res.handle + '). Open ' + siteLink() +
        ', tap Connect → Forgot password, and enter it within 24 hours.'
      : 'Your theGolfApp admin invite code is ' + res.code + '. Open ' + siteLink() +
        ', tap Connect → Register (or, if you already have an account, tap your nickname → Add a society).';
    $('codeBox').innerHTML =
      '<div class="accounts-code"><p><strong>' + esc(title) + '</strong> — shown once, expires ' + esc(fmtDate(res.expiresAt)) + '</p>' +
      '<p class="accounts-code__value">' + esc(res.code) + '</p>' +
      '<textarea readonly rows="3" class="accounts-code__message">' + esc(message) + '</textarea>' +
      '<button type="button" class="btn" data-act="copy">Copy message</button></div>';
    $('codeBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function matches(a) {
    var f = state.filter;
    if (!f) return true;
    var hay = [a.handle].concat((a.societies || []).map(function (m) { return m.societyName + ' ' + m.societyId + ' ' + m.playerName; }));
    return hay.join(' ').toLowerCase().indexOf(f) !== -1;
  }

  function render() {
    var me = (global.AccountSession && AccountSession.account()) || {};
    var inv = state.adminInvites;
    $('adminInvites').innerHTML = inv.length
      ? '<p><small>' + inv.length + ' unused admin invite' + (inv.length === 1 ? '' : 's') + ':</small></p><ul>' +
        inv.map(function (i) {
          return '<li>Issued ' + esc(fmtDate(i.createdAt)) + ', expires ' + esc(fmtDate(i.expiresAt)) +
            ' <button type="button" class="btn btn-secondary" data-act="revoke" data-invite="' + esc(i.id) + '">Revoke</button></li>';
        }).join('') + '</ul>'
      : '';

    var list = state.accounts.filter(matches);
    if (!state.accounts.length) {
      $('accountsContainer').innerHTML = '<div class="empty-state">No accounts yet.</div>';
      return;
    }
    var html = '<table class="accounts-table"><thead><tr><th>Nickname</th><th>Societies</th><th>Last seen</th><th></th></tr></thead><tbody>';
    list.forEach(function (a) {
      var self = a.id === me.id;
      var socs = (a.societies || []).map(function (m) {
        return '<li>' + esc(m.societyName) + ' — ' + esc(m.playerName || m.playerId) +
          (m.role === 'captain' ? ' <span class="accounts-badge">Captain</span>' : '') + '</li>';
      }).join('');
      var actions =
        '<button type="button" class="btn btn-secondary" data-act="reset" data-account="' + esc(a.id) + '" data-handle="' + esc(a.handle) + '">Reset code</button>';
      if (!self) {
        actions += a.isAdmin
          ? '<button type="button" class="btn btn-secondary" data-act="admin" data-value="false" data-account="' + esc(a.id) + '">Remove admin</button>'
          : '<button type="button" class="btn btn-secondary" data-act="admin" data-value="true" data-account="' + esc(a.id) + '">Make admin</button>';
        actions += a.disabled
          ? '<button type="button" class="btn" data-act="disable" data-value="false" data-account="' + esc(a.id) + '">Enable</button>'
          : '<button type="button" class="btn btn-danger" data-act="disable" data-value="true" data-account="' + esc(a.id) + '">Disable</button>';
      }
      html += '<tr><td><strong>' + esc(a.handle) + '</strong>' + (self ? ' <small>(you)</small>' : '') +
        (a.isAdmin ? ' <span class="accounts-badge accounts-badge--admin">Admin</span>' : '') +
        (a.disabled ? ' <span class="accounts-badge accounts-badge--off">Disabled</span>' : '') +
        '<br><small>Registered ' + esc(fmtDate(a.createdAt)) + '</small></td>' +
        '<td>' + (socs ? '<ul>' + socs + '</ul>' : '<small>No society</small>') + '</td>' +
        '<td><small>' + esc(fmtDate(a.lastSeenAt)) + '</small></td>' +
        '<td class="accounts-actions">' + actions + '</td></tr>';
    });
    html += '</tbody></table>';
    if (!list.length) html = '<div class="empty-state">No accounts match.</div>';
    $('accountsContainer').innerHTML = html;
  }

  function onClick(e) {
    var btn = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    var run = null;
    if (act === 'copy') {
      var ta = document.querySelector('.accounts-code__message');
      if (!ta) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(ta.value).then(function () { flash('Copied', btn); }, function () { ta.select(); });
      } else {
        ta.select();
      }
      return;
    }
    var id = btn.getAttribute('data-account');
    var value = btn.getAttribute('data-value') === 'true';
    if (act === 'reset') {
      run = post('issueInvite', { purpose: 'reset', accountId: id }).then(function (res) {
        showCode(res, 'Reset code for ' + btn.getAttribute('data-handle'));
      });
    } else if (act === 'admin') {
      run = post('setAccountAdmin', { accountId: id, isAdmin: value }).then(function () {
        flash(value ? 'Now an admin' : 'Admin removed', btn);
        return load();
      });
    } else if (act === 'disable') {
      run = post('setAccountDisabled', { accountId: id, disabled: value }).then(function () {
        flash(value ? 'Disabled' : 'Enabled', btn);
        return load();
      });
    } else if (act === 'revoke') {
      run = post('revokeInvite', { inviteId: btn.getAttribute('data-invite') }).then(function () {
        flash('Revoked', btn);
        return load();
      });
    }
    if (!run) return;
    btn.disabled = true;
    run.catch(function (err) { showAlert('error', err.message || 'Something went wrong'); })
      .then(function () { btn.disabled = false; });
  }

  function init() {
    AccountSession.gatePage({ role: 'admin', content: '.admin-container' }).then(function (ok) {
      if (!ok) return;
      document.querySelector('.admin-container').addEventListener('click', onClick);
      $('accountsFilter').addEventListener('input', function (e) {
        state.filter = String(e.target.value || '').trim().toLowerCase();
        render();
      });
      $('adminInviteBtn').addEventListener('click', function (e) {
        var btn = e.currentTarget;
        btn.disabled = true;
        post('issueInvite', { purpose: 'invite', makeAdmin: true })
          .then(function (res) {
            showCode(res, 'Admin invite');
            return load();
          })
          .catch(function (err) { showAlert('error', err.message); })
          .then(function () { btn.disabled = false; });
      });
      load();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
