// ai-medicaid-renewal-prep-assistant: Medicaid renewal prep tool boot.
// Guided prep workflow: a notice-situation intake, user-entered
// notice and return-by dates with deterministic date math, a
// household-change worksheet, income-change flags in bands, a
// generic document checklist tied to the notice situation, a
// printable prep packet with .txt download, named drafts in
// localStorage, and an optional AI summary and change worksheet
// that only organize user facts with placeholders. Preparation
// only: no eligibility call, no outcome prediction, and no
// benefit amounts. The state decides. The tool never asks for a
// Social Security number, Medicaid ID, case number, date of
// birth, or exact income figures.
//
// Verified facts used in this tool (2026-12-03 run, Medicaid.gov
// and CMS): Medicaid renews on a 12-month cycle; the state first
// tries an automatic (ex parte) renewal from data it already has,
// and if the notice is accurate no sign or return is needed; if
// the data is not enough, a prepopulated renewal form is sent
// with a minimum of 30 days to respond, returnable by mail, in
// person, online, or phone; paperwork and procedural loss is the
// top stall; forms, portals, and document requests vary by
// state. Per-state document lists, portal names, phone numbers,
// reconsideration windows, and 2027 rule specifics are NOT stated
// here; anything like that is labeled verify with your state.
(function () {
  'use strict';

  var TOOL_ID = 'ai-medicaid-renewal-prep-assistant';
  var HISTORY_KEY = 'cs_lt_letters_' + TOOL_ID;
  var DRAFTS_KEY = 'cs_drafts_' + TOOL_ID;
  var HISTORY_CAP = 20;
  var MAX_WORKSHEET_ROWS = 12;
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

  // Full state-name list. The state select is generated from
  // this list so multi-word names stay whole.
  var STATE_NAMES = [
    'Alabama',
    'Alaska',
    'American Samoa',
    'Arizona',
    'Arkansas',
    'California',
    'Colorado',
    'Connecticut',
    'Delaware',
    'District of Columbia',
    'Florida',
    'Georgia',
    'Guam',
    'Hawaii',
    'Idaho',
    'Illinois',
    'Indiana',
    'Iowa',
    'Kansas',
    'Kentucky',
    'Louisiana',
    'Maine',
    'Maryland',
    'Massachusetts',
    'Michigan',
    'Minnesota',
    'Mississippi',
    'Missouri',
    'Montana',
    'Nebraska',
    'Nevada',
    'New Hampshire',
    'New Jersey',
    'New Mexico',
    'New York',
    'North Carolina',
    'North Dakota',
    'Northern Mariana Islands',
    'Ohio',
    'Oklahoma',
    'Oregon',
    'Pennsylvania',
    'Puerto Rico',
    'Rhode Island',
    'South Carolina',
    'South Dakota',
    'Tennessee',
    'Texas',
    'U.S. Virgin Islands',
    'Utah',
    'Vermont',
    'Virginia',
    'Washington',
    'West Virginia',
    'Wisconsin',
    'Wyoming',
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

  function buildStateOptions() {
    var select = $('medicaid_state');
    if (!select) return;
    var current = select.value;
    select.innerHTML = '';
    var placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select your state';
    select.appendChild(placeholder);
    STATE_NAMES.forEach(function (name) {
      var o = document.createElement('option');
      o.textContent = name;
      o.value = name;
      select.appendChild(o);
    });
    if (current) select.value = current;
  }

  // Date math (deterministic, from user-entered dates only)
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

  function diffDays(a, b) {
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  }

  function addDays(dt, n) {
    return new Date(dt.getTime() + n * 86400000);
  }

  function fmtDate(dt) {
    if (!dt) return '?';
    return MONTH_NAMES[dt.getUTCMonth()] + ' ' + dt.getUTCDate() + ', ' + dt.getUTCFullYear();
  }

  function dayCountWord(n) {
    return n + (n === 1 ? ' day' : ' days');
  }

  function daysUntilText(days) {
    if (days === null || days === undefined) return 'no date entered yet';
    if (days > 0) return dayCountWord(days) + ' from today';
    if (days === 0) return 'today';
    return dayCountWord(Math.abs(days)) + ' ago';
  }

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

  function rowHead(titleText, removeLabel, row) {
    var head = document.createElement('div');
    head.className = 'tl-row-head';
    var title = document.createElement('span');
    title.textContent = titleText;
    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'tl-del';
    del.setAttribute('aria-label', removeLabel);
    del.textContent = '\u00d7';
    del.addEventListener('click', function () {
      row.remove();
      refreshAll();
    });
    head.appendChild(title);
    head.appendChild(del);
    return head;
  }

  // Notice situation guidance (generic process facts only)
  var SITUATION_GUIDANCE = {
    'Auto-renewed notice received':
      'Your state renewed you automatically from data it already had. Read the notice line by line: if everything in it is accurate, no sign or return is needed. If anything is wrong or has changed, report the correction the way your notice directs. Keep the notice with your records.',
    'Renewal form sent':
      'Your state could not renew you automatically, so it sent a prepopulated form with what it has on file. Review every line, correct anything that changed, sign and date it, and return it by the date printed on your notice with any documents your state asks for. The form can be returned by mail, in person, online, or phone; your notice says which routes your state accepts.',
    'No notice yet':
      'Renewal runs on a 12-month cycle and your state starts it, so a notice may still be on its way. Make sure your state has your current mailing address and contact information, watch your mail, and start gathering the generic documents below so you are ready when the notice arrives. Verify your renewal timing with your state agency.',
    'Not sure':
      'Find your most recent Medicaid notice and read what it asks for: a notice saying coverage continues points to the automatic path, while a form to complete and return points to the form path. If you cannot find a notice, contact your state agency or check your state portal to confirm where your renewal stands. Verify with your state before acting on a guess.',
  };

  function situationNow() {
    var el = $('notice_situation');
    return el ? el.value : '';
  }

  function summarizeSituation() {
    var situation = situationNow();
    var box = $('situation-box');
    if (box) {
      var text =
        SITUATION_GUIDANCE[situation] ||
        'Pick what you received and the matching prep steps will appear here. Your state first tries to renew you automatically from data it already has; if it cannot, it sends a prepopulated form. Your notice controls every deadline.';
      box.innerHTML = '<strong>Your situation:</strong> ' + escapeHtml(text);
    }
    return situation;
  }

  // Date lines from entered dates only. The 30-day figure is a
  // labeled reference, never the user's deadline.
  function dateLines() {
    var lines = [];
    var today = todayUtc();
    var notice = parseDateValue($('notice_date') ? $('notice_date').value : '');
    var returnBy = parseDateValue($('return_by_date') ? $('return_by_date').value : '');
    if (!notice && !returnBy) {
      lines.push(
        'Enter the notice date and the return-by date printed on your notice, and the day counts will appear here. Date math runs from dates you entered only; your notice controls your real deadline.'
      );
      return lines;
    }
    if (notice) {
      lines.push(
        'Notice date you entered: ' +
          fmtDate(notice) +
          ' (' +
          daysUntilText(diffDays(notice, today)) +
          ').'
      );
      var reference = addDays(notice, 30);
      lines.push(
        'Reference only: 30 days after your entered notice date is ' +
          fmtDate(reference) +
          '. States give a minimum of 30 days to respond to a renewal form. This reference date is not your deadline; the return-by date printed on your notice controls.'
      );
    } else {
      lines.push('Notice date: not entered yet.');
    }
    if (returnBy) {
      var until = diffDays(returnBy, today);
      lines.push(
        'Return-by date printed on your notice, as entered: ' +
          fmtDate(returnBy) +
          ' (' +
          daysUntilText(until) +
          ').'
      );
      if (until < 0) {
        lines.push(
          'Check now: the return-by date you entered has passed. Contact your state agency right away to ask what to do next; do not assume anything about your coverage from this tool.'
        );
      } else if (until <= 7) {
        lines.push(
          'Due soon (tool flag): the return-by date you entered is within 7 days. Finish the form and documents now, and keep proof that you sent everything.'
        );
      } else if (until <= 30) {
        lines.push(
          'Due within 30 days (tool flag): the return-by date you entered is ' +
            dayCountWord(until) +
            ' away. Use the time to gather documents rather than waiting for the last week.'
        );
      }
    } else {
      lines.push(
        'Return-by date: not entered yet. Copy it exactly from your notice; it is the date that controls.'
      );
    }
    if (notice && returnBy) {
      var windowDays = diffDays(returnBy, notice);
      if (windowDays >= 0) {
        lines.push(
          'Window between your entered dates: ' +
            dayCountWord(windowDays) +
            ' from notice date to return-by date.'
        );
      } else {
        lines.push(
          'Fix: the return-by date you entered is before the notice date you entered. Re-check both dates against your notice.'
        );
      }
    }
    lines.push(
      'Date math from dates you entered only. Your notice controls every deadline; verify dates with your state agency.'
    );
    return lines;
  }

  function summarizeDates() {
    var lines = dateLines();
    var box = $('date-box');
    if (box) {
      box.innerHTML =
        '<strong>Your dates:</strong> ' + escapeHtml(lines.join('\n')).replace(/\n/g, '<br />');
    }
    var hidden = $('date_math');
    if (hidden) {
      var hasDates =
        ($('notice_date') && $('notice_date').value) ||
        ($('return_by_date') && $('return_by_date').value);
      hidden.value = hasDates ? lines.join('\n') : '';
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return lines;
  }

  // Household-change flags
  function readHouseholdFlags() {
    var checked = [];
    document.querySelectorAll('.hh-check').forEach(function (el) {
      if (el.checked) checked.push(el.value);
    });
    return checked;
  }

  function summarizeHouseholdFlags() {
    var flags = readHouseholdFlags();
    var hidden = $('household_flags_summary');
    if (hidden) {
      hidden.value = flags.join('; ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return flags;
  }

  // Household-change worksheet rows (labels only)
  var CHANGE_OPTIONS = [
    'Someone moved in',
    'Someone moved out',
    'Baby born or pregnancy',
    'Marriage or divorce',
    'Someone died',
    'Address changed',
    'Other household change',
    'Not sure yet',
  ];
  var RECORD_OPTIONS = ['Have a record', 'Need a record', 'Not sure yet'];

  function addWorksheetRow(data) {
    var list = $('worksheet-list');
    if (!list) return;
    if (list.querySelectorAll('.tl-row').length >= MAX_WORKSHEET_ROWS) {
      if (window.LifeTool) LifeTool.toast('Worksheet row limit reached');
      return;
    }
    data = data || {};
    var row = document.createElement('div');
    row.className = 'tl-row';
    row.appendChild(rowHead('Household change', 'Remove this change', row));

    var labelInput = makeInput(
      'text',
      'ws-label-input',
      'Label only, e.g. Me, Spouse, Child 1',
      'Person label'
    );
    labelInput.value = data.label || '';
    row.appendChild(makeField('Who (label only)', labelInput));

    var pair = document.createElement('div');
    pair.className = 'lt-row';
    pair.appendChild(
      makeField(
        'What changed',
        makeSelect('ws-change-input', CHANGE_OPTIONS, 'What changed', data.change)
      )
    );
    var whenInput = makeInput('text', 'ws-when-input', 'e.g. March 2026', 'When it happened');
    whenInput.value = data.when || '';
    pair.appendChild(makeField('When (month and year)', whenInput));
    row.appendChild(pair);

    row.appendChild(
      makeField(
        'Record on hand',
        makeSelect('ws-record-input', RECORD_OPTIONS, 'Record on hand', data.record)
      )
    );

    row.querySelectorAll('input, select').forEach(function (el) {
      el.addEventListener('input', refreshAll);
      el.addEventListener('change', refreshAll);
    });
    list.appendChild(row);
  }

  function setWorksheetRows(items) {
    var list = $('worksheet-list');
    if (!list) return;
    list.innerHTML = '';
    (items && items.length ? items.slice(0, MAX_WORKSHEET_ROWS) : [{}]).forEach(function (item) {
      addWorksheetRow(item);
    });
  }

  function readWorksheet() {
    var rows = [];
    document.querySelectorAll('#worksheet-list .tl-row').forEach(function (row) {
      function val(cls) {
        var el = row.querySelector('.' + cls);
        return el ? el.value.trim() : '';
      }
      var entry = {
        label: val('ws-label-input'),
        change: val('ws-change-input'),
        when: val('ws-when-input'),
        record: val('ws-record-input'),
      };
      entry.touched = !!(entry.label || entry.when);
      rows.push(entry);
    });
    return rows;
  }

  function worksheetLine(entry) {
    return (
      (entry.label || '(label missing)') +
      '; change: ' +
      entry.change +
      '; when: ' +
      (entry.when || 'not entered yet') +
      '; record: ' +
      entry.record
    );
  }

  function summarizeWorksheet() {
    var entries = readWorksheet().filter(function (e) {
      return e.touched;
    });
    var hidden = $('worksheet_summary');
    if (hidden) {
      hidden.value = entries.map(worksheetLine).join(' | ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return entries;
  }

  // Income-change flags in bands (no exact figures)
  function readIncomeFlags() {
    var checked = [];
    document.querySelectorAll('.inc-check').forEach(function (el) {
      if (el.checked) checked.push(el.value);
    });
    return checked;
  }

  function summarizeIncome() {
    var bandEl = $('income_band');
    var band = bandEl ? bandEl.value : '';
    var flags = readIncomeFlags();
    var hidden = $('income_summary');
    if (hidden) {
      var parts = [];
      if (band) parts.push('Income change band: ' + band);
      if (flags.length) parts.push('Income flags: ' + flags.join('; '));
      hidden.value = parts.join('. ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return { band: band, flags: flags };
  }

  // Generic document checklist (have / get / does not apply).
  // Categories only; the real list comes from the user's state.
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

  // Prep checks (deterministic, from user entries only)
  function buildChecksText(situation, hhFlags, worksheet, income, docInfo) {
    var lines = [];
    var state = $('medicaid_state') ? $('medicaid_state').value : '';
    lines.push(
      'State: ' +
        (state || 'not picked yet') +
        '. Forms, portals, and document requests vary by state; verify every step with your state agency.'
    );
    lines.push('Notice situation: ' + (situation || 'not picked yet') + '.');
    if (situation === 'Auto-renewed notice received') {
      lines.push(
        'Next step: read the auto-renewal notice for accuracy. If it is accurate, no sign or return is needed; report anything wrong or changed the way the notice directs.'
      );
    } else if (situation === 'Renewal form sent') {
      lines.push(
        'Next step: review the prepopulated form line by line, correct what changed, sign and date it, and return it by the date printed on your notice with the documents your state asks for.'
      );
    } else if (situation === 'No notice yet') {
      lines.push(
        'Next step: confirm your mailing address and contact information with your state agency, watch your mail, and gather documents now so you are ready when the notice arrives.'
      );
    } else if (situation === 'Not sure') {
      lines.push(
        'Next step: find your latest Medicaid notice or check with your state agency to confirm which path you are on before you act.'
      );
    }
    var today = todayUtc();
    var notice = parseDateValue($('notice_date') ? $('notice_date').value : '');
    var returnBy = parseDateValue($('return_by_date') ? $('return_by_date').value : '');
    if (notice && diffDays(notice, today) > 0)
      lines.push(
        'Fix: the notice date you entered is in the future. Re-check it against your notice.'
      );
    if (returnBy && diffDays(returnBy, today) < 0)
      lines.push(
        'Check now: the return-by date you entered has passed. Contact your state agency right away to ask what to do next.'
      );
    if (situation === 'Renewal form sent' && !returnBy)
      lines.push(
        'Still to enter: the return-by date printed on your notice. It is the date that controls.'
      );
    lines.push(
      'Household changes flagged: ' +
        (hhFlags.length ? hhFlags.join('; ') : 'none flagged yet') +
        '.'
    );
    var hasChange = hhFlags.some(function (f) {
      return f !== 'No household changes' && f !== 'Not sure about household changes';
    });
    if (hasChange && hhFlags.indexOf('No household changes') !== -1)
      lines.push(
        'Resolve truthfully: you flagged both household changes and no household changes. Pick the version that matches your facts before you respond.'
      );
    lines.push('Household-change worksheet entries: ' + worksheet.length + '.');
    worksheet.forEach(function (e) {
      if (!e.label) lines.push('Fix: a worksheet row has no label yet.');
      if (!e.when)
        lines.push(
          'Still to add: when the change happened for ' + (e.label || '(label missing)') + '.'
        );
      if (e.record === 'Need a record')
        lines.push(
          'Still to get: a record for ' +
            (e.label || '(label missing)') +
            ' (' +
            e.change +
            '), if your state asks for one.'
        );
    });
    if (hasChange && !worksheet.length)
      lines.push(
        'Still to do: add a worksheet row for each flagged household change so the details are ready to report.'
      );
    lines.push('Income change band: ' + (income.band || 'not picked yet') + '.');
    lines.push(
      'Income flags: ' + (income.flags.length ? income.flags.join('; ') : 'none flagged yet') + '.'
    );
    var incomeChanged =
      income.flags.some(function (f) {
        return f !== 'No income changes' && f !== 'Not sure about income changes';
      }) ||
      (income.band && income.band !== 'Income about the same' && income.band !== 'Not sure yet');
    if (incomeChanged && income.flags.indexOf('No income changes') !== -1)
      lines.push(
        'Resolve truthfully: you flagged both income changes and no income changes. Pick the version that matches your facts before you respond.'
      );
    if (
      income.band === 'Income about the same' &&
      income.flags.some(function (f) {
        return f !== 'No income changes' && f !== 'Not sure about income changes';
      })
    )
      lines.push(
        'Resolve truthfully: the income band says about the same but income change flags are set. Pick the version that matches your facts before you respond.'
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
        ' not checked yet. Generic categories only; verify the real list with your state.'
    );
    docInfo.get.forEach(function (name) {
      lines.push('Still to get: ' + name + '.');
    });
    lines.push(
      'Checks counted from your entries only. Preparation only: no eligibility call, no outcome prediction, no benefit amounts. The state decides.'
    );
    return lines.join('\n');
  }

  function refreshAll() {
    var situation = summarizeSituation();
    summarizeDates();
    var hhFlags = summarizeHouseholdFlags();
    var worksheet = summarizeWorksheet();
    var income = summarizeIncome();
    var docInfo = summarizeDocuments();
    var checks = buildChecksText(situation, hhFlags, worksheet, income, docInfo);
    var box = $('checks-box');
    if (box) box.textContent = checks;
    var hidden = $('prep_checks');
    if (hidden) {
      hidden.value = checks;
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return {
      situation: situation,
      hhFlags: hhFlags,
      worksheet: worksheet,
      income: income,
      docInfo: docInfo,
      checks: checks,
    };
  }

  // Prep packet (deterministic, built on this device)
  var lastPacket = '';
  var lastOutputText = '';

  function buildPacketText() {
    var state = refreshAll();
    var notesEl = $('tool-input');
    var notes = notesEl ? notesEl.value.trim() : '';
    var stateName = $('medicaid_state') ? $('medicaid_state').value : '';
    var lines = [];
    lines.push('MEDICAID RENEWAL PREP PACKET');
    lines.push('Generated ' + new Date().toLocaleString() + ' with cyberscryb.com');
    lines.push(
      'Preparation only. This packet does not submit a renewal, decide eligibility, predict an outcome, or state benefit amounts. The state decides. Respond the way your notice directs and verify deadlines with your state agency.'
    );
    lines.push('');
    lines.push('=== PREP INTAKE ===');
    lines.push('State: ' + (stateName || '(not picked yet)'));
    lines.push('Notice situation: ' + (state.situation || '(not picked yet)'));
    lines.push('');
    lines.push('=== YOUR DATES (FROM YOUR NOTICE) ===');
    dateLines().forEach(function (l) {
      lines.push(l);
    });
    lines.push('');
    lines.push('=== HOUSEHOLD CHANGES FLAGGED ===');
    if (state.hhFlags.length) {
      state.hhFlags.forEach(function (f) {
        lines.push('- ' + f);
      });
    } else {
      lines.push('(none flagged yet)');
    }
    lines.push('');
    lines.push('=== HOUSEHOLD-CHANGE WORKSHEET ===');
    if (state.worksheet.length) {
      state.worksheet.forEach(function (e) {
        lines.push('- ' + worksheetLine(e));
      });
    } else {
      lines.push('(no worksheet entries yet)');
    }
    lines.push(
      'Report every change truthfully. Labels only in this packet; full details belong in your official response to your state.'
    );
    lines.push('');
    lines.push('=== INCOME CHANGES (BANDS ONLY) ===');
    lines.push('Income change band: ' + (state.income.band || '(not picked yet)'));
    lines.push(
      'Income flags: ' +
        (state.income.flags.length ? state.income.flags.join('; ') : '(none flagged yet)')
    );
    lines.push(
      'Bands and flags only. Exact income figures belong in your official response, not in this packet.'
    );
    lines.push('');
    lines.push('=== DOCUMENT CHECKLIST (GENERIC CATEGORIES) ===');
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
      'Generic categories only. Forms, portals, and document requests vary by state; verify the real list on your notice and with your state agency.'
    );
    lines.push('');
    lines.push('=== PREP CHECKS ===');
    lines.push(state.checks);
    if (notes) {
      lines.push('');
      lines.push('=== YOUR FACTUAL NOTES ===');
      lines.push(notes);
    }
    if (lastOutputText) {
      lines.push('');
      lines.push('=== GENERATED SUMMARY ===');
      lines.push(lastOutputText);
    }
    lines.push('');
    lines.push(
      'Preparation only: no eligibility decision, no outcome prediction, and no benefit amounts. Return your form by mail, in person, online, or phone as your notice directs, report every change truthfully, and keep proof of what you sent.'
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
    a.download = 'medicaid-renewal-prep-packet.txt';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    if (window.LifeTool) LifeTool.toast('Packet downloaded');
  }

  // Named drafts (this device)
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
      state: $('medicaid_state') ? $('medicaid_state').value : '',
      situation: situationNow(),
      noticeDate: $('notice_date') ? $('notice_date').value : '',
      returnByDate: $('return_by_date') ? $('return_by_date').value : '',
      householdFlags: readHouseholdFlags(),
      worksheet: readWorksheet().map(function (e) {
        return { label: e.label, change: e.change, when: e.when, record: e.record };
      }),
      incomeBand: $('income_band') ? $('income_band').value : '',
      incomeFlags: readIncomeFlags(),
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
    setVal('medicaid_state', session.state);
    setVal('notice_situation', session.situation);
    setVal('notice_date', session.noticeDate);
    setVal('return_by_date', session.returnByDate);
    document.querySelectorAll('.hh-check').forEach(function (el) {
      el.checked = (session.householdFlags || []).indexOf(el.value) !== -1;
    });
    setWorksheetRows(session.worksheet || []);
    setVal('income_band', session.incomeBand);
    document.querySelectorAll('.inc-check').forEach(function (el) {
      el.checked = (session.incomeFlags || []).indexOf(el.value) !== -1;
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
        (session.state || 'State not picked') +
        ', ' +
        (session.situation || 'situation not picked');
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

  // Past outputs history (this device)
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

    buildStateOptions();

    LifeTool.mount({
      toolId: TOOL_ID,
      emptyMessage:
        'Pick your state and what you received, enter the dates printed on your notice, and flag your household and income changes so the prep checks can be counted.',
      fieldIds: [
        'medicaid_state',
        'notice_situation',
        'notice_date',
        'return_by_date',
        'date_math',
        'household_flags_summary',
        'worksheet_summary',
        'income_summary',
        'documents_summary',
        'prep_checks',
      ],
      modeLabels: {
        'prep-summary': 'Prep packet summary',
        'change-worksheet': 'Change worksheet',
      },
      modeTips: {
        'prep-summary': {
          title: 'Prep packet summary mode',
          body: 'A short summary of your prep packet: your notice situation, your entered dates with day counts, household and income changes, and document status. Dates and counts are taken as given, never recomputed.',
        },
        'change-worksheet': {
          title: 'Change worksheet mode',
          body: 'Turns your household-change worksheet and income flags into one worksheet per change: what changed, when, records on hand, and what is still unknown. Placeholders mark anything missing.',
        },
      },
      criticalFields: ['medicaid_state', 'notice_situation'],
    });

    ['medicaid_state', 'notice_situation', 'notice_date', 'return_by_date', 'income_band'].forEach(
      function (id) {
        var el = $(id);
        if (el) {
          el.addEventListener('change', refreshAll);
          el.addEventListener('input', refreshAll);
        }
      }
    );

    document.querySelectorAll('.hh-check, .inc-check').forEach(function (el) {
      el.addEventListener('change', refreshAll);
    });

    var addRow = $('worksheet-add');
    if (addRow)
      addRow.addEventListener('click', function () {
        addWorksheetRow({});
        refreshAll();
      });
    setWorksheetRows([]);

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
