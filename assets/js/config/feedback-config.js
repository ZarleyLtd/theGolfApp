/**
 * theGolfApp's settings for the shared feedback report button (assets/js/components/feedback-report.js,
 * synced from cursor-sites-shared/feedback/; never edit that copy). Loaded after account-session.js and
 * before feedback-report.js. Spec: cursor-sites-shared/feedback/FEEDBACK_REPORT.md.
 */
var FeedbackReportConfig = (function () {
  /** Pages in admin/ reach the shared assets one folder up. */
  var root = /\/admin\/[^/]*$/.test(window.location.pathname || '') ? '../' : '';

  return {
    cachePrefix: 'thegolfapp-shell-',
    accountEvent: 'golfapp-account-change',
    libUrl: root + 'assets/js/vendor/modern-screenshot.js',
    logoPng: root + 'assets/icons/jpLogo-white-rotated-2000.png',
    ready: function () {
      return typeof AccountSession !== 'undefined' && AccountSession.ready ? AccountSession.ready() : null;
    },
    /** Keep in step with mayReport() in supabase/functions/golfapp-api/feedback.ts (admin only for now). */
    canReport: function () {
      return typeof AccountSession !== 'undefined' && AccountSession.isAdmin();
    },
    submit: function (payload) {
      return ApiClient.post('submitFeedback', payload);
    },
    /** The Reports page (admin/feedback.html), keeping the current society for the header links. */
    reportsUrl: function () {
      var sid = typeof AppConfig !== 'undefined' && AppConfig.getSocietyId ? AppConfig.getSocietyId() : '';
      return root + 'admin/feedback.html' + (sid ? '?societyId=' + encodeURIComponent(sid) : '');
    },
    /** The dialog uses the account dialog's card, fields and inputs (assets/css/account.css). */
    ui: {
      card: 'account-dialog__card feedback-dialog__card',
      head: 'account-dialog__head',
      title: 'account-dialog__title',
      aside: 'account-dialog__aside',
      body: 'account-dialog__body',
      hint: 'account-dialog__hint',
      error: 'account-dialog__error',
      actions: 'account-dialog__actions',
      field: 'account-dialog__label',
      label: 'golf-feedback__label',
      input: 'account-dialog__input',
      button: 'golf-btn',
      primary: 'golf-btn--primary',
      quiet: 'golf-btn--quiet',
      small: 'golf-btn--small'
    }
  };
})();
