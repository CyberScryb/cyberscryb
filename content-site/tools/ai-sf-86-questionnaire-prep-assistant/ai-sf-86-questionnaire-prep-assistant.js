// ai-sf-86-questionnaire-prep-assistant: SF-86 preparation tool boot.
// Guided prep workflow: residence, employment, and education
// timelines entered by month-year, deterministic client-side
// month math (unaccounted months, overlaps, window coverage,
// verifier coverage) from user-entered months only, a verifier
// and records checklist, a printable prep packet with .txt
// download, named drafts in localStorage, and an optional AI
// worksheet that only organizes user notes into factual
// explanation worksheets with placeholders. Preparation only:
// no form filling, no submission, no outcome prediction, no
// legal advice, and no help omitting or softening facts. The
// tool never asks for a Social Security number, passport
// number, full date of birth, or exact home address.
//
// Window basis verified this build against official sources:
// the DCSA subject eApp guide for the SF-86 (most sections go
// back 10 years; residence, employment, and school information
// cover 10 years; information before the 18th birthday is not
// listed unless two years of history must be provided;
// residence verifiers cover entries within the last three
// years and exclude relatives already required to be listed
// and cohabitants; temporary residences of less than 90 days
// are treated separately). The combined coverage expected for
// people who know you well is labeled verify-in-eApp because
// the official sources consulted do not agree on the years.
(function () {
  'use strict';

  var TOOL_ID = 'ai-sf-86-questionnaire-prep-assistant';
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

  // ── Month math (deterministic, from user-entered months only) ──
  function monthIndexFromValue(v) {
    if (!v) return null;
    var parts = String(v).split('-');
    if (parts.length !== 2) return null;
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    if (isNaN(y) || isNaN(m) || m < 1 || m > 12) return null;
    return y * 12 + (m - 1);
  }

  function currentMonthIndex() {
    var d = new Date();
    return d.getFullYear() * 12 + d.getMonth();
  }

  function fmtMonth(idx) {
    if (idx == null) return '?';
    var y = Math.floor(idx / 12);
    var m = idx - y * 12;
    return MONTH_NAMES[m] + ' ' + y;
  }

  function fmtRange(a, b) {
    if (a === b) return fmtMonth(a);
    return fmtMonth(a) + ' to ' + fmtMonth(b);
  }

  function monthCountWord(n) {
    return n + (n === 1 ? ' month' : ' months');
  }

  function referenceWindow() {
    var refEl = $('reference_month');
    var ref = monthIndexFromValue(refEl ? refEl.value : '');
    if (ref == null) ref = currentMonthIndex();
    var start = ref - 119;
    var t18El = $('turned18_month');
    var t18 = monthIndexFromValue(t18El ? t18El.value : '');
    var effStart = start;
    if (t18 != null && t18 > start) {
      // At least 24 months of history: the effective start is the
      // 18th-birthday month, but no later than 23 months back.
      effStart = Math.min(t18, ref - 23);
    }
    return { ref: ref, start: start, effStart: effStart, turned18: t18 };
  }

  function updateWindowBox() {
    var w = referenceWindow();
    var len = w.ref - w.effStart + 1;
    var text =
      'Reference window ' +
      fmtMonth(w.effStart) +
      ' to ' +
      fmtMonth(w.ref) +
      ' (' +
      monthCountWord(len) +
      ').';
    if (w.turned18 != null && w.effStart !== w.start) {
      text +=
        ' Adjusted from the month-year you turned 18 so at least 24 months of history are counted.';
    }
    var hidden = $('window_math');
    if (hidden) {
      hidden.value = text;
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var box = $('window-box');
    if (box) {
      box.innerHTML =
        '<strong>Reference window:</strong> ' +
        escapeHtml(text) +
        ' The DCSA eApp guide says most SF-86 sections need 10 years and that information before your 18th birthday is not listed unless two years of history must be provided. Math from months you entered only; verify the window in eApp before you rely on it.';
    }
    return w;
  }

  // ── Timeline rows ────────────────────────────────────────
  var SECTIONS = {
    residence: { listId: 'residence-list', addId: 'residence-add', noun: 'Residence' },
    employment: { listId: 'employment-list', addId: 'employment-add', noun: 'Employment entry' },
    education: { listId: 'education-list', addId: 'education-add', noun: 'School' },
  };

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

  function addRow(section, data) {
    var cfg = SECTIONS[section];
    var list = $(cfg.listId);
    if (!list) return;
    data = data || {};
    var row = document.createElement('div');
    row.className = 'tl-row';
    row.setAttribute('data-section', section);

    var head = document.createElement('div');
    head.className = 'tl-row-head';
    var title = document.createElement('span');
    title.textContent = cfg.noun;
    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'tl-del';
    del.setAttribute('aria-label', 'Remove this ' + cfg.noun.toLowerCase());
    del.textContent = '\u00d7';
    del.addEventListener('click', function () {
      row.remove();
      refreshAll();
    });
    head.appendChild(title);
    head.appendChild(del);
    row.appendChild(head);

    var labelPlaceholder =
      section === 'residence'
        ? 'City, ST (no street address)'
        : section === 'employment'
          ? 'Employer initials or short label'
          : 'School name or initials';
    var labelInput = makeInput('text', 'tl-label-input', labelPlaceholder, cfg.noun + ' label');
    labelInput.value = data.label || '';
    row.appendChild(makeField('Label', labelInput));

    if (section === 'employment') {
      var typeSelect = document.createElement('select');
      typeSelect.className = 'lt-input tl-type-input';
      typeSelect.setAttribute('aria-label', 'Employment entry type');
      [
        'Employed',
        'Self-employed',
        'Unemployed',
        'Full-time student',
        'Military',
        'Other activity',
      ].forEach(function (opt) {
        var o = document.createElement('option');
        o.textContent = opt;
        o.value = opt;
        typeSelect.appendChild(o);
      });
      if (data.type) typeSelect.value = data.type;
      row.appendChild(makeField('Type', typeSelect));
    }

    var dates = document.createElement('div');
    dates.className = 'lt-row';
    var startInput = makeInput('month', 'tl-start-input', '', cfg.noun + ' start month');
    startInput.value = data.start || '';
    var endInput = makeInput('month', 'tl-end-input', '', cfg.noun + ' end month');
    endInput.value = data.end || '';
    dates.appendChild(makeField('Start month', startInput));
    dates.appendChild(makeField('End month', endInput));
    row.appendChild(dates);

    var presentWrap = document.createElement('label');
    presentWrap.className = 'tl-check-line';
    var present = document.createElement('input');
    present.type = 'checkbox';
    present.className = 'tl-present-input';
    present.checked = !!data.present;
    presentWrap.appendChild(present);
    presentWrap.appendChild(document.createTextNode('Still current (present)'));
    row.appendChild(presentWrap);

    if (section === 'residence' || section === 'employment') {
      var verifierInput = makeInput(
        'text',
        'tl-verifier-input',
        'Initials only, e.g. R.K.',
        cfg.noun + ' verifier initials'
      );
      verifierInput.value = data.verifier || '';
      row.appendChild(
        makeField(
          section === 'residence' ? 'Verifier initials' : 'Supervisor or verifier initials',
          verifierInput
        )
      );
    }

    if (section === 'education') {
      var degreeWrap = document.createElement('label');
      degreeWrap.className = 'tl-check-line';
      var degree = document.createElement('input');
      degree.type = 'checkbox';
      degree.className = 'tl-degree-input';
      degree.checked = !!data.degree;
      degreeWrap.appendChild(degree);
      degreeWrap.appendChild(document.createTextNode('Degree or diploma received here'));
      row.appendChild(degreeWrap);
    }

    row.querySelectorAll('input, select').forEach(function (el) {
      el.addEventListener('input', refreshAll);
      el.addEventListener('change', refreshAll);
    });
    list.appendChild(row);
  }

  function setRows(section, items) {
    var list = $(SECTIONS[section].listId);
    if (!list) return;
    list.innerHTML = '';
    (items && items.length ? items : [{}]).forEach(function (item) {
      addRow(section, item);
    });
  }

  function readRows(section) {
    var list = $(SECTIONS[section].listId);
    if (!list) return [];
    var rows = [];
    list.querySelectorAll('.tl-row').forEach(function (row) {
      function val(cls) {
        var el = row.querySelector('.' + cls);
        return el ? el.value.trim() : '';
      }
      function checked(cls) {
        var el = row.querySelector('.' + cls);
        return !!(el && el.checked);
      }
      var entry = {
        label: val('tl-label-input'),
        start: val('tl-start-input'),
        end: val('tl-end-input'),
        present: checked('tl-present-input'),
        verifier: val('tl-verifier-input'),
        type: val('tl-type-input'),
        degree: checked('tl-degree-input'),
      };
      entry.startIdx = monthIndexFromValue(entry.start);
      entry.endIdx = entry.present ? null : monthIndexFromValue(entry.end);
      entry.touched = !!(
        entry.label ||
        entry.start ||
        entry.end ||
        entry.present ||
        entry.verifier ||
        entry.degree
      );
      rows.push(entry);
    });
    return rows;
  }

  function entryEnd(entry, w) {
    if (entry.present) return w.ref;
    return entry.endIdx;
  }

  function entryLine(entry, w) {
    var end = entry.present ? 'present' : fmtMonth(entry.endIdx);
    var line = (entry.label || '(unlabeled)') + ': ' + fmtMonth(entry.startIdx) + ' to ' + end;
    if (entry.type) line += ' (' + entry.type + ')';
    if (entry.degree) line += ' (degree or diploma)';
    if (entry.verifier) line += '; verifier initials ' + entry.verifier;
    return line;
  }

  function summarizeSection(section, w) {
    var entries = readRows(section).filter(function (e) {
      return e.touched;
    });
    var lines = entries.map(function (e) {
      return entryLine(e, w);
    });
    var hiddenId =
      section === 'residence'
        ? 'residence_summary'
        : section === 'employment'
          ? 'employment_summary'
          : 'education_summary';
    var hidden = $(hiddenId);
    if (hidden) {
      hidden.value = lines.join(' | ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return entries;
  }

  // ── Deterministic checks ─────────────────────────────────
  function analyzeCoverage(entries, w) {
    var counts = {};
    var problems = [];
    entries.forEach(function (e, i) {
      var name = e.label || 'Entry ' + (i + 1);
      if (e.startIdx == null) {
        problems.push(name + ': start month missing.');
        return;
      }
      var end = entryEnd(e, w);
      if (end == null) {
        problems.push(name + ': end month missing (or mark still current).');
        return;
      }
      if (end < e.startIdx) {
        problems.push(name + ': end month is before start month.');
        return;
      }
      if (e.startIdx > w.ref) {
        problems.push(name + ': start month is after the reference month.');
        return;
      }
      var from = Math.max(e.startIdx, w.effStart);
      var to = Math.min(end, w.ref);
      for (var m = from; m <= to; m++) {
        counts[m] = (counts[m] || 0) + 1;
      }
    });
    var gaps = [];
    var overlaps = [];
    var covered = 0;
    var runStart = null;
    var runKind = null;
    function flush(endIdx) {
      if (runStart != null) {
        var item = { from: runStart, to: endIdx };
        if (runKind === 'gap') gaps.push(item);
        else overlaps.push(item);
      }
      runStart = null;
      runKind = null;
    }
    for (var m2 = w.effStart; m2 <= w.ref; m2++) {
      var c = counts[m2] || 0;
      if (c > 0) covered++;
      var kind = c === 0 ? 'gap' : c >= 2 ? 'overlap' : null;
      if (kind !== runKind) {
        flush(m2 - 1);
        if (kind) {
          runStart = m2;
          runKind = kind;
        }
      }
    }
    flush(w.ref);
    var total = w.ref - w.effStart + 1;
    return {
      problems: problems,
      gaps: gaps,
      overlaps: overlaps,
      covered: covered,
      total: total,
      pct: total ? Math.round((covered / total) * 100) : 0,
    };
  }

  function normalizeInitials(s) {
    return String(s || '')
      .toUpperCase()
      .replace(/[^A-Z]/g, '');
  }

  function readReferences() {
    var refs = [];
    document.querySelectorAll('#reference-list .ref-row').forEach(function (row) {
      var initialsEl = row.querySelector('.ref-initials');
      var yearsEl = row.querySelector('.ref-years');
      refs.push({
        initials: initialsEl ? initialsEl.value.trim() : '',
        years: yearsEl ? yearsEl.value.trim() : '',
      });
    });
    return refs;
  }

  function summarizeReferences() {
    var refs = readReferences().filter(function (r) {
      return r.initials || r.years;
    });
    var lines = refs.map(function (r) {
      return (
        (r.initials || '(initials missing)') +
        (r.years ? ', known about ' + r.years + ' years' : '')
      );
    });
    var hidden = $('references_summary');
    if (hidden) {
      hidden.value = lines.join(' | ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return refs;
  }

  function summarizeRecords() {
    var checked = [];
    var unchecked = [];
    document.querySelectorAll('.rec-check').forEach(function (el) {
      if (el.checked) checked.push(el.value);
      else unchecked.push(el.value);
    });
    var hidden = $('records_summary');
    if (hidden) {
      hidden.value =
        'Gathered: ' +
        (checked.length ? checked.join('; ') : 'none checked yet') +
        '. Still to gather: ' +
        (unchecked.length ? unchecked.join('; ') : 'none');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return { checked: checked, unchecked: unchecked };
  }

  function runChecks(w, residence, employment, education, refs) {
    var lines = [];
    var verifierNeededFrom = w.ref - 35;

    function sectionReport(name, entries, needsCoverage) {
      var out = [];
      out.push(name + ': ' + entries.length + (entries.length === 1 ? ' entry.' : ' entries.'));
      if (!entries.length) {
        out.push('  No entries yet.');
        return out;
      }
      var a = analyzeCoverage(entries, w);
      a.problems.forEach(function (p) {
        out.push('  Fix: ' + p);
      });
      if (needsCoverage) {
        out.push(
          '  Window coverage: ' + a.covered + ' of ' + a.total + ' months (' + a.pct + '%).'
        );
        if (a.gaps.length) {
          a.gaps.forEach(function (g) {
            out.push(
              '  Unaccounted: ' +
                fmtRange(g.from, g.to) +
                ' (' +
                monthCountWord(g.to - g.from + 1) +
                '). Add the truthful entry that covers this stretch.'
            );
          });
        } else if (!a.problems.length) {
          out.push('  No unaccounted months inside the reference window.');
        }
        a.overlaps.forEach(function (o) {
          out.push(
            '  Overlap to confirm: ' +
              fmtRange(o.from, o.to) +
              ' (' +
              monthCountWord(o.to - o.from + 1) +
              ') is covered by more than one entry. Confirm the overlap is real (for example split residences or concurrent work) and that each entry is accurate.'
          );
        });
      }
      return out;
    }

    lines = lines.concat(sectionReport('Residence', residence, true));
    residence.forEach(function (e) {
      var end = entryEnd(e, w);
      if (e.startIdx == null || end == null || end < e.startIdx) return;
      var touchesRecent = end >= verifierNeededFrom && e.startIdx <= w.ref;
      if (touchesRecent && !e.verifier) {
        lines.push(
          '  Verifier needed: ' +
            (e.label || '(unlabeled residence)') +
            ' touches the last three years and has no verifier initials yet.'
        );
      }
    });

    lines = lines.concat(sectionReport('Employment', employment, true));
    employment.forEach(function (e) {
      if (e.startIdx == null) return;
      if (!e.verifier) {
        lines.push(
          '  Verifier to add: ' +
            (e.label || '(unlabeled employment entry)') +
            ' has no supervisor or verifier initials yet.'
        );
      }
    });

    lines = lines.concat(sectionReport('Education', education, false));
    education.forEach(function (e) {
      var end = entryEnd(e, w);
      if (e.startIdx != null && end != null && end < w.effStart) {
        lines.push(
          '  Outside window: ' +
            (e.label || '(unlabeled school)') +
            ' ends before the reference window. Verify in eApp how schools and degrees outside the window are handled.'
        );
      }
    });
    if (education.length) {
      lines.push(
        '  Education note: month-by-month coverage is not required here; verify in eApp which schools and degrees to list.'
      );
    }

    var verifierInitials = {};
    residence.concat(employment).forEach(function (e) {
      var n = normalizeInitials(e.verifier);
      if (n) verifierInitials[n] = true;
    });
    var filledRefs = refs.filter(function (r) {
      return r.initials;
    });
    lines.push('People who know you well: ' + filledRefs.length + ' of 3 slots have initials.');
    var yearsTotal = 0;
    var yearsCounted = 0;
    filledRefs.forEach(function (r) {
      var y = parseFloat(r.years);
      if (!isNaN(y)) {
        yearsTotal += y;
        yearsCounted++;
      }
      if (verifierInitials[normalizeInitials(r.initials)]) {
        lines.push(
          '  Listed elsewhere: initials ' +
            r.initials +
            ' also appear as a verifier. The form says not to list anyone listed elsewhere on the form in this section, so pick a different person.'
        );
      }
    });
    if (yearsCounted) {
      lines.push(
        '  Combined years known entered: about ' +
          yearsTotal +
          '. How many years the combined association must cover is a verify-in-eApp item; official sources consulted for this tool do not agree.'
      );
    }

    lines.push(
      'Checks counted from your month-year entries only. Verify every window and requirement in eApp and with your security official.'
    );
    return lines.join('\n');
  }

  function refreshAll() {
    var w = updateWindowBox();
    var residence = summarizeSection('residence', w);
    var employment = summarizeSection('employment', w);
    var education = summarizeSection('education', w);
    var refs = summarizeReferences();
    summarizeRecords();
    var text = runChecks(w, residence, employment, education, refs);
    var box = $('checks-box');
    if (box) box.textContent = text;
    var hidden = $('timeline_checks');
    if (hidden) {
      hidden.value = text;
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return {
      w: w,
      residence: residence,
      employment: employment,
      education: education,
      refs: refs,
      checks: text,
    };
  }

  // ── Prep context pills ───────────────────────────────────
  function syncPillGroup(name, hiddenId) {
    var checked = document.querySelector('input[name="' + name + '"]:checked');
    var hidden = $(hiddenId);
    if (hidden) {
      hidden.value = checked ? checked.value : '';
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  // ── Prep packet (deterministic, built on this device) ────
  var lastPacket = '';
  var lastOutputText = '';

  function sortedLines(entries, w) {
    var copy = entries.slice().sort(function (a, b) {
      var av = a.startIdx == null ? -1 : a.startIdx;
      var bv = b.startIdx == null ? -1 : b.startIdx;
      return bv - av;
    });
    return copy.map(function (e) {
      return '- ' + entryLine(e, w);
    });
  }

  function buildPacketText() {
    var state = refreshAll();
    var w = state.w;
    var records = summarizeRecords();
    var notesEl = $('tool-input');
    var notes = notesEl ? notesEl.value.trim() : '';
    var lines = [];
    lines.push('SF-86 QUESTIONNAIRE PREP PACKET');
    lines.push('Generated ' + new Date().toLocaleString() + ' with cyberscryb.com');
    lines.push('Preparation only. This packet does not fill out or submit the SF-86.');
    lines.push('');
    lines.push('=== REFERENCE WINDOW ===');
    lines.push(
      fmtMonth(w.effStart) +
        ' to ' +
        fmtMonth(w.ref) +
        ' (' +
        monthCountWord(w.ref - w.effStart + 1) +
        '). Verify the window in eApp.'
    );
    lines.push('');
    lines.push('=== RESIDENCE TIMELINE (most recent first) ===');
    lines = lines.concat(
      state.residence.length ? sortedLines(state.residence, w) : ['(no entries yet)']
    );
    lines.push('');
    lines.push('=== EMPLOYMENT TIMELINE (most recent first) ===');
    lines = lines.concat(
      state.employment.length ? sortedLines(state.employment, w) : ['(no entries yet)']
    );
    lines.push('');
    lines.push('=== EDUCATION TIMELINE (most recent first) ===');
    lines = lines.concat(
      state.education.length ? sortedLines(state.education, w) : ['(no entries yet)']
    );
    lines.push('');
    lines.push('=== TIMELINE CHECKS ===');
    lines.push(state.checks);
    lines.push('');
    lines.push('=== VERIFIER COVERAGE ===');
    var verifierNeededFrom = w.ref - 35;
    var anyVerifierLine = false;
    state.residence.forEach(function (e) {
      var end = entryEnd(e, w);
      if (e.startIdx == null || end == null) return;
      if (end >= verifierNeededFrom && e.startIdx <= w.ref) {
        anyVerifierLine = true;
        lines.push(
          '- ' +
            (e.label || '(unlabeled residence)') +
            ': ' +
            (e.verifier ? 'verifier initials ' + e.verifier : 'VERIFIER STILL NEEDED')
        );
      }
    });
    if (!anyVerifierLine) lines.push('(no residence entries touch the last three years yet)');
    state.employment.forEach(function (e) {
      lines.push(
        '- Employment ' +
          (e.label || '(unlabeled)') +
          ': ' +
          (e.verifier ? 'supervisor or verifier initials ' + e.verifier : 'VERIFIER TO ADD')
      );
    });
    lines.push('');
    lines.push('=== PEOPLE WHO KNOW YOU WELL ===');
    var filledRefs = state.refs.filter(function (r) {
      return r.initials || r.years;
    });
    if (filledRefs.length) {
      filledRefs.forEach(function (r) {
        lines.push(
          '- ' +
            (r.initials || '(initials missing)') +
            (r.years ? ', known about ' + r.years + ' years' : '')
        );
      });
    } else {
      lines.push('(none entered yet)');
    }
    lines.push('Combined coverage requirement: verify in eApp.');
    lines.push('');
    lines.push('=== RECORDS TO GATHER ===');
    lines.push(
      'Gathered: ' + (records.checked.length ? records.checked.join('; ') : 'none checked yet')
    );
    lines.push(
      'Still to gather: ' + (records.unchecked.length ? records.unchecked.join('; ') : 'none')
    );
    if (notes) {
      lines.push('');
      lines.push('=== YOUR FACTUAL NOTES ===');
      lines.push(notes);
    }
    if (lastOutputText) {
      lines.push('');
      lines.push('=== GENERATED WORKSHEETS ===');
      lines.push(lastOutputText);
    }
    lines.push('');
    lines.push(
      'Preparation only: not legal advice, no clearance outcome prediction, and no help omitting, hiding, or softening facts. Complete the SF-86 yourself in eApp, answer truthfully and completely, verify details with your security official, and consult counsel for sensitive disclosure questions.'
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
    a.download = 'sf-86-questionnaire-prep-packet.txt';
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

  function plainRows(section) {
    return readRows(section).map(function (e) {
      return {
        label: e.label,
        start: e.start,
        end: e.end,
        present: e.present,
        verifier: e.verifier,
        type: e.type,
        degree: e.degree,
      };
    });
  }

  function collectSession(name) {
    var recordsChecked = [];
    document.querySelectorAll('.rec-check').forEach(function (el) {
      if (el.checked) recordsChecked.push(el.value);
    });
    var contextChecked = document.querySelector('input[name="prep_context"]:checked');
    return {
      name: name,
      date: new Date().toISOString(),
      mode: $('mode-value') ? $('mode-value').value : '',
      referenceMonth: $('reference_month') ? $('reference_month').value : '',
      turned18Month: $('turned18_month') ? $('turned18_month').value : '',
      contextRadio: contextChecked ? contextChecked.value : '',
      residence: plainRows('residence'),
      employment: plainRows('employment'),
      education: plainRows('education'),
      references: readReferences(),
      recordsChecked: recordsChecked,
      notes: $('tool-input') ? $('tool-input').value : '',
      packet: lastPacket,
      output: lastOutputText,
    };
  }

  function applySession(session) {
    if (!session) return;
    var refEl = $('reference_month');
    if (refEl) refEl.value = session.referenceMonth || '';
    var t18El = $('turned18_month');
    if (t18El) t18El.value = session.turned18Month || '';
    if (session.contextRadio) {
      var radio = document.querySelector(
        'input[name="prep_context"][value="' + session.contextRadio + '"]'
      );
      if (radio) radio.checked = true;
    }
    setRows('residence', session.residence || []);
    setRows('employment', session.employment || []);
    setRows('education', session.education || []);
    var refRows = document.querySelectorAll('#reference-list .ref-row');
    (session.references || []).forEach(function (r, i) {
      if (!refRows[i]) return;
      var initialsEl = refRows[i].querySelector('.ref-initials');
      var yearsEl = refRows[i].querySelector('.ref-years');
      if (initialsEl) initialsEl.value = r.initials || '';
      if (yearsEl) yearsEl.value = r.years || '';
    });
    document.querySelectorAll('.rec-check').forEach(function (el) {
      el.checked = (session.recordsChecked || []).indexOf(el.value) !== -1;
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
    syncPillGroup('prep_context', 'prep_context');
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
      var counts =
        (session.residence ? session.residence.length : 0) +
        ' residences, ' +
        (session.employment ? session.employment.length : 0) +
        ' employment entries';
      ex.textContent = counts;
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

  function buildReferenceRows() {
    var list = $('reference-list');
    if (!list) return;
    list.innerHTML = '';
    for (var i = 0; i < 3; i++) {
      var row = document.createElement('div');
      row.className = 'lt-row ref-row';
      row.style.marginTop = '0.4rem';
      var initials = makeInput(
        'text',
        'ref-initials',
        'Initials only, e.g. J.M.',
        'Person ' + (i + 1) + ' initials'
      );
      var years = makeInput(
        'number',
        'ref-years',
        'Years known',
        'Person ' + (i + 1) + ' years known'
      );
      years.min = '0';
      years.max = '60';
      row.appendChild(makeField('Person ' + (i + 1) + ' initials', initials));
      row.appendChild(makeField('Years known (about)', years));
      row.querySelectorAll('input').forEach(function (el) {
        el.addEventListener('input', refreshAll);
        el.addEventListener('change', refreshAll);
      });
      list.appendChild(row);
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (!window.LifeTool) {
      console.error('LifeTool missing');
      return;
    }

    LifeTool.mount({
      toolId: TOOL_ID,
      emptyMessage:
        'Add residence and employment entries by month, then review the checks and add factual notes so the worksheets can organize your prep.',
      fieldIds: [
        'reference_month',
        'turned18_month',
        'window_math',
        'prep_context',
        'residence_summary',
        'employment_summary',
        'education_summary',
        'timeline_checks',
        'references_summary',
        'records_summary',
      ],
      modeLabels: {
        'explanation-worksheet': 'Explanation worksheets',
        'prep-packet': 'Prep packet narrative',
      },
      modeTips: {
        'explanation-worksheet': {
          title: 'Explanation worksheets mode',
          body: 'Organizes your own notes into factual worksheets: what happened, when, who can verify it, and what records support it. Anything missing stays a placeholder for you to fill from your records.',
        },
        'prep-packet': {
          title: 'Prep packet narrative mode',
          body: 'A narrative companion to the on-device packet: your timelines, checks, verifier coverage, and records status in order, with placeholders for anything still missing. Dates are taken as given, never recomputed.',
        },
      },
      criticalFields: ['residence_summary', 'employment_summary'],
    });

    document.querySelectorAll('input[name="prep_context"]').forEach(function (r) {
      r.addEventListener('change', function () {
        syncPillGroup('prep_context', 'prep_context');
      });
    });
    syncPillGroup('prep_context', 'prep_context');

    ['reference_month', 'turned18_month'].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('change', refreshAll);
        el.addEventListener('input', refreshAll);
      }
    });

    Object.keys(SECTIONS).forEach(function (section) {
      var addBtn = $(SECTIONS[section].addId);
      if (addBtn)
        addBtn.addEventListener('click', function () {
          addRow(section, {});
          refreshAll();
        });
      setRows(section, []);
    });

    buildReferenceRows();

    document.querySelectorAll('.rec-check').forEach(function (el) {
      el.addEventListener('change', refreshAll);
    });

    refreshAll();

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
