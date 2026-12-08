/**
 * Page module for admin/feedback.html: the Reports page. Bugs and ideas sent with the report button
 * (components/feedback-report.js, settings in config/feedback-config.js). Spec:
 * cursor-sites-shared/feedback/FEEDBACK_REPORT.md; Alex's feedback page is the reference.
 *
 * A reporter sees their own reports with their status and the reviewer's reply; an admin sees every
 * report, sets its status and reply, and can delete it. A reporter can delete their own report while it
 * is still New. The "Plan item or fix" line is read-only here: the feedback-review skill fills it in.
 */
(function (global) {
  'use strict';

  var STATUSES = [
    { key: 'new', label: 'New' },
    { key: 'planned', label: 'Planned' },
    { key: 'done', label: 'Done' },
    { key: 'declined', label: 'Declined' },
    { key: 'duplicate', label: 'Duplicate' }
  ];
  var state = { reports: [], counts: {}, status: 'all', nextBefore: null, canReview: false };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtDateTime(v) {
    if (!v) return '';
    var d = new Date(v);
    return isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }

  function fmtDate(v) {
    if (!v) return '';
    var d = new Date(v);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function flash(text, anchor, ms) {
    if (global.BriefMessage) global.BriefMessage.show(text, anchor || document.body, { durationMs: ms || 1400 });
  }

  function statusLabel(key) {
    for (var i = 0; i < STATUSES.length; i++) if (STATUSES[i].key === key) return STATUSES[i].label;
    return key;
  }

  function statusBadge(key) {
    return '<span class="fb-badge fb-badge--' + esc(key) + '">' + esc(statusLabel(key)) + '</span>';
  }

  function kindBadge(kind) {
    return '<span class="fb-badge fb-badge--' + (kind === 'idea' ? 'idea' : 'bug') + '">' + (kind === 'idea' ? 'Idea' : 'Bug') + '</span>';
  }

  function safeUrl(url) {
    return /^https?:\/\//i.test(String(url || '')) ? String(url) : '';
  }

  function me() {
    return (global.AccountSession && AccountSession.account()) || {};
  }

  /* ---------- list ---------- */

  function renderFilter() {
    var sel = $('feedbackStatus');
    var total = 0;
    STATUSES.forEach(function (s) { total += state.counts[s.key] || 0; });
    sel.innerHTML = '<option value="all">All (' + total + ')</option>' + STATUSES.map(function (s) {
      return '<option value="' + s.key + '">' + esc(s.label) + ' (' + (state.counts[s.key] || 0) + ')</option>';
    }).join('');
    sel.value = state.status;
  }

  function row(r) {
    var meta = [r.page || 'no page', r.societyName || 'no society', fmtDateTime(r.createdAt)];
    if (state.canReview) meta.push('by ' + r.reporterHandle);
    if (r.imageCount) meta.push(r.imageCount + (r.imageCount === 1 ? ' picture' : ' pictures'));
    return '<li class="fb-page__item"><button type="button" data-id="' + esc(r.id) + '">' +
      '<span class="fb-page__meta">' + kindBadge(r.kind) + statusBadge(r.status) + '<span>' + esc(meta.join(' · ')) + '</span></span>' +
      '<span class="fb-page__desc">' + esc(r.description) + '</span>' +
      (r.reviewNote ? '<span class="fb-page__meta">Reply: ' + esc(r.reviewNote) + '</span>' : '') +
      '</button></li>';
  }

  function render() {
    renderFilter();
    $('feedbackList').innerHTML = state.reports.length
      ? '<ul class="fb-page__list">' + state.reports.map(row).join('') + '</ul>'
      : '<div class="empty-state">No reports' + (state.status !== 'all' ? ' with this status' : '') + ' yet.</div>';
    $('feedbackMore').hidden = !state.nextBefore;
  }

  function load(more) {
    var data = { status: state.status };
    if (more && state.nextBefore) data.before = state.nextBefore;
    return ApiClient.post('listFeedback', data).then(function (res) {
      state.canReview = !!res.canReview;
      state.counts = res.counts || {};
      state.reports = more ? state.reports.concat(res.reports || []) : (res.reports || []);
      state.nextBefore = res.nextBefore || null;
      $('feedbackIntro').textContent = state.canReview
        ? 'Every report, newest first. Open one to read it, see its pictures and what was captured, and set its status.'
        : 'Your reports, newest first, and what has happened to them.';
      render();
    }).catch(function (err) {
      $('feedbackList').innerHTML = '<div class="empty-state">' + esc(err.message) + '</div>';
    });
  }

  /* ---------- one report ---------- */

  function capturedHtml(r) {
    var c = r.context || {};
    var facts = [
      ['Sent', fmtDateTime(r.createdAt)],
      ['By', r.reporterHandle + ' (' + r.reporterRole + ')'],
      ['Society', r.societyName || (c.requestedSocietyId ? c.requestedSocietyId + ' (not found)' : 'none')],
      ['Page', (r.page || 'none') + (c.title ? ' · ' + c.title : '')],
      ['Address', r.url || ''],
      ['Version', r.appVersion || 'unknown'],
      ['Screen', (c.viewport || '?') + ' at ' + (c.devicePixelRatio || 1) + 'x, scrolled ' + (c.scroll || '0,0') + (c.installedApp ? ', installed app' : '')],
      ['Device', c.userAgent || ''],
      ['Dialogs', (c.dialogs || []).map(function (d) { return d.title || '(untitled)'; }).join(', ') || 'none']
    ];
    var html = '<pre>' + esc(facts.map(function (f) { return f[0] + ': ' + f[1]; }).join('\n')) + '</pre>';
    if (c.fields && c.fields.length) {
      html += '<p class="fb-detail__section"><strong>What was filled in</strong></p><pre>' + esc(c.fields.map(function (f) {
        return f.label + (f.where ? ' [' + f.where + ']' : '') + ': ' + f.value;
      }).join('\n')) + '</pre>';
    }
    if (c.page) html += '<p class="fb-detail__section"><strong>Page details</strong></p><pre>' + esc(JSON.stringify(c.page, null, 2)) + '</pre>';
    if (r.pageText) html += '<p class="fb-detail__section"><strong>Text on the page</strong></p><pre>' + esc(r.pageText) + '</pre>';
    return html;
  }

  function reviewHtml(r) {
    return '<div class="fb-detail__review">' +
      '<p class="account-menu__heading">Review</p>' +
      '<label class="account-dialog__label">Status<select class="account-dialog__input" name="status">' +
      STATUSES.map(function (s) {
        return '<option value="' + s.key + '"' + (s.key === r.status ? ' selected' : '') + '>' + s.label + '</option>';
      }).join('') + '</select></label>' +
      '<label class="account-dialog__label js-dup"' + (r.status === 'duplicate' ? '' : ' hidden') + '>Duplicate of (report ID)' +
      '<input class="account-dialog__input" name="duplicateOf" value="' + esc(r.duplicateOf || '') + '" autocomplete="off"></label>' +
      '<label class="account-dialog__label">Reply to the reporter<textarea class="account-dialog__input" name="reviewNote" rows="3" maxlength="2000">' +
      esc(r.reviewNote || '') + '</textarea></label>' +
      '<p class="account-dialog__hint">They see this on their Reports page.</p>' +
      '<p class="account-dialog__hint"><strong>Plan item or fix:</strong> ' +
      (r.planRef ? '<code>' + esc(r.planRef) + '</code>' : 'not planned yet') + ' (filled in by the review)</p>' +
      '</div>';
  }

  function openReport(id, anchor) {
    anchor.disabled = true;
    ApiClient.post('getFeedback', { id: id }).then(function (res) {
      var r = res.report;
      var url = safeUrl(r.url);
      var mayDelete = state.canReview || (r.status === 'new' && r.reporterHandle === me().handle);
      var body =
        '<p class="fb-detail__desc">' + esc(r.description) + '</p>' +
        (r.images && r.images.length
          ? '<div class="fb-detail__shots">' + r.images.map(function (im, i) {
            return im.url
              ? '<a href="' + esc(im.url) + '" target="_blank" rel="noopener"><img src="' + esc(im.url) + '" alt="Picture ' + (i + 1) + '"></a>'
              : '<span>Picture ' + (i + 1) + ' is missing</span>';
          }).join('') + '</div>'
          : '') +
        (url ? '<p class="fb-detail__section"><a href="' + esc(url) + '">Open this page</a></p>' : '') +
        (!state.canReview && r.reviewNote ? '<p class="fb-detail__reply">' + esc(r.reviewNote) + '</p>' : '') +
        (state.canReview ? reviewHtml(r) : '') +
        '<details class="fb-detail__section"><summary>What was captured</summary>' + capturedHtml(r) + '</details>';
      var form = AccountSession.openDialog({
        title: (r.kind === 'idea' ? 'Idea' : 'Bug') + ' · ' + fmtDate(r.createdAt),
        headerAside: statusBadge(r.status),
        className: 'fb-detail',
        body: body,
        submitLabel: state.canReview ? 'Save' : '',
        footer: mayDelete ? '<button type="button" class="golf-btn golf-btn--small golf-btn--danger js-fb-delete">Delete this report</button>' : '',
        onSubmit: function (f) {
          return ApiClient.post('setFeedbackStatus', {
            id: r.id,
            status: f.elements.status.value,
            reviewNote: f.elements.reviewNote.value,
            duplicateOf: f.elements.duplicateOf.value.trim()
          }).then(function () {
            AccountSession.closeDialog();
            flash('Saved', anchor);
            return load();
          });
        }
      });
      if (state.canReview) {
        form.elements.status.addEventListener('change', function () {
          form.querySelector('.js-dup').hidden = form.elements.status.value !== 'duplicate';
        });
      }
      var del = form.querySelector('.js-fb-delete');
      if (del) del.addEventListener('click', function () { deleteReport(r, del, anchor); });
    }).catch(function (err) {
      flash(err.message, anchor, 2600);
    }).then(function () {
      anchor.disabled = false;
    });
  }

  function deleteReport(r, btn, anchor) {
    if (!global.confirm('Delete this report? The report and its pictures are deleted for good.')) return;
    btn.disabled = true;
    ApiClient.post('deleteFeedback', { id: r.id }).then(function () {
      AccountSession.closeDialog();
      flash('Deleted', anchor);
      return load();
    }).catch(function (err) {
      btn.disabled = false;
      flash(err.message, btn, 2600);
    });
  }

  function init() {
    AccountSession.gatePage({ role: 'connected', content: '.admin-container' }).then(function (ok) {
      if (!ok) return;
      $('feedbackStatus').addEventListener('change', function (e) {
        state.status = e.target.value || 'all';
        state.nextBefore = null;
        load();
      });
      $('feedbackList').addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('button[data-id]') : null;
        if (b) openReport(b.getAttribute('data-id'), b);
      });
      $('feedbackMore').addEventListener('click', function () { load(true); });
      load();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
