/**
 * Page module for admin/accounts.html (admins only).
 *
 * List: every account, the connected admin first, then by nickname. Each card shows the linked player
 * (one society), "Multiple Societies" (more than one) or "No society". Clicking a card opens a dialog with
 * the registration date, the linked societies and players (role and Unlink per link), Link to player,
 * Reset code, Make/Remove admin and Disable/Enable.
 *
 * Invites are only issued from Edit Player (admin/society-admin.html); unused admin invites can still be
 * revoked here. The username is shown as "Nickname".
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

  function myId() {
    return ((global.AccountSession && AccountSession.account()) || {}).id || '';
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

  function load() {
    return ApiClient.post('listAccounts', {})
      .then(function (res) {
        state.accounts = res.accounts || [];
        state.adminInvites = res.adminInvites || [];
        render();
      })
      .catch(function (err) {
        $('accountsContainer').innerHTML = '<div class="empty-state">' + esc(err.message) + '</div>';
      });
  }

  function accountById(id) {
    return state.accounts.filter(function (a) { return a.id === id; })[0] || null;
  }

  /** If the change was to the signed-in admin's own account, re-read the session summary. */
  function refreshSelfIf(accountId) {
    return accountId === myId() ? AccountSession.refresh() : Promise.resolve();
  }

  /* ---------- list ---------- */

  function summaryLine(a) {
    var socs = a.societies || [];
    if (!socs.length) return 'No society';
    if (socs.length > 1) return 'Multiple Societies';
    return socs[0].playerName || socs[0].playerId;
  }

  function matches(a) {
    var f = state.filter;
    if (!f) return true;
    var hay = [a.handle].concat((a.societies || []).map(function (m) { return m.societyName + ' ' + m.societyId + ' ' + m.playerName; }));
    return hay.join(' ').toLowerCase().indexOf(f) !== -1;
  }

  function sortedAccounts() {
    var me = myId();
    return state.accounts.slice().sort(function (a, b) {
      if (a.id === me) return -1;
      if (b.id === me) return 1;
      return a.handle.localeCompare(b.handle);
    });
  }

  function render() {
    var inv = state.adminInvites;
    $('adminInvites').innerHTML = inv.length
      ? '<p><small>' + inv.length + ' unused admin invite' + (inv.length === 1 ? '' : 's') + ':</small></p><ul class="accounts-invites">' +
        inv.map(function (i) {
          return '<li>Issued ' + esc(fmtDate(i.createdAt)) + ', expires ' + esc(fmtDate(i.expiresAt)) +
            ' <button type="button" class="btn btn-secondary" data-act="revoke" data-invite="' + esc(i.id) + '">Revoke</button></li>';
        }).join('') + '</ul>'
      : '';

    if (!state.accounts.length) {
      $('accountsContainer').innerHTML = '<div class="empty-state">No accounts yet.</div>';
      return;
    }
    var me = myId();
    var list = sortedAccounts().filter(matches);
    if (!list.length) {
      $('accountsContainer').innerHTML = '<div class="empty-state">No accounts match.</div>';
      return;
    }
    var html = '<div class="accounts-grid">';
    list.forEach(function (a) {
      var badges = (a.id === me ? '<span class="accounts-badge accounts-badge--you">You</span>' : '') +
        (a.isAdmin ? '<span class="accounts-badge accounts-badge--admin">Admin</span>' : '') +
        (a.disabled ? '<span class="accounts-badge accounts-badge--off">Disabled</span>' : '');
      html += '<button type="button" class="account-card' + (a.disabled ? ' account-card--disabled' : '') +
        '" data-open="' + esc(a.id) + '">' +
        '<span class="account-card__main"><span class="account-card__name">' + esc(a.handle) + '</span>' +
        '<span class="account-card__sub">' + esc(summaryLine(a)) + '</span></span>' +
        (badges ? '<span class="account-card__badges">' + badges + '</span>' : '') +
        '</button>';
    });
    html += '</div>';
    $('accountsContainer').innerHTML = html;
  }

  /* ---------- account dialog ---------- */

  function codeHtml(res) {
    var link = '';
    try { link = new URL('../index.html', global.location.href).href; } catch (e) {}
    var message = 'Your theGolfApp password reset code is ' + res.code + ' (nickname: ' + res.handle + '). Open ' + link +
      ', tap Connect → Forgot password, and enter it within 24 hours.';
    return '<div class="accounts-code"><p><strong>Reset code</strong> — shown once, expires ' + esc(fmtDate(res.expiresAt)) + '</p>' +
      '<p class="accounts-code__value">' + esc(res.code) + '</p>' +
      '<textarea readonly rows="3" class="accounts-code__message">' + esc(message) + '</textarea>' +
      '<button type="button" class="btn" data-act="copy">Copy message</button></div>';
  }

  function openAccount(id, extraHtml) {
    var a = accountById(id);
    if (!a) return;
    var self = a.id === myId();
    var socs = (a.societies || []).slice().sort(function (x, y) { return x.societyName.localeCompare(y.societyName); });
    var rows = socs.map(function (m) {
      return '<li class="account-detail__soc">' +
        '<span class="account-detail__soc-name"><strong>' + esc(m.societyName) + '</strong><br>' +
        esc(m.playerName || m.playerId) + (m.role === 'captain' ? ' <span class="accounts-badge">Captain</span>' : '') + '</span>' +
        '<span class="account-detail__soc-actions">' +
        '<button type="button" class="account-mini-btn" data-act="role" data-society="' + esc(m.societyId) + '" data-role="' +
        (m.role === 'captain' ? 'player">Make player' : 'captain">Make captain') + '</button>' +
        '<button type="button" class="account-mini-btn account-mini-btn--danger" data-act="unlink" data-society="' + esc(m.societyId) + '">Unlink</button>' +
        '</span></li>';
    }).join('');
    var body =
      '<p class="account-detail__meta">Registered ' + esc(fmtDate(a.createdAt)) +
      (a.lastSeenAt ? ' · Last seen ' + esc(fmtDate(a.lastSeenAt)) : '') +
      (a.isAdmin ? ' <span class="accounts-badge accounts-badge--admin">Admin</span>' : '') +
      (a.disabled ? ' <span class="accounts-badge accounts-badge--off">Disabled</span>' : '') + '</p>' +
      '<p class="account-menu__heading">Linked societies</p>' +
      (rows ? '<ul class="account-detail__socs">' + rows + '</ul>' : '<p class="account-dialog__hint">Not linked to any society.</p>') +
      '<div class="account-detail__actions">' +
      '<button type="button" class="account-mini-btn account-mini-btn--primary" data-act="link">Link to player</button>' +
      '<button type="button" class="account-mini-btn" data-act="reset">Reset code</button>' +
      (self ? '' :
        '<button type="button" class="account-mini-btn" data-act="admin" data-value="' + (a.isAdmin ? 'false">Remove admin' : 'true">Make admin') + '</button>' +
        '<button type="button" class="account-mini-btn' + (a.disabled ? '' : ' account-mini-btn--danger') + '" data-act="disable" data-value="' +
        (a.disabled ? 'false">Enable' : 'true">Disable') + '</button>') +
      '</div>' +
      '<div class="account-detail__out">' + (extraHtml || '') + '</div>';
    var form = AccountSession.openDialog({ title: a.handle + (self ? ' (you)' : ''), body: body, className: 'account-detail' });
    form.addEventListener('click', function (e) { onDialogClick(e, a, form); });
  }

  function onDialogClick(e, a, form) {
    var btn = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    var out = form.querySelector('.account-detail__out');
    var reopen = function () {
      return refreshSelfIf(a.id).then(load).then(function () { openAccount(a.id); });
    };
    var run = null;
    if (act === 'copy') {
      var ta = form.querySelector('.accounts-code__message');
      if (ta && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(ta.value).then(function () { flash('Copied', btn); }, function () { ta.select(); });
      } else if (ta) {
        ta.select();
      }
      return;
    }
    if (act === 'unlink') {
      // Two-step: the first click asks, the second unlinks.
      if (btn.getAttribute('data-armed') !== '1') {
        btn.setAttribute('data-armed', '1');
        btn.textContent = 'Confirm unlink';
        return;
      }
      run = ApiClient.post('unlinkAccount', { accountId: a.id }, btn.getAttribute('data-society')).then(reopen);
    } else if (act === 'role') {
      run = ApiClient.post('setSocietyRole', { accountId: a.id, role: btn.getAttribute('data-role') }, btn.getAttribute('data-society'))
        .then(reopen);
    } else if (act === 'reset') {
      run = ApiClient.post('issueInvite', { purpose: 'reset', accountId: a.id }).then(function (res) {
        out.innerHTML = codeHtml(res);
      });
    } else if (act === 'admin') {
      run = ApiClient.post('setAccountAdmin', { accountId: a.id, isAdmin: btn.getAttribute('data-value') === 'true' }).then(reopen);
    } else if (act === 'disable') {
      run = ApiClient.post('setAccountDisabled', { accountId: a.id, disabled: btn.getAttribute('data-value') === 'true' }).then(reopen);
    } else if (act === 'link') {
      openLinkPicker(a);
      return;
    }
    if (!run) return;
    btn.disabled = true;
    run.catch(function (err) {
      out.innerHTML = '<p class="account-dialog__error">' + esc(err.message || 'Something went wrong') + '</p>';
    }).then(function () { btn.disabled = false; });
  }

  /** Society, then an unlinked player in it; links the account to that player (linkAccount). */
  function openLinkPicker(acc) {
    var inSociety = {};
    (acc.societies || []).forEach(function (m) { inSociety[m.societyId] = true; });
    ApiClient.get({ action: 'getAllSocieties' }).then(function (res) {
      var socs = (res.societies || []).filter(function (s) { return !inSociety[String(s.societyId).toLowerCase()]; });
      socs.sort(function (a, b) { return String(a.societyName).localeCompare(String(b.societyName)); });
      if (!socs.length) {
        openAccount(acc.id, '<p class="account-dialog__error">' + esc(acc.handle) + ' is already linked in every society.</p>');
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
            .then(function () { return refreshSelfIf(acc.id); })
            .then(load)
            .then(function () { openAccount(acc.id); });
        }
      });
      // Cancel goes back to the account dialog.
      form.querySelector('.account-dialog__cancel').addEventListener('click', function () { openAccount(acc.id); });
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
    }).catch(function (err) { showAlert('error', err.message); });
  }

  /* ---------- page ---------- */

  function onPageClick(e) {
    var card = e.target.closest ? e.target.closest('[data-open]') : null;
    if (card) {
      openAccount(card.getAttribute('data-open'));
      return;
    }
    var btn = e.target.closest ? e.target.closest('[data-act="revoke"]') : null;
    if (!btn) return;
    btn.disabled = true;
    ApiClient.post('revokeInvite', { inviteId: btn.getAttribute('data-invite') })
      .then(function () { flash('Revoked', btn); return load(); })
      .catch(function (err) { showAlert('error', err.message); btn.disabled = false; });
  }

  function init() {
    AccountSession.gatePage({ role: 'admin', content: '.admin-container' }).then(function (ok) {
      if (!ok) return;
      document.querySelector('.admin-container').addEventListener('click', onPageClick);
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
