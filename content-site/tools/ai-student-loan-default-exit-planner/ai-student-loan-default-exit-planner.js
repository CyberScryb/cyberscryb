// ai-student-loan-default-exit-planner: flagship life tool boot
// Decision planner plus dated action tracker: guided intake (loan
// type, holder known or not, situation as reported by the user,
// notice and last payment dates, income band, prior rehabilitation
// or consolidation history, collection exposure from user facts
// only), deterministic client-side date math from dates the user
// entered only (days since entered dates, a 30-day calendar
// reference from an entered notice date, a proposed nine-payment
// monthly schedule from a user-chosen start date, and its fifth
// payment date; any rehabilitation figure is a labeled estimate and
// the loan holder sets the actual amount), chained AI modes (plan
// map -> action plan via the hidden plan_map field), named saved
// plans, a 9-payment tracker, and past-output history in
// localStorage, and a .txt plan download. The tool never decides
// default status and never predicts approval, credit, garnishment,
// or collections outcomes.
(function () {
  'use strict';

  var TOOL_ID = 'ai-student-loan-default-exit-planner';
  var HISTORY_KEY = 'cs_lt_letters_' + TOOL_ID;
  var DRAFTS_KEY = 'cs_drafts_' + TOOL_ID;
  var TRACKER_KEY = 'cs_tracker_' + TOOL_ID;
  var HISTORY_CAP = 20;
  var lastOutputText = '';
  var lastPlan = '';

  var SESSION_FIELDS = [
    'borrower_name',
    'holder_name',
    'notice_date',
    'last_payment_date',
    'notice_details',
    'discretionary_income_estimate',
    'schedule_start_date',
    'situation_notes',
    'tool-input',
  ];
  var RADIO_NAMES = [
    'loan_type',
    'holder_known',
    'default_status',
    'income_band',
    'prior_history',
    'exit_goal',
  ];

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtDate(d) {
    return d.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }

  function parseDateInput(el) {
    if (!el || !el.value) return null;
    var parts = el.value.split('-');
    if (parts.length !== 3) return null;
    var d = new Date(
      parseInt(parts[0], 10),
      parseInt(parts[1], 10) - 1,
      parseInt(parts[2], 10),
      12,
      0,
      0
    );
    return isNaN(d.getTime()) ? null : d;
  }

  function daysBetween(from, to) {
    var a = new Date(from.getTime());
    var b = new Date(to.getTime());
    a.setHours(12, 0, 0, 0);
    b.setHours(12, 0, 0, 0);
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  function addDays(d, n) {
    var out = new Date(d.getTime());
    out.setDate(out.getDate() + n);
    return out;
  }

  function addMonths(d, n) {
    var out = new Date(d.getTime());
    var day = out.getDate();
    out.setDate(1);
    out.setMonth(out.getMonth() + n);
    var lastDay = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
    out.setDate(Math.min(day, lastDay));
    return out;
  }

  function buildSchedule(start) {
    var dates = [];
    for (var i = 0; i < 9; i++) dates.push(addMonths(start, i));
    return dates;
  }

  // Deterministic client-side date math from entered dates only.
  function computeDateMath() {
    var notice = parseDateInput($('notice_date'));
    var lastPay = parseDateInput($('last_payment_date'));
    var start = parseDateInput($('schedule_start_date'));
    var box = $('date-math-box');
    var mathHidden = $('date_math');
    var today = new Date();
    today.setHours(12, 0, 0, 0);
    var parts = [];

    if (lastPay) {
      var sincePay = daysBetween(lastPay, today);
      parts.push(
        'Days since the last payment date you entered (' +
          fmtDate(lastPay) +
          '): ' +
          (sincePay >= 0 ? sincePay : 'that date is in the future') +
          '.'
      );
    }
    if (notice) {
      var sinceNotice = daysBetween(notice, today);
      parts.push(
        'Days since the notice date you entered (' +
          fmtDate(notice) +
          '): ' +
          (sinceNotice >= 0 ? sinceNotice : 'that date is in the future') +
          '.'
      );
      parts.push(
        'Calendar reference only: 30 days after the notice date you entered is ' +
          fmtDate(addDays(notice, 30)) +
          '. Check your notice and your loan holder for any actual deadline.'
      );
    }
    if (start) {
      var schedule = buildSchedule(start);
      parts.push(
        'Proposed nine-payment monthly schedule from your chosen start date: ' +
          schedule.map(fmtDate).join('; ') +
          '.'
      );
      parts.push('Fifth payment in that proposed schedule: ' + fmtDate(schedule[4]) + '.');
    }
    var discEl = $('discretionary_income_estimate');
    var disc = discEl ? parseFloat(discEl.value) : NaN;
    if (!isNaN(disc) && disc >= 0) {
      var estimate = (disc * 0.15) / 12;
      parts.push(
        'Planning estimate only: 15 percent of the annual discretionary income figure you entered, divided by 12, is about $' +
          estimate.toFixed(2) +
          ' a month. Your loan holder sets the actual rehabilitation amount.'
      );
    }

    var text = parts.join(' ');
    if (mathHidden) {
      mathHidden.value = text;
      mathHidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (box) {
      if (text) {
        box.innerHTML =
          '<strong>Date math:</strong> ' +
          escapeHtml(text) +
          ' Calendar math from the dates you entered only.';
      } else {
        box.innerHTML =
          '<strong>Date math:</strong> enter a notice date, a last payment date, or a proposed first payment date to see calendar math from your dates only.';
      }
    }
    renderTracker();
  }

  function syncPillGroup(name, hiddenId) {
    var checked = document.querySelector('input[name="' + name + '"]:checked');
    var hidden = $(hiddenId);
    if (hidden) {
      hidden.value = checked ? checked.value : '';
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function syncCheckboxGroup(name, hiddenId) {
    var hidden = $(hiddenId);
    if (!hidden) return;
    var values = Array.prototype.slice
      .call(document.querySelectorAll('input[name="' + name + '"]:checked'))
      .map(function (el) {
        return el.value;
      });
    hidden.value = values.join('; ');
    hidden.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function syncPillGroups() {
    RADIO_NAMES.forEach(function (n) {
      syncPillGroup(n, n);
    });
    syncCheckboxGroup('exposure_flags', 'exposure_flags');
  }

  // 9-payment tracker, saved on this device.
  function readTracker() {
    try {
      var raw = localStorage.getItem(TRACKER_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && parsed.rows) return parsed;
    } catch (e) {
      /* private mode */
    }
    return { start: '', rows: [] };
  }

  function writeTracker(state) {
    try {
      localStorage.setItem(TRACKER_KEY, JSON.stringify(state));
    } catch (e) {
      /* private mode */
    }
  }

  function renderTracker() {
    var wrap = $('tracker-wrap');
    if (!wrap) return;
    var start = parseDateInput($('schedule_start_date'));
    if (!start) {
      wrap.innerHTML =
        '<p style="font-size: 0.85rem; color: var(--text-faint)">Pick a proposed first payment date to build the tracker.</p>';
      return;
    }
    var schedule = buildSchedule(start);
    var state = readTracker();
    var startKey = $('schedule_start_date').value;
    var rows = schedule.map(function (d, i) {
      var saved = state.rows[i] || {};
      return { done: !!saved.done, paidDate: saved.paidDate || '' };
    });
    state = { start: startKey, rows: rows };
    writeTracker(state);

    var html =
      '<table class="tracker-table"><thead><tr><th>Payment</th><th>Proposed date</th><th>Paid</th><th>Date paid</th></tr></thead><tbody>';
    schedule.forEach(function (d, i) {
      html +=
        '<tr><td>' +
        (i + 1) +
        (i === 4 ? ' (fifth payment)' : '') +
        '</td><td>' +
        escapeHtml(fmtDate(d)) +
        '</td><td><input type="checkbox" data-tracker-done="' +
        i +
        '"' +
        (rows[i].done ? ' checked' : '') +
        ' aria-label="Payment ' +
        (i + 1) +
        ' paid" /></td><td><input type="date" data-tracker-date="' +
        i +
        '" value="' +
        escapeHtml(rows[i].paidDate) +
        '" aria-label="Date payment ' +
        (i + 1) +
        ' was paid" /></td></tr>';
    });
    html += '</tbody></table>';
    wrap.innerHTML = html;

    wrap.querySelectorAll('[data-tracker-done]').forEach(function (boxEl) {
      boxEl.addEventListener('change', function () {
        var s = readTracker();
        var idx = parseInt(boxEl.getAttribute('data-tracker-done'), 10);
        if (!s.rows[idx]) s.rows[idx] = { done: false, paidDate: '' };
        s.rows[idx].done = boxEl.checked;
        writeTracker(s);
      });
    });
    wrap.querySelectorAll('[data-tracker-date]').forEach(function (dateEl) {
      dateEl.addEventListener('change', function () {
        var s = readTracker();
        var idx = parseInt(dateEl.getAttribute('data-tracker-date'), 10);
        if (!s.rows[idx]) s.rows[idx] = { done: false, paidDate: '' };
        s.rows[idx].paidDate = dateEl.value;
        if (dateEl.value) s.rows[idx].done = true;
        writeTracker(s);
        renderTracker();
      });
    });
  }

  function trackerText() {
    var start = parseDateInput($('schedule_start_date'));
    if (!start) return 'No proposed schedule date chosen yet.';
    var schedule = buildSchedule(start);
    var state = readTracker();
    return schedule
      .map(function (d, i) {
        var row = state.rows[i] || {};
        return (
          'Payment ' +
          (i + 1) +
          ': proposed ' +
          fmtDate(d) +
          (row.done ? '; marked paid' : '; not marked paid') +
          (row.paidDate ? '; date paid ' + row.paidDate : '')
        );
      })
      .join('\n');
  }

  // Saved plans in localStorage.
  function readDrafts() {
    try {
      var raw = localStorage.getItem(DRAFTS_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function writeDrafts(arr) {
    try {
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(arr.slice(0, HISTORY_CAP)));
    } catch (e) {
      /* private mode */
    }
  }

  function collectSession(name) {
    var fields = {};
    SESSION_FIELDS.forEach(function (id) {
      var el = $(id);
      fields[id] = el ? el.value : '';
    });
    var radios = {};
    RADIO_NAMES.forEach(function (n) {
      var checked = document.querySelector('input[name="' + n + '"]:checked');
      radios[n] = checked ? checked.value : '';
    });
    var checks = Array.prototype.slice
      .call(document.querySelectorAll('input[name="exposure_flags"]:checked'))
      .map(function (el) {
        return el.value;
      });
    var mode = $('mode-value');
    var planMap = $('plan_map');
    return {
      name: name || 'Saved plan',
      savedAt: new Date().toISOString(),
      fields: fields,
      radios: radios,
      checks: checks,
      mode: mode ? mode.value : '',
      planMap: planMap ? planMap.value : '',
      lastPlan: lastPlan,
      lastOutput: lastOutputText,
    };
  }

  function applySession(session) {
    if (!session) return;
    Object.keys(session.fields || {}).forEach(function (id) {
      var el = $(id);
      if (el) {
        el.value = session.fields[id];
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    Object.keys(session.radios || {}).forEach(function (name) {
      document.querySelectorAll('input[name="' + name + '"]').forEach(function (r) {
        r.checked = r.value === session.radios[name];
      });
    });
    document.querySelectorAll('input[name="exposure_flags"]').forEach(function (box) {
      box.checked = (session.checks || []).indexOf(box.value) !== -1;
    });
    var planMap = $('plan_map');
    if (planMap) planMap.value = session.planMap || '';
    lastPlan = session.lastPlan || '';
    lastOutputText = session.lastOutput || '';
    if (session.mode) {
      var chip = document.querySelector('#mode-chips .lt-chip[data-mode="' + session.mode + '"]');
      if (chip) chip.click();
    }
    syncPillGroups();
    computeDateMath();
    if (lastOutputText) {
      var out = $('output-text');
      if (out) out.textContent = lastOutputText;
      var dl = $('download-btn');
      if (dl) dl.disabled = false;
    }
  }

  function renderDrafts() {
    var list = $('drafts-list');
    if (!list) return;
    var arr = readDrafts();
    list.innerHTML = '';
    if (!arr.length) {
      list.innerHTML =
        '<li style="font-size: 0.8rem; color: var(--text-faint)">No saved plans yet.</li>';
      return;
    }
    arr.forEach(function (session, idx) {
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hist-item';
      btn.innerHTML =
        '<strong>' +
        escapeHtml(session.name) +
        '</strong>' +
        escapeHtml(new Date(session.savedAt).toLocaleString());
      btn.addEventListener('click', function () {
        applySession(session);
        if (window.LifeTool) LifeTool.toast('Plan loaded');
      });
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'hist-del';
      del.textContent = 'Delete';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        var next = readDrafts();
        next.splice(idx, 1);
        writeDrafts(next);
        renderDrafts();
      });
      li.appendChild(btn);
      li.appendChild(del);
      list.appendChild(li);
    });
  }

  function saveSession() {
    var nameEl = $('draft-name');
    var name = nameEl && nameEl.value.trim() ? nameEl.value.trim() : 'Saved plan';
    var arr = readDrafts();
    arr.unshift(collectSession(name));
    writeDrafts(arr);
    renderDrafts();
    if (window.LifeTool) LifeTool.toast('Plan saved on this device');
  }

  // Past outputs in localStorage.
  function readHistory() {
    try {
      var raw = localStorage.getItem(HISTORY_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function writeHistory(arr) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(arr.slice(0, HISTORY_CAP)));
    } catch (e) {
      /* private mode */
    }
  }

  function modeLabelNow() {
    var mv = $('mode-value');
    var mode = mv ? mv.value : '';
    var chip = document.querySelector('#mode-chips .lt-chip[data-mode="' + mode + '"]');
    return chip ? chip.textContent.trim() : mode;
  }

  function renderHistory() {
    var list = $('past-letters-list');
    if (!list) return;
    var arr = readHistory();
    list.innerHTML = '';
    if (!arr.length) {
      list.innerHTML =
        '<li style="font-size: 0.8rem; color: var(--text-faint)">No outputs yet.</li>';
      return;
    }
    arr.forEach(function (entry) {
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hist-item';
      btn.innerHTML =
        '<strong>' +
        escapeHtml(entry.mode || 'Output') +
        '</strong>' +
        escapeHtml(new Date(entry.savedAt).toLocaleString());
      btn.addEventListener('click', function () {
        var out = $('output-text');
        if (out) out.textContent = entry.text;
        lastOutputText = entry.text;
        var dl = $('download-btn');
        if (dl) dl.disabled = false;
      });
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  function saveOutputToHistory(text) {
    var arr = readHistory();
    arr.unshift({
      mode: modeLabelNow(),
      savedAt: new Date().toISOString(),
      text: text,
    });
    writeHistory(arr);
    renderHistory();
  }

  function intakeFactsText() {
    function val(id) {
      var el = $(id);
      return el && el.value ? el.value : 'not provided';
    }
    return [
      'Loan type: ' + val('loan_type'),
      'Knows holder or servicer: ' + val('holder_known'),
      'Holder or servicer name: ' + val('holder_name'),
      'Situation as reported: ' + val('default_status'),
      'Notice date: ' + val('notice_date'),
      'Last payment date: ' + val('last_payment_date'),
      'Notice details: ' + val('notice_details'),
      'Income band: ' + val('income_band'),
      'Prior history: ' + val('prior_history'),
      'Collection exposure: ' + val('exposure_flags'),
      'Planning goal: ' + val('exit_goal'),
      'Date math: ' + val('date_math'),
    ].join('\n');
  }

  // Plan .txt download.
  function downloadPlanTxt() {
    var planMap = $('plan_map');
    var body = [
      'STUDENT LOAN DEFAULT EXIT PLAN',
      'Planning only. Not financial or legal advice. Confirm status, options, amounts, and dates with StudentAid.gov and your loan holder.',
      '',
      'YOUR FACTS AS ENTERED',
      intakeFactsText(),
      '',
      '9-PAYMENT TRACKER',
      trackerText(),
      '',
      'PLAN MAP',
      planMap && planMap.value ? planMap.value : 'Not generated yet.',
      '',
      'ACTION PLAN',
      lastPlan || lastOutputText || 'Not generated yet.',
      '',
      'FREE OFFICIAL ROUTES',
      'StudentAid.gov account and loan servicer details',
      'Defaulted Loans Support Center: StudentAid.gov/default-support',
      'Default support: 1-800-621-3115 (TTY 1-877-825-9923)',
      'Default Resolution Group: MyEdDebt.ed.gov',
    ].join('\n');
    var blob = new Blob([body], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'student-loan-default-exit-plan.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
    if (window.LifeTool) LifeTool.toast('Plan downloaded');
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (!window.LifeTool) {
      console.error('LifeTool missing');
      return;
    }

    LifeTool.mount({
      toolId: TOOL_ID,
      emptyMessage:
        'Pick your loan type and situation, add your notice and payment dates, then note your income band and prior history so the planner can map your options.',
      fieldIds: [
        'borrower_name',
        'loan_type',
        'holder_known',
        'holder_name',
        'default_status',
        'notice_date',
        'last_payment_date',
        'notice_details',
        'income_band',
        'discretionary_income_estimate',
        'prior_history',
        'exposure_flags',
        'exit_goal',
        'schedule_start_date',
        'date_math',
        'situation_notes',
        'plan_map',
      ],
      modeLabels: {
        'plan-map': 'Plan map',
        'action-plan': 'Action plan',
      },
      modeTips: {
        'plan-map': {
          title: 'Plan map mode',
          body: 'A side by side map of the rehabilitation and consolidation paths from your facts, with open questions flagged. Run this first; the action plan reuses it automatically.',
        },
        'action-plan': {
          title: 'Action plan mode',
          body: 'The full planning artifact: dated next steps, a call script for your loan holder, a document checklist, and tracker notes. If you generated the plan map first, it is included automatically.',
        },
      },
      criticalFields: [
        'loan_type',
        'holder_known',
        'default_status',
        'income_band',
        'prior_history',
        'exit_goal',
      ],
    });

    RADIO_NAMES.concat(['exposure_flags']).forEach(function (n) {
      document.querySelectorAll('input[name="' + n + '"]').forEach(function (r) {
        r.addEventListener('change', syncPillGroups);
      });
    });
    syncPillGroups();

    [
      'notice_date',
      'last_payment_date',
      'schedule_start_date',
      'discretionary_income_estimate',
    ].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('change', computeDateMath);
        el.addEventListener('input', computeDateMath);
      }
    });
    computeDateMath();

    var saveBtn = $('save-draft-btn');
    if (saveBtn) saveBtn.addEventListener('click', saveSession);
    var nameEl = $('draft-name');
    if (nameEl)
      nameEl.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveSession();
        }
      });
    var clearDrafts = $('clear-drafts-btn');
    if (clearDrafts)
      clearDrafts.addEventListener('click', function () {
        if (!confirm('Delete all saved plans on this device?')) return;
        try {
          localStorage.removeItem(DRAFTS_KEY);
        } catch (e) {}
        renderDrafts();
        if (window.LifeTool) LifeTool.toast('Plans cleared');
      });
    renderDrafts();

    var clearTracker = $('clear-tracker-btn');
    if (clearTracker)
      clearTracker.addEventListener('click', function () {
        if (!confirm('Clear the 9-payment tracker on this device?')) return;
        try {
          localStorage.removeItem(TRACKER_KEY);
        } catch (e) {}
        renderTracker();
        if (window.LifeTool) LifeTool.toast('Tracker cleared');
      });

    // Save every generated output; chain plan-map into action-plan.
    document.addEventListener('cs:tool-result', function (e) {
      if (!e || !e.detail || e.detail.toolId !== TOOL_ID) return;
      var out = $(e.detail.outputId || 'output-text');
      var text = out ? out.innerText || out.textContent || '' : '';
      if (!text.trim()) return;
      lastOutputText = text.trim();
      saveOutputToHistory(text);
      var mode = $('mode-value') ? $('mode-value').value : '';
      if (mode === 'plan-map') {
        var h = $('plan_map');
        if (h) {
          h.value = text.trim();
          h.dispatchEvent(new Event('input', { bubbles: true }));
          if (window.LifeTool) LifeTool.toast('Plan map saved: the action plan will use it');
        }
      } else if (mode === 'action-plan') {
        lastPlan = text.trim();
      }
    });

    var clearHist = $('clear-history-btn');
    if (clearHist)
      clearHist.addEventListener('click', function () {
        if (!confirm('Delete all saved outputs on this device?')) return;
        try {
          localStorage.removeItem(HISTORY_KEY);
        } catch (e) {}
        renderHistory();
        if (window.LifeTool) LifeTool.toast('History cleared');
      });
    renderHistory();

    var dlBtn = $('plan-download-btn');
    if (dlBtn) dlBtn.addEventListener('click', downloadPlanTxt);
  });
})();
