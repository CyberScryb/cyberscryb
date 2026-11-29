// ai-snap-recertification-prep-assistant: SNAP recertification
// preparation tool boot. Guided renewal prep: state and
// certification end date entered by the user, household members
// by label only, reported-change flags, interview format and
// dates, deterministic client-side reference-date math from
// entered dates only (timely-filing reference, verification
// references, days remaining, late-window reference), a
// document checklist with have / get / does-not-apply state, a
// deterministic interview prep worksheet, a printable prep
// packet with .txt download, named drafts in localStorage, and
// an optional AI narrative that only organizes user facts with
// placeholders. Preparation only: no submission, no eligibility
// determination, no benefit amount, no outcome prediction, no
// legal citations in generated output, and no help omitting or
// misreporting a change. The tool never asks for a Social
// Security number, full date of birth, case number, or EBT
// card number.
//
// Federal basis verified this build against official sources:
// 7 CFR 273.14 via eCFR (no participation beyond the
// certification period without a new eligibility determination;
// notice of expiration before the first day of the last month;
// timely application by the 15th day of the last month for most
// households, with 15 days from notice receipt for households
// certified for one month or in the second month of a two-month
// period; interview at least once every 12 months for households
// certified for 12 months or less; interviews scheduled so the
// household has at least 10 days after the interview to provide
// verification; minimum 10 days to provide required
// verification; missed-interview notice and a second interview
// on request; 30-day delayed-processing windows after the
// period ends) and the FNS recertification interview scheduling
// memorandum. Income limits and allotment amounts are not
// stated anywhere in this tool; state-varying items are labeled
// verify-with-your-state.
(function () {
  'use strict';

  var TOOL_ID = 'ai-snap-recertification-prep-assistant';
  var HISTORY_KEY = 'cs_lt_letters_' + TOOL_ID;
  var DRAFTS_KEY = 'cs_drafts_' + TOOL_ID;
  var HISTORY_CAP = 20;
  var MONTH_NAMES = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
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

  // ── Date math (deterministic, from user-entered dates only) ──
  function parseDateValue(v) {
    if (!v) return null;
    var parts = String(v).split('-');
    if (parts.length !== 3) return null;
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    var d = parseInt(parts[2], 10);
    if (isNaN(y) || isNaN(m) || isNaN(d)) return null;
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d)
      return null;
    return dt;
  }

  function todayUtc() {
    var n = new Date();
    return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
  }

  function addDays(dt, n) {
    return new Date(dt.getTime() + n * 86400000);
  }

  function diffDays(a, b) {
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  }

  function fmtDate(dt) {
    if (!dt) return '?';
    return MONTH_NAMES[dt.getUTCMonth()] + ' ' + dt.getUTCDate() + ', ' + dt.getUTCFullYear();
  }

  function dayCountWord(n) {
    return n + (n === 1 ? ' day' : ' days');
  }

  function readDates() {
    return {
      certEnd: parseDateValue($('cert_end_date') ? $('cert_end_date').value : ''),
      certLength: $('cert_length') ? $('cert_length').value : '',
      noticeReceived: parseDateValue(
        $('notice_received_date') ? $('notice_received_date').value : ''
      ),
      interviewDate: parseDateValue($('interview_date') ? $('interview_date').value : ''),
      verificationRequested: parseDateValue(
        $('verification_requested_date') ? $('verification_requested_date').value : ''
      ),
    };
  }

  function computeReferences(dates) {
    var today = todayUtc();
    var refs = { today: today, lines: [] };
    if (!dates.certEnd) return refs;
    var end = dates.certEnd;
    refs.daysRemaining = diffDays(end, today);
    refs.timelyFifteenth = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 15));
    refs.lateWindowEnd = addDays(end, 30);
    var shortPeriod = dates.certLength === '1 month' || dates.certLength === '2 months';
    if (shortPeriod && dates.noticeReceived) {
      refs.timelyNotice = addDays(dates.noticeReceived, 15);
    }
    if (dates.interviewDate) {
      refs.interviewPlus10 = addDays(dates.interviewDate, 10);
      refs.interviewGapDays = diffDays(end, dates.interviewDate);
    }
    if (dates.verificationRequested) {
      refs.verificationPlus10 = addDays(dates.verificationRequested, 10);
    }
    return refs;
  }

  function referenceLines(dates, refs) {
    var lines = [];
    if (!dates.certEnd) {
      lines.push(
        'Enter your certification end date from your notice and the reference dates will be counted here.'
      );
      return lines;
    }
    lines.push('Certification end date you entered: ' + fmtDate(dates.certEnd) + '.');
    if (refs.daysRemaining > 0) {
      lines.push(
        'Days remaining until that date, counted from today: ' +
          dayCountWord(refs.daysRemaining) +
          '.'
      );
    } else if (refs.daysRemaining === 0) {
      lines.push('Your entered end date is today.');
    } else {
      lines.push(
        'Your entered end date passed ' +
          dayCountWord(Math.abs(refs.daysRemaining)) +
          ' ago. The late-window reference below may still matter; verify your situation with your state right away.'
      );
    }
    if (refs.timelyNotice) {
      lines.push(
        'Timely-filing reference for a 1 or 2 month certification period: 15 days after the notice date you entered is ' +
          fmtDate(refs.timelyNotice) +
          '. Verify with your state.'
      );
    }
    lines.push(
      'Timely-filing reference for most households: the 15th day of the last month of your certification period is ' +
        fmtDate(refs.timelyFifteenth) +
        '. Your expiration notice states the date by which you must apply to receive uninterrupted benefits; verify it with your state.'
    );
    if (refs.interviewPlus10) {
      lines.push(
        'Verification reference from your interview date: 10 days after ' +
          fmtDate(dates.interviewDate) +
          ' is ' +
          fmtDate(refs.interviewPlus10) +
          '. Interviews are to be scheduled so you have at least 10 days after the interview to provide verification before your period expires.'
      );
      if (refs.interviewGapDays < 10) {
        lines.push(
          'Schedule check: your entered interview date leaves ' +
            dayCountWord(Math.max(refs.interviewGapDays, 0)) +
            ' before your entered end date, fewer than 10 days. Ask your state about the schedule and your verification deadline.'
        );
      }
    }
    if (refs.verificationPlus10) {
      lines.push(
        'Verification reference from the request date you entered: 10 days after ' +
          fmtDate(dates.verificationRequested) +
          ' is ' +
          fmtDate(refs.verificationPlus10) +
          '. You must be allowed a minimum of 10 days; your verification notice states your actual deadline.'
      );
    }
    lines.push(
      'Late-window reference: 30 days after your entered end date is ' +
        fmtDate(refs.lateWindowEnd) +
        '. Applications and missed steps inside that window can still be treated as recertification, with benefits prorated or running from the date the step is completed. Verify with your state.'
    );
    lines.push(
      'Reference math from dates you entered only. Your notices and your state agency control every real deadline.'
    );
    return lines;
  }

  function updateDeadlineBox(dates, refs) {
    var lines = referenceLines(dates, refs);
    var text = lines.join('\n');
    var hidden = $('deadline_math');
    if (hidden) {
      hidden.value = dates.certEnd ? text : '';
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var box = $('deadline-box');
    if (box) {
      box.innerHTML =
        '<strong>Reference dates:</strong> ' + escapeHtml(text).replace(/\n/g, '<br />');
    }
    return text;
  }

  // ── Household rows (labels only) ─────────────────────────
  var ROLE_OPTIONS = [
    'Head of household',
    'Spouse or partner',
    'Child',
    'Other adult',
    'Member age 60 or older',
    'Member with a disability',
    'Other member',
  ];
  var MEMBER_CHANGE_OPTIONS = [
    'No change',
    'Moved in since last certification',
    'Moved out since last certification',
    'New baby',
    'Turned 18',
    'Other change (note below)',
  ];

  function makeInput(type, cls, placeholder, label) {
    var input = document.createElement('input');
    input.type = type;
    input.className = 'lt-input ' + cls;
    if (placeholder) input.placeholder = placeholder;
    if (label) input.setAttribute('aria-label', label);
    input.setAttribute('autocomplete', 'off');
    return input;
  }

  function makeField(labelText, control) {
    var wrap = document.createElement('div');
    wrap.className = 'lt-field';
    var label = document.createElement('label');
    label.className = 'lt-label';
    label.textContent = labelText;
    wrap.appendChild(label);
    wrap.appendChild(control);
    return wrap;
  }

  function makeSelect(cls, options, label, value) {
    var select = document.createElement('select');
    select.className = 'lt-input ' + cls;
    if (label) select.setAttribute('aria-label', label);
    options.forEach(function (opt) {
      var o = document.createElement('option');
      o.textContent = opt;
      o.value = opt;
      select.appendChild(o);
    });
    if (value) select.value = value;
    return select;
  }

  function addHouseholdRow(data) {
    var list = $('household-list');
    if (!list) return;
    data = data || {};
    var row = document.createElement('div');
    row.className = 'tl-row';

    var head = document.createElement('div');
    head.className = 'tl-row-head';
    var title = document.createElement('span');
    title.textContent = 'Household member';
    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'tl-del';
    del.setAttribute('aria-label', 'Remove this household member');
    del.textContent = '\u00d7';
    del.addEventListener('click', function () {
      row.remove();
      refreshAll();
    });
    head.appendChild(title);
    head.appendChild(del);
    row.appendChild(head);

    var labelInput = makeInput(
      'text',
      'hh-label-input',
      'Label only, e.g. Me, Partner, Child 1',
      'Household member label'
    );
    labelInput.value = data.label || '';
    row.appendChild(makeField('Label', labelInput));

    var pair = document.createElement('div');
    pair.className = 'lt-row';
    pair.appendChild(
      makeField(
        'Role',
        makeSelect('hh-role-input', ROLE_OPTIONS, 'Household member role', data.role)
      )
    );
    pair.appendChild(
      makeField(
        'Change since last certification',
        makeSelect('hh-change-input', MEMBER_CHANGE_OPTIONS, 'Household member change', data.change)
      )
    );
    row.appendChild(pair);

    row.querySelectorAll('input, select').forEach(function (el) {
      el.addEventListener('input', refreshAll);
      el.addEventListener('change', refreshAll);
    });
    list.appendChild(row);
  }

  function setHouseholdRows(items) {
    var list = $('household-list');
    if (!list) return;
    list.innerHTML = '';
    (items && items.length ? items : [{}]).forEach(function (item) {
      addHouseholdRow(item);
    });
  }

  function readHousehold() {
    var rows = [];
    document.querySelectorAll('#household-list .tl-row').forEach(function (row) {
      function val(cls) {
        var el = row.querySelector('.' + cls);
        return el ? el.value.trim() : '';
      }
      var entry = {
        label: val('hh-label-input'),
        role: val('hh-role-input'),
        change: val('hh-change-input'),
      };
      entry.touched = !!(entry.label || entry.change !== 'No change');
      rows.push(entry);
    });
    return rows;
  }

  function householdLine(entry) {
    var line = (entry.label || '(label missing)') + ' (' + (entry.role || 'role not picked') + ')';
    if (entry.change && entry.change !== 'No change') line += '; change: ' + entry.change;
    else line += '; no member change flagged';
    return line;
  }

  function summarizeHousehold() {
    var entries = readHousehold().filter(function (e) {
      return e.touched;
    });
    var hidden = $('household_summary');
    if (hidden) {
      hidden.value = entries.map(householdLine).join(' | ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return entries;
  }

  // ── Change flags ─────────────────────────────────────────
  function readChanges() {
    var checked = [];
    document.querySelectorAll('.change-check').forEach(function (el) {
      if (el.checked) checked.push(el.value);
    });
    return checked;
  }

  function summarizeChanges() {
    var checked = readChanges();
    var hidden = $('changes_summary');
    if (hidden) {
      hidden.value = checked.join('; ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return checked;
  }

  // ── Interview summary ────────────────────────────────────
  function syncPillGroup(name, hiddenId) {
    var checked = document.querySelector('input[name="' + name + '"]:checked');
    var hidden = $(hiddenId);
    if (hidden) {
      hidden.value = checked ? checked.value : '';
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return checked ? checked.value : '';
  }

  function summarizeInterview(dates) {
    var format = syncPillGroup('interview_format', 'interview_format');
    var parts = [];
    if (format) parts.push('Format: ' + format);
    if (dates.interviewDate) parts.push('Interview date entered: ' + fmtDate(dates.interviewDate));
    if (dates.verificationRequested)
      parts.push('Verification request date entered: ' + fmtDate(dates.verificationRequested));
    var hidden = $('interview_summary');
    if (hidden) {
      hidden.value = parts.join('; ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return { format: format, parts: parts };
  }

  // ── Document checklist (have / get / does not apply) ─────
  function readDocuments() {
    var docs = [];
    document.querySelectorAll('.doc-status').forEach(function (el) {
      docs.push({ name: el.getAttribute('data-doc') || '', status: el.value });
    });
    return docs;
  }

  function summarizeDocuments() {
    var docs = readDocuments();
    var have = [];
    var get = [];
    var na = [];
    var unchecked = [];
    docs.forEach(function (d) {
      if (d.status === 'Have it') have.push(d.name);
      else if (d.status === 'Need to get it') get.push(d.name);
      else if (d.status === 'Does not apply') na.push(d.name);
      else unchecked.push(d.name);
    });
    var hidden = $('documents_summary');
    if (hidden) {
      hidden.value =
        'Have it: ' +
        (have.length ? have.join('; ') : 'none marked yet') +
        '. Need to get it: ' +
        (get.length ? get.join('; ') : 'none marked yet') +
        '. Does not apply: ' +
        (na.length ? na.join('; ') : 'none marked yet') +
        '. Not checked yet: ' +
        (unchecked.length ? unchecked.join('; ') : 'none');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return { docs: docs, have: have, get: get, na: na, unchecked: unchecked };
  }

  // ── Interview prep worksheet (deterministic) ─────────────
  var TOPIC_DOCS = {
    'Income amount changed': 'Earned income: recent pay stubs or employer letter',
    'Job started or ended': 'Earned income: recent pay stubs or employer letter',
    'Work hours changed': 'Earned income: recent pay stubs or employer letter',
    'New income source (benefits, pension, child support received, or other)':
      'Other income: benefit award letters, unemployment, pension, child support received',
    'Rent or mortgage changed':
      'Rent or mortgage proof: lease, rent receipt, or mortgage statement',
    'Utility costs changed': 'Utility bills',
    'Moved or address changed': 'Proof of current address',
    'Household size changed': 'Proof of identity for household members applying',
    'Dependent care costs changed': 'Dependent care receipts',
    'Medical costs changed for a member age 60 or older or with a disability':
      'Medical costs for members age 60 or older or with a disability',
    'Child support paid changed': 'Child support paid: court order and proof of payment',
  };

  var TOPIC_QUESTIONS = {
    'Income amount changed': 'Has your income changed since your last certification?',
    'Job started or ended': 'Has anyone in the household started or ended a job?',
    'Work hours changed': 'Have work hours changed for anyone in the household?',
    'New income source (benefits, pension, child support received, or other)':
      'Does anyone have a new source of income, such as benefits, a pension, or child support received?',
    'Rent or mortgage changed': 'Has your rent or mortgage amount changed?',
    'Utility costs changed': 'Have your utility costs changed?',
    'Moved or address changed': 'Are you still at the same address?',
    'Household size changed': 'Has anyone moved into or out of your household?',
    'Dependent care costs changed': 'Have dependent care costs changed?',
    'Medical costs changed for a member age 60 or older or with a disability':
      'Does anyone age 60 or older or with a disability have medical costs to report?',
    'Child support paid changed': 'Has child support paid by a household member changed?',
  };

  function docStatusFor(name, docInfo) {
    var found = 'Not checked yet';
    docInfo.docs.forEach(function (d) {
      if (d.name === name) found = d.status;
    });
    return found;
  }

  function buildWorksheetText(household, changes, docInfo, interview, dates) {
    var lines = [];
    lines.push('INTERVIEW PREP WORKSHEET (built from your entries)');
    lines.push(
      'The interview verifies that the information on your recertification application is accurate and current. Be ready to answer plainly and truthfully; verify the topics with your state.'
    );
    if (interview.format) lines.push('Interview format you picked: ' + interview.format + '.');
    if (dates.interviewDate)
      lines.push('Interview date you entered: ' + fmtDate(dates.interviewDate) + '.');
    lines.push('');
    lines.push('Household topics:');
    if (household.length) {
      household.forEach(function (e) {
        lines.push('- ' + householdLine(e) + '.');
        if (e.change && e.change !== 'No change') {
          lines.push(
            '  Be ready to explain this change and the month it happened. Your words: __________'
          );
        }
      });
    } else {
      lines.push('- No household labels entered yet. Add one row per household member.');
    }
    lines.push('');
    lines.push('Change topics you flagged:');
    var flagged = changes.filter(function (c) {
      return c !== 'No changes since my last certification';
    });
    if (flagged.length) {
      flagged.forEach(function (c) {
        lines.push('- Topic: ' + c + '.');
        if (TOPIC_QUESTIONS[c]) lines.push('  Likely question: ' + TOPIC_QUESTIONS[c]);
        lines.push('  What changed and when: __________');
        if (TOPIC_DOCS[c]) {
          lines.push(
            '  Supporting document: ' +
              TOPIC_DOCS[c] +
              ' (checklist status: ' +
              docStatusFor(TOPIC_DOCS[c], docInfo) +
              ').'
          );
        }
      });
    } else if (changes.indexOf('No changes since my last certification') !== -1) {
      lines.push(
        '- You flagged no changes. Be ready to confirm that your household, income, address, and expenses are unchanged, and bring the documents your state asks for.'
      );
    } else {
      lines.push('- No changes flagged yet. Flag every change since your last certification.');
    }
    lines.push('');
    lines.push('Documents still to get:');
    if (docInfo.get.length) {
      docInfo.get.forEach(function (name) {
        lines.push('- ' + name + '.');
      });
    } else {
      lines.push('- None marked as need to get it yet.');
    }
    if (docInfo.unchecked.length) {
      lines.push(
        'Not checked yet (' +
          docInfo.unchecked.length +
          ' items): mark each document have it, need to get it, or does not apply.'
      );
    }
    lines.push('');
    lines.push(
      'Bring or have ready: your recertification form or confirmation, the documents your state requested, and a way to write down any new deadline the interviewer gives you. If you miss the interview, ask for another one right away.'
    );
    return lines.join('\n');
  }

  // ── Prep checks ──────────────────────────────────────────
  function buildChecksText(dates, refs, household, changes, docInfo, interview) {
    var lines = [];
    var state = $('snap_state') ? $('snap_state').value : '';
    lines.push(
      'State: ' + (state || 'not picked yet (pick your state to label state-specific steps)')
    );
    if (dates.certEnd) {
      lines.push('Certification end date entered: ' + fmtDate(dates.certEnd) + '.');
      if (refs.daysRemaining >= 0) {
        lines.push('Days remaining: ' + dayCountWord(refs.daysRemaining) + '.');
      } else {
        lines.push(
          'Entered end date passed ' +
            dayCountWord(Math.abs(refs.daysRemaining)) +
            ' ago. Act now and verify your options with your state.'
        );
      }
      lines.push(
        'Timely-filing reference (15th of last month): ' + fmtDate(refs.timelyFifteenth) + '.'
      );
      if (refs.timelyNotice) {
        lines.push(
          'Timely-filing reference (15 days after notice date entered): ' +
            fmtDate(refs.timelyNotice) +
            '.'
        );
      }
      if (refs.interviewPlus10) {
        lines.push('Interview plus 10 days reference: ' + fmtDate(refs.interviewPlus10) + '.');
        if (refs.interviewGapDays < 10) {
          lines.push(
            'Fix: your entered interview date leaves fewer than 10 days before your entered end date. Ask your state about scheduling and your verification deadline.'
          );
        }
      }
      if (refs.verificationPlus10) {
        lines.push(
          'Verification request plus 10 days reference: ' + fmtDate(refs.verificationPlus10) + '.'
        );
      }
      lines.push(
        'Late-window reference (end date plus 30 days): ' + fmtDate(refs.lateWindowEnd) + '.'
      );
    } else {
      lines.push(
        'Fix: enter your certification end date from your notice so the dates can be counted.'
      );
    }
    lines.push(
      'Household: ' +
        household.length +
        (household.length === 1 ? ' member label entered.' : ' member labels entered.')
    );
    household.forEach(function (e) {
      if (!e.label) lines.push('Fix: a household row has no label yet.');
      if (e.change && e.change !== 'No change') {
        lines.push(
          'Member change to explain: ' + (e.label || '(label missing)') + ' - ' + e.change + '.'
        );
      }
    });
    var flagged = changes.filter(function (c) {
      return c !== 'No changes since my last certification';
    });
    if (flagged.length && changes.indexOf('No changes since my last certification') !== -1) {
      lines.push(
        'Fix: you flagged both changes and no changes. Uncheck no changes so every change stays visible.'
      );
    }
    lines.push(
      'Changes flagged: ' + (changes.length ? changes.join('; ') : 'none flagged yet') + '.'
    );
    lines.push(
      'Documents: ' +
        docInfo.have.length +
        ' have it, ' +
        docInfo.get.length +
        ' need to get it, ' +
        docInfo.na.length +
        ' does not apply, ' +
        docInfo.unchecked.length +
        ' not checked yet.'
    );
    docInfo.get.forEach(function (name) {
      lines.push('Still to get: ' + name + '.');
    });
    lines.push(
      'Interview: ' +
        (interview.format || 'format not picked yet') +
        (dates.interviewDate ? ', date entered ' + fmtDate(dates.interviewDate) : '') +
        '.'
    );
    lines.push(
      'Checks counted from your entered dates and facts only. Your notices and your state agency control every real deadline and document list.'
    );
    return lines.join('\n');
  }

  function refreshAll() {
    var dates = readDates();
    var refs = computeReferences(dates);
    updateDeadlineBox(dates, refs);
    var household = summarizeHousehold();
    var changes = summarizeChanges();
    var interview = summarizeInterview(dates);
    var docInfo = summarizeDocuments();
    var checks = buildChecksText(dates, refs, household, changes, docInfo, interview);
    var box = $('checks-box');
    if (box) box.textContent = checks;
    var hidden = $('prep_checks');
    if (hidden) {
      hidden.value = checks;
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var worksheet = buildWorksheetText(household, changes, docInfo, interview, dates);
    var wbox = $('worksheet-box');
    if (wbox) wbox.textContent = worksheet;
    var whidden = $('worksheet_summary');
    if (whidden) {
      whidden.value = worksheet;
      whidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return {
      dates: dates,
      refs: refs,
      household: household,
      changes: changes,
      interview: interview,
      docInfo: docInfo,
      checks: checks,
      worksheet: worksheet,
    };
  }

  // ── Prep packet (deterministic, built on this device) ────
  var lastPacket = '';
  var lastOutputText = '';

  function buildPacketText() {
    var state = refreshAll();
    var dates = state.dates;
    var refs = state.refs;
    var notesEl = $('tool-input');
    var notes = notesEl ? notesEl.value.trim() : '';
    var stateName = $('snap_state') ? $('snap_state').value : '';
    var lines = [];
    lines.push('SNAP RECERTIFICATION PREP PACKET');
    lines.push('Generated ' + new Date().toLocaleString() + ' with cyberscryb.com');
    lines.push('Preparation only. This packet does not submit a renewal or decide benefits.');
    lines.push('');
    lines.push('=== YOUR DATES AND REFERENCE MATH ===');
    lines.push('State: ' + (stateName || '(not picked yet)'));
    referenceLines(dates, refs).forEach(function (l) {
      lines.push(l);
    });
    lines.push('');
    lines.push('=== HOUSEHOLD (LABELS ONLY) ===');
    if (state.household.length) {
      state.household.forEach(function (e) {
        lines.push('- ' + householdLine(e));
      });
    } else {
      lines.push('(no household labels entered yet)');
    }
    lines.push('');
    lines.push('=== CHANGES TO REPORT ===');
    if (state.changes.length) {
      state.changes.forEach(function (c) {
        lines.push('- ' + c);
      });
    } else {
      lines.push('(no changes flagged yet)');
    }
    lines.push(
      'Report every change truthfully. Verify with your state what must be reported and when.'
    );
    lines.push('');
    lines.push('=== INTERVIEW ===');
    lines.push('Format: ' + (state.interview.format || '(not picked yet)'));
    lines.push(
      'Interview date entered: ' +
        (dates.interviewDate ? fmtDate(dates.interviewDate) : '(not entered)')
    );
    lines.push(
      'Verification request date entered: ' +
        (dates.verificationRequested ? fmtDate(dates.verificationRequested) : '(not entered)')
    );
    lines.push(
      'If you miss the interview, ask for another one right away; rescheduling is your responsibility.'
    );
    lines.push('');
    lines.push('=== DOCUMENT CHECKLIST ===');
    lines.push(
      'Have it: ' + (state.docInfo.have.length ? state.docInfo.have.join('; ') : 'none marked yet')
    );
    lines.push(
      'Need to get it: ' +
        (state.docInfo.get.length ? state.docInfo.get.join('; ') : 'none marked yet')
    );
    lines.push(
      'Does not apply: ' +
        (state.docInfo.na.length ? state.docInfo.na.join('; ') : 'none marked yet')
    );
    lines.push(
      'Not checked yet: ' +
        (state.docInfo.unchecked.length ? state.docInfo.unchecked.join('; ') : 'none')
    );
    lines.push(
      'Your state notice of required verification names the exact documents and deadline.'
    );
    lines.push('');
    lines.push('=== PREP CHECKS ===');
    lines.push(state.checks);
    lines.push('');
    lines.push('=== INTERVIEW PREP WORKSHEET ===');
    lines.push(state.worksheet);
    if (notes) {
      lines.push('');
      lines.push('=== YOUR FACTUAL NOTES ===');
      lines.push(notes);
    }
    if (lastOutputText) {
      lines.push('');
      lines.push('=== GENERATED OUTPUT ===');
      lines.push(lastOutputText);
    }
    lines.push('');
    lines.push(
      'Preparation only: not legal advice, no eligibility decision, no benefit amount, and no outcome prediction. File through your state portal or local office, report every change truthfully, and verify deadlines with your state agency.'
    );
    return lines.join('\n');
  }

  function buildPacket() {
    lastPacket = buildPacketText();
    var out = $('packet-text');
    if (out) {
      out.textContent = lastPacket;
      out.style.whiteSpace = 'pre-wrap';
    }
    if (window.LifeTool) LifeTool.toast('Prep packet built on this device');
  }

  function downloadPacketTxt() {
    if (!lastPacket) buildPacket();
    if (!lastPacket) return;
    var blob = new Blob([lastPacket], { type: 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'snap-recertification-prep-packet.txt';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    if (window.LifeTool) LifeTool.toast('Packet downloaded');
  }

  // ── Named drafts (this device) ───────────────────────────
  function readDrafts() {
    try {
      var raw = localStorage.getItem(DRAFTS_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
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
    var docStatuses = {};
    document.querySelectorAll('.doc-status').forEach(function (el) {
      docStatuses[el.getAttribute('data-doc') || ''] = el.value;
    });
    return {
      name: name,
      date: new Date().toISOString(),
      mode: $('mode-value') ? $('mode-value').value : '',
      state: $('snap_state') ? $('snap_state').value : '',
      certEndDate: $('cert_end_date') ? $('cert_end_date').value : '',
      certLength: $('cert_length') ? $('cert_length').value : '',
      noticeReceivedDate: $('notice_received_date') ? $('notice_received_date').value : '',
      interviewDate: $('interview_date') ? $('interview_date').value : '',
      verificationRequestedDate: $('verification_requested_date')
        ? $('verification_requested_date').value
        : '',
      interviewFormat: syncPillGroup('interview_format', 'interview_format'),
      household: readHousehold().map(function (e) {
        return { label: e.label, role: e.role, change: e.change };
      }),
      changes: readChanges(),
      docStatuses: docStatuses,
      notes: $('tool-input') ? $('tool-input').value : '',
      packet: lastPacket,
      output: lastOutputText,
    };
  }

  function applySession(session) {
    if (!session) return;
    function setVal(id, v) {
      var el = $(id);
      if (el) el.value = v || '';
    }
    setVal('snap_state', session.state);
    setVal('cert_end_date', session.certEndDate);
    setVal('cert_length', session.certLength);
    setVal('notice_received_date', session.noticeReceivedDate);
    setVal('interview_date', session.interviewDate);
    setVal('verification_requested_date', session.verificationRequestedDate);
    if (session.interviewFormat) {
      var radio = document.querySelector(
        'input[name="interview_format"][value="' + session.interviewFormat + '"]'
      );
      if (radio) radio.checked = true;
    }
    setHouseholdRows(session.household || []);
    document.querySelectorAll('.change-check').forEach(function (el) {
      el.checked = (session.changes || []).indexOf(el.value) !== -1;
    });
    document.querySelectorAll('.doc-status').forEach(function (el) {
      var saved = (session.docStatuses || {})[el.getAttribute('data-doc') || ''];
      if (saved) el.value = saved;
    });
    var notesEl = $('tool-input');
    if (notesEl) {
      notesEl.value = session.notes || '';
      notesEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (session.mode) {
      var chip = document.querySelector('#mode-chips .lt-chip[data-mode="' + session.mode + '"]');
      if (chip) chip.click();
    }
    lastPacket = session.packet || '';
    var packetOut = $('packet-text');
    if (packetOut && lastPacket) {
      packetOut.textContent = lastPacket;
      packetOut.style.whiteSpace = 'pre-wrap';
    }
    lastOutputText = session.output || '';
    if (lastOutputText) {
      var out = $('output-text');
      if (out) {
        out.textContent = lastOutputText;
        out.style.whiteSpace = 'pre-wrap';
        var dl = $('download-btn');
        if (dl) dl.disabled = false;
      }
    }
    refreshAll();
    if (window.LifeTool) LifeTool.toast('Draft loaded: ' + session.name);
  }

  function renderDrafts() {
    var list = $('drafts-list');
    if (!list) return;
    var arr = readDrafts();
    list.innerHTML = '';
    if (!arr.length) {
      var li = document.createElement('li');
      li.style.cssText = 'font-size:0.8rem;color:var(--text-faint);';
      li.textContent = 'No saved drafts yet.';
      list.appendChild(li);
      return;
    }
    arr.forEach(function (session, idx) {
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hist-item';
      var title = document.createElement('strong');
      var d = new Date(session.date);
      title.textContent =
        session.name + ' \u00b7 ' + (isNaN(d.getTime()) ? '' : d.toLocaleDateString());
      var ex = document.createElement('span');
      ex.textContent =
        (session.state ? session.state + ', ' : '') +
        (session.household ? session.household.length : 0) +
        ' household labels';
      btn.appendChild(title);
      btn.appendChild(ex);
      btn.addEventListener('click', function () {
        applySession(session);
      });
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'hist-del';
      del.textContent = 'Delete this draft';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        var cur = readDrafts();
        cur.splice(idx, 1);
        writeDrafts(cur);
        renderDrafts();
        if (window.LifeTool) LifeTool.toast('Draft deleted');
      });
      li.appendChild(btn);
      li.appendChild(del);
      list.appendChild(li);
    });
  }

  function saveSession() {
    var nameEl = $('draft-name');
    var name = nameEl ? nameEl.value.trim() : '';
    if (!name) {
      if (window.LifeTool) LifeTool.toast('Name the draft first');
      else alert('Name the draft first.');
      if (nameEl) nameEl.focus();
      return;
    }
    var arr = readDrafts();
    var existing = -1;
    arr.forEach(function (s, i) {
      if (s.name === name) existing = i;
    });
    var session = collectSession(name);
    if (existing >= 0) arr[existing] = session;
    else arr.unshift(session);
    writeDrafts(arr);
    renderDrafts();
    if (nameEl) nameEl.value = '';
    if (window.LifeTool) LifeTool.toast('Draft saved on this device');
  }

  // ── Past outputs history (this device) ───────────────────
  function readHistory() {
    try {
      var raw = localStorage.getItem(HISTORY_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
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
      var li = document.createElement('li');
      li.style.cssText = 'font-size:0.8rem;color:var(--text-faint);';
      li.textContent = 'No outputs yet.';
      list.appendChild(li);
      return;
    }
    arr.forEach(function (entry) {
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hist-item';
      var title = document.createElement('strong');
      var d = new Date(entry.date);
      title.textContent =
        (entry.mode || 'Output') +
        ' \u00b7 ' +
        (isNaN(d.getTime()) ? '' : d.toLocaleDateString()) +
        ' \u00b7 ' +
        (entry.words ? entry.words + ' words' : '');
      var ex = document.createElement('span');
      ex.textContent = entry.excerpt || '';
      btn.appendChild(title);
      btn.appendChild(ex);
      btn.addEventListener('click', function () {
        var out = $('output-text');
        if (out && entry.text) {
          out.textContent = entry.text;
          out.style.whiteSpace = 'pre-wrap';
          out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          var dl = $('download-btn');
          if (dl) dl.disabled = false;
          lastOutputText = entry.text;
          if (window.LifeTool) LifeTool.toast('Loaded from history');
        }
      });
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  function saveOutputToHistory(text) {
    if (!text || !text.trim()) return;
    var arr = readHistory();
    var clean = text.trim();
    arr.unshift({
      date: new Date().toISOString(),
      mode: modeLabelNow(),
      words: clean.split(/\s+/).filter(Boolean).length,
      excerpt: clean.slice(0, 160) + (clean.length > 160 ? '\u2026' : ''),
      text: clean,
    });
    writeHistory(arr);
    renderHistory();
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (!window.LifeTool) {
      console.error('LifeTool missing');
      return;
    }

    LifeTool.mount({
      toolId: TOOL_ID,
      emptyMessage:
        'Pick your state, enter your certification end date, and list your household by label so the reference dates, checklist, and worksheet can be counted.',
      fieldIds: [
        'snap_state',
        'cert_end_date',
        'cert_length',
        'notice_received_date',
        'deadline_math',
        'household_summary',
        'changes_summary',
        'interview_summary',
        'documents_summary',
        'prep_checks',
        'worksheet_summary',
      ],
      modeLabels: {
        'prep-packet': 'Prep packet narrative',
        'interview-worksheet': 'Interview worksheet',
      },
      modeTips: {
        'prep-packet': {
          title: 'Prep packet narrative mode',
          body: 'A narrative companion to the on-device packet: your dates, household and changes, document status, and interview prep in order, with placeholders for anything still missing. Dates are taken as given, never recomputed.',
        },
        'interview-worksheet': {
          title: 'Interview worksheet mode',
          body: 'Organizes your own facts into an interview worksheet: each change topic, what changed and when, the documents that support it, and space for your own words. Anything missing stays a placeholder.',
        },
      },
      criticalFields: ['snap_state', 'cert_end_date', 'household_summary'],
    });

    document.querySelectorAll('input[name="interview_format"]').forEach(function (r) {
      r.addEventListener('change', refreshAll);
    });

    [
      'snap_state',
      'cert_end_date',
      'cert_length',
      'notice_received_date',
      'interview_date',
      'verification_requested_date',
    ].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('change', refreshAll);
        el.addEventListener('input', refreshAll);
      }
    });

    var addBtn = $('household-add');
    if (addBtn)
      addBtn.addEventListener('click', function () {
        addHouseholdRow({});
        refreshAll();
      });
    setHouseholdRows([]);

    document.querySelectorAll('.change-check').forEach(function (el) {
      el.addEventListener('change', refreshAll);
    });
    document.querySelectorAll('.doc-status').forEach(function (el) {
      el.addEventListener('change', refreshAll);
      el.addEventListener('input', refreshAll);
    });

    refreshAll();

    var clearBtn = $('clear-form-btn');
    if (clearBtn)
      clearBtn.addEventListener('click', function () {
        setTimeout(refreshAll, 50);
      });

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
        if (!confirm('Delete all saved drafts on this device?')) return;
        try {
          localStorage.removeItem(DRAFTS_KEY);
        } catch (e) {}
        renderDrafts();
        if (window.LifeTool) LifeTool.toast('Drafts cleared');
      });
    renderDrafts();

    document.addEventListener('cs:tool-result', function (e) {
      if (!e || !e.detail || e.detail.toolId !== TOOL_ID) return;
      var out = $(e.detail.outputId || 'output-text');
      var text = out ? out.innerText || out.textContent || '' : '';
      if (!text.trim()) return;
      lastOutputText = text.trim();
      saveOutputToHistory(text);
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

    var buildBtn = $('packet-build-btn');
    if (buildBtn) buildBtn.addEventListener('click', buildPacket);
    var dlBtn = $('packet-download-btn');
    if (dlBtn) dlBtn.addEventListener('click', downloadPacketTxt);
  });
})();
