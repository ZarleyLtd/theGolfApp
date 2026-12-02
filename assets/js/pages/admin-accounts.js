/**
 * Page module for admin/accounts.html (admins only): every account with its society links,
 * Link to player (any society, including your own account) / Unlink, admin rights,
 * disable/enable and password reset codes. Invites are only issued from Edit Player
 * (admin/society-admin.html); unused admin invites can still be revoked here.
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
          (m.role === 'captain' ? ' <span class="accounts-badge">Captain</span>' : '') +
          ' <button type="button" class="btn-link-small" data-act="unlink" data-account="' + esc(a.id) +
          '" data-society="' + esc(m.societyId) + '" data-label="' + esc(a.handle + ' from ' + m.playerName + ' (' + m.societyName + ')') + '">Unlink</button></li>';
      }).join('');
      var actions =
        '<button type="button" class="btn" data-act="link" data-account="' + esc(a.id) + '">Link to player</button>' +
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

  /** If the change was to the signed-in admin's own account, re-read the session summary. */
  function refreshSelfIf(accountId) {
    var me = (AccountSession.account() || {}).id;
    return accountId === me ? AccountSession.refresh() : Promise.resolve();
  }

  /** Society, then an unlinked player in it; links the account to that player (linkAccount). */
  function openLinkPicker(acc) {
    if (!acc) return Promise.resolve();
    var inSociety = {};
    (acc.societies || []).forEach(function (m) { inSociety[m.societyId] = true; });
    return ApiClient.get({ action: 'getAllSocieties' }).then(function (res) {
      var socs = (res.societies || []).filter(function (s) { return !inSociety[String(s.societyId).toLowerCase()]; });
      socs.sort(function (a, b) { return String(a.societyName).localeCompare(String(b.societyName)); });
      if (!socs.length) {
        showAlert('error', acc.handle + ' is already linked in every society.');
        return;
      }
      var form = AccountSession.openDialog({
        title: 'Link ' + acc.handle + ' to a player',
        body:
          '<label class="account-dialog__label">Society<select class="account-dialog__input" name="societyId">' +
          '<option value="">Choose a society…</option>' +
          socs.map(function (s) {
            return '<option value="' + esc(String(s.societyId).toLowerCase()) + '">' + esc(s.societyName || s.societyId) + '</option>';
          }).join('') +
          '</select></label>' +
          '<label class="account-dialog__label">Player<select class="account-dialog__input" name="playerId" disabled>' +
          '<option value="">Choose a society first</option></select></label>' +
          '<label class="account-dialog__label">Role<select class="account-dialog__input" name="role">' +
          '<option value="player">Player</option><option value="captain">Captain</option></select></label>',
        submitLabel: 'Link',
        onSubmit: function (f) {
          var sid = f.elements.societyId.value;
          var pid = f.elements.playerId.value;
          if (!sid || !pid) return Promise.reject(new Error('Choose a society and a player.'));
          return ApiClient.post('linkAccount', { accountId: acc.id, playerId: pid, role: f.elements.role.value }, sid)
            .then(function (r) {
              AccountSession.closeDialog();
              showAlert('success', 'Linked ' + r.handle + ' to ' + r.playerName + '.');
              return refreshSelfIf(acc.id).then(load);
            });
        }
      });
      var socSel = form.elements.societyId;
      var playerSel = form.elements.playerId;
      socSel.addEventListener('change', function () {
        var sid = socSel.value;
        playerSel.disabled = true;
        playerSel.innerHTML = '<option value="">' + (sid ? 'Loading players…' : 'Choose a society first') + '</option>';
        if (!sid) return;
        ApiClient.post('listSocietyAccounts', {}, sid).then(function (r) {
          if (socSel.value !== sid) return;
          var free = (r.players || []).filter(function (p) { return !p.account; });
          playerSel.innerHTML = free.length
            ? '<option value="">Choose a player…</option>' + free.map(function (p) {
                return '<option value="' + esc(p.playerId) + '">' + esc(p.playerName) + '</option>';
              }).join('')
            : '<option value="">No unlinked players in this society</option>';
          playerSel.disabled = !free.length;
        }).catch(function (err) {
          playerSel.innerHTML = '<option value="">' + esc(err.message) + '</option>';
        });
      });
    });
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
    } else if (act === 'link') {
      run = openLinkPicker(state.accounts.filter(function (x) { return x.id === id; })[0]);
    } else if (act === 'unlink') {
      var sid = btn.getAttribute('data-society');
      AccountSession.openDialog({
        title: 'Unlink account',
        body: '<p>Unlink ' + esc(btn.getAttribute('data-label')) + '? The account stays; only this society link is removed.</p>',
        submitLabel: 'Unlink',
        onSubmit: function () {
          return ApiClient.post('unlinkAccount', { accountId: id }, sid).then(function () {
            AccountSession.closeDialog();
            showAlert('success', 'Unlinked.');
            return refreshSelfIf(id).then(load);
          });
        }
      });
      return;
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
      load();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
