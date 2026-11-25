// ai-borrower-defense-application-helper: flagship life tool boot
// Borrower-side prep and organizer: guided intake (borrower type,
// school, program or credential, enrollment dates, loan disbursement
// or consolidation date, loan status, plain-English problem
// categories, exact statements or omissions, who said it and when
// and how, reliance, harm, evidence list, complaints or legal
// findings only if the user supplies them, prior application
// status), deterministic client-side date math (enrollment span and
// time since enrollment ended, calendar math from the dates the user
// entered only; the tool never states which regulation applies and
// never predicts an outcome), chained AI modes (claim map -> prep
// packet via the hidden claim_map field), named packet sessions and
// past-output history in localStorage, and a .txt packet download.
(function () {
  'use strict';

  var TOOL_ID = 'ai-borrower-defense-application-helper';
  var HISTORY_KEY = 'cs_lt_letters_' + TOOL_ID;
  var DRAFTS_KEY = 'cs_drafts_' + TOOL_ID;
  var HISTORY_CAP = 20;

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

  // Deterministic client-side date math. Two counts, both calendar
  // math from the enrollment dates the user entered: (1) the
  // enrollment span from start to end, (2) the time since enrollment
  // ended. Nothing here states which regulation applies, labels a
  // legal bucket, or predicts an outcome.
  function daysBetween(from, to) {
    var a = new Date(from.getTime());
    var b = new Date(to.getTime());
    a.setHours(12, 0, 0, 0);
    b.setHours(12, 0, 0, 0);
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  function spanText(days) {
    var abs = Math.abs(days);
    var years = Math.floor(abs / 365.25);
    var months = Math.floor((abs % 365.25) / 30.44);
    var rest = Math.round(abs - years * 365.25 - months * 30.44);
    var parts = [];
    if (years > 0) parts.push(years + (years === 1 ? ' year' : ' years'));
    if (months > 0) parts.push(months + (months === 1 ? ' month' : ' months'));
    if (rest > 0 || !parts.length) parts.push(rest + (rest === 1 ? ' day' : ' days'));
    return parts.join(', ');
  }

  function computeDateMath() {
    var start = parseDateInput($('enrollment_start_date'));
    var end = parseDateInput($('enrollment_end_date'));
    var box = $('date-math-box');
    var mathHidden = $('date_math');
    var today = new Date();
    today.setHours(12, 0, 0, 0);
    var text = '';

    if (start && end) {
      var spanDays = daysBetween(start, end);
      var sinceDays = daysBetween(end, today);
      text =
        'Enrollment span: ' +
        fmtDate(start) +
        ' to ' +
        fmtDate(end) +
        ' (' +
        spanText(spanDays) +
        '). Time since enrollment ended: ' +
        (sinceDays >= 0 ? spanText(sinceDays) : 'enrollment end date is in the future') +
        '.';
    } else if (start) {
      text = 'Enrollment started ' + fmtDate(start) + '. Add the end date to complete the span.';
    } else if (end) {
      var onlySince = daysBetween(end, today);
      text =
        'Enrollment ended ' +
        fmtDate(end) +
        '. Time since enrollment ended: ' +
        (onlySince >= 0 ? spanText(onlySince) : 'enrollment end date is in the future') +
        '. Add the start date to complete the span.';
    }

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
          '<strong>Date math:</strong> enter your enrollment start and end dates to see your enrollment span and how long it has been since enrollment ended. Calendar math from the dates you entered only.';
      }
    }
  }

  // Pill groups -> hidden fields for the prompt. Radio groups sync
  // the single checked value; the checkbox group syncs every checked
  // value joined together.
  function syncPillGroup(name, hiddenId) {
    var checked = document.querySelector('input[name="' + name + '"]:checked');
    var hidden = $(hiddenId);
    if (hidden) {
      hidden.value = checked ? checked.value : '';
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function syncCheckboxGroup(name, hiddenId) {
    var checked = Array.prototype.slice.call(
      document.querySelectorAll('input[name="' + name + '"]:checked')
    );
    var hidden = $(hiddenId);
    if (hidden) {
      hidden.value = checked
        .map(function (el) {
          return el.value;
        })
        .join('; ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function syncPillGroups() {
    syncPillGroup('borrower_type', 'borrower_type');
    syncPillGroup('loan_status', 'loan_status');
    syncPillGroup('prior_application_status', 'prior_application_status');
    syncCheckboxGroup('misconduct_category', 'misconduct_categories');
  }

  // Evidence list: dynamic add/remove text inputs.
  function evidenceInputs() {
    return Array.prototype.slice.call(document.querySelectorAll('.evidence-item'));
  }

  function collectEvidence() {
    var items = evidenceInputs()
      .map(function (el) {
        return el.value.trim();
      })
      .filter(Boolean);
    var hidden = $('evidence_summary');
    if (hidden) {
      hidden.value = items.length ? items.join(' | ') : '';
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return items;
  }

  function addEvidenceRow(value) {
    var list = $('evidence-list');
    if (!list) return;
    var row = document.createElement('div');
    row.className = 'ev-row';
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'lt-input evidence-item';
    input.placeholder = 'e.g. enrollment agreement, program brochure, admissions email';
    input.value = value || '';
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('input', collectEvidence);
    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'ev-del';
    del.setAttribute('aria-label', 'Remove this evidence item');
    del.textContent = '\u00d7';
    del.addEventListener('click', function () {
      row.remove();
      collectEvidence();
    });
    row.appendChild(input);
    row.appendChild(del);
    list.appendChild(row);
  }

  function setEvidenceRows(items) {
    var list = $('evidence-list');
    if (!list) return;
    list.innerHTML = '';
    (items && items.length ? items : []).forEach(function (v) {
      addEvidenceRow(v);
    });
    collectEvidence();
  }

  // Named packet sessions (this device).
  var SESSION_FIELDS = [
    'applicant_name',
    'school_name',
    'program_credential',
    'enrollment_start_date',
    'enrollment_end_date',
    'loan_disbursement_date',
    'exact_statements',
    'who_said_when_how',
    'reliance',
    'harm',
    'complaints_findings',
  ];
  var RADIO_NAMES = ['borrower_type', 'loan_status', 'prior_application_status'];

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
    var fields = {};
    SESSION_FIELDS.forEach(function (id) {
      var el = $(id);
      fields[id] = el ? el.value : '';
    });
    var story = $('tool-input');
    var mode = $('mode-value');
    var claimMap = $('claim_map');
    var radios = {};
    RADIO_NAMES.forEach(function (n) {
      var checked = document.querySelector('input[name="' + n + '"]:checked');
      radios[n] = checked ? checked.value : '';
    });
    var checks = Array.prototype.slice
      .call(document.querySelectorAll('input[name="misconduct_category"]:checked'))
      .map(function (el) {
        return el.value;
      });
    return {
      name: name,
      date: new Date().toISOString(),
      mode: mode ? mode.value : '',
      story: story ? story.value : '',
      radios: radios,
      checks: checks,
      fields: fields,
      evidence: collectEvidence(),
      claimMap: claimMap ? claimMap.value : '',
      packet: lastPacket,
      output: lastOutputText,
    };
  }

  function applySession(session) {
    if (!session || !session.fields) return;
    Object.keys(session.fields).forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.value = session.fields[id] || '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (el.value && el.value.trim()) el.classList.add('is-filled');
      else el.classList.remove('is-filled');
    });
    if (session.radios) {
      Object.keys(session.radios).forEach(function (name) {
        var value = session.radios[name];
        if (!value) return;
        var radio = document.querySelector('input[name="' + name + '"][value="' + value + '"]');
        if (radio) {
          radio.checked = true;
          radio.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    }
    document.querySelectorAll('input[name="misconduct_category"]').forEach(function (box) {
      box.checked = !!(session.checks && session.checks.indexOf(box.value) !== -1);
      box.dispatchEvent(new Event('change', { bubbles: true }));
    });
    setEvidenceRows(session.evidence || []);
    var claimMap = $('claim_map');
    if (claimMap && session.claimMap != null) {
      claimMap.value = session.claimMap;
      claimMap.dispatchEvent(new Event('input', { bubbles: true }));
    }
    lastPacket = session.packet || '';
    if (session.mode) {
      var chip = document.querySelector('#mode-chips .lt-chip[data-mode="' + session.mode + '"]');
      if (chip) chip.click();
    }
    var story = $('tool-input');
    if (story && session.story != null) {
      story.value = session.story;
      story.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (session.output) {
      var out = $('output-text');
      if (out) {
        out.textContent = session.output;
        out.style.whiteSpace = 'pre-wrap';
        var dl = $('download-btn');
        if (dl) dl.disabled = false;
        lastOutputText = session.output;
      }
    }
    syncPillGroups();
    computeDateMath();
    if (window.LifeTool) LifeTool.toast('Packet loaded: ' + session.name);
  }

  function renderDrafts() {
    var list = $('drafts-list');
    if (!list) return;
    var arr = readDrafts();
    list.innerHTML = '';
    if (!arr.length) {
      var li = document.createElement('li');
      li.style.cssText = 'font-size:0.8rem;color:var(--text-faint);';
      li.textContent = 'No saved packets yet.';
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
      var det = (session.fields && session.fields.exact_statements) || '';
      ex.textContent = det.slice(0, 120) + (det.length > 120 ? '\u2026' : '');
      btn.appendChild(title);
      btn.appendChild(ex);
      btn.addEventListener('click', function () {
        applySession(session);
      });
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'hist-del';
      del.textContent = 'Delete this packet';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        var cur = readDrafts();
        cur.splice(idx, 1);
        writeDrafts(cur);
        renderDrafts();
        if (window.LifeTool) LifeTool.toast('Packet deleted');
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
      if (window.LifeTool) LifeTool.toast('Name the packet first');
      else alert('Name the packet first.');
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
    if (window.LifeTool) LifeTool.toast('Packet saved on this device');
  }

  // Past outputs history (this device).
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

  // Shared generation state.
  var lastPacket = '';
  var lastOutputText = '';

  function intakeFactsText() {
    collectEvidence();
    var parts = [];
    function val(id) {
      var el = $(id);
      return el ? el.value.trim() : '';
    }
    var name = val('applicant_name');
    if (name) parts.push('Your name: ' + name);
    var borrowerType = val('borrower_type');
    if (borrowerType) parts.push('Borrower type: ' + borrowerType);
    var school = val('school_name');
    if (school) parts.push('School name: ' + school);
    var program = val('program_credential');
    if (program) parts.push('Program or credential: ' + program);
    var startDate = val('enrollment_start_date');
    if (startDate) parts.push('Enrollment start date: ' + startDate);
    var endDate = val('enrollment_end_date');
    if (endDate) parts.push('Enrollment end date: ' + endDate);
    var math = val('date_math');
    if (math) parts.push('Computed date math: ' + math);
    var disbursement = val('loan_disbursement_date');
    if (disbursement) parts.push('Loan disbursement or consolidation date: ' + disbursement);
    var loanStatus = val('loan_status');
    if (loanStatus) parts.push('Loan status: ' + loanStatus);
    var categories = val('misconduct_categories');
    if (categories) parts.push('What went wrong: ' + categories);
    var statements = val('exact_statements');
    if (statements) parts.push('Exact statements or omissions: ' + statements);
    var who = val('who_said_when_how');
    if (who) parts.push('Who said it, when, and how: ' + who);
    var reliance = val('reliance');
    if (reliance) parts.push('What you did because of it: ' + reliance);
    var harm = val('harm');
    if (harm) parts.push('Harm: ' + harm);
    var evidence = val('evidence_summary');
    if (evidence) parts.push('Evidence you have: ' + evidence);
    var complaints = val('complaints_findings');
    if (complaints) parts.push('Complaints or legal findings you supplied: ' + complaints);
    var prior = val('prior_application_status');
    if (prior) parts.push('Prior application status: ' + prior);
    var story = $('tool-input');
    if (story && story.value.trim())
      parts.push('Anything else that belongs in the record: ' + story.value.trim());
    return parts.join('\n');
  }

  // Packet .txt download.
  function downloadPacketTxt() {
    var claimMap = $('claim_map') ? $('claim_map').value.trim() : '';
    if (!claimMap && !lastPacket) {
      if (window.LifeTool) LifeTool.toast('Generate a claim map or prep packet first');
      else alert('Generate a claim map or prep packet first.');
      return;
    }
    var lines = [];
    lines.push('BORROWER DEFENSE PREP PACKET');
    lines.push('Generated ' + new Date().toLocaleString() + ' - cyberscryb.com');
    lines.push('');
    lines.push('=== YOUR INTAKE ===');
    lines.push(intakeFactsText() || '(no intake entered)');
    if (claimMap) {
      lines.push('');
      lines.push('=== CLAIM MAP ===');
      lines.push(claimMap);
    }
    if (lastPacket) {
      lines.push('');
      lines.push('=== PREP PACKET ===');
      lines.push(lastPacket);
    }
    lines.push('');
    lines.push(
      'Not legal advice. Prep and organizer output only. Review every word against your own records, keep following your servicer instructions, and file for free at StudentAid.gov.'
    );
    var blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'borrower-defense-prep-packet.txt';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    if (window.LifeTool) LifeTool.toast('Packet downloaded');
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (!window.LifeTool) {
      console.error('LifeTool missing');
      return;
    }

    LifeTool.mount({
      toolId: TOOL_ID,
      emptyMessage:
        'Pick your borrower type, add your school and enrollment dates, then describe what the school said or left out so the helper can build your claim map and prep packet.',
      fieldIds: [
        'applicant_name',
        'borrower_type',
        'school_name',
        'program_credential',
        'enrollment_start_date',
        'enrollment_end_date',
        'date_math',
        'loan_disbursement_date',
        'loan_status',
        'misconduct_categories',
        'exact_statements',
        'who_said_when_how',
        'reliance',
        'harm',
        'evidence_summary',
        'complaints_findings',
        'prior_application_status',
        'claim_map',
      ],
      modeLabels: {
        'claim-map': 'Claim map',
        'prep-packet': 'Prep packet',
      },
      modeTips: {
        'claim-map': {
          title: 'Claim map mode',
          body: 'A claim matrix from your facts: each statement or omission lined up with who said it and when, what you did because of it, the harm, and the evidence you have. Gaps are flagged so you can see what to strengthen. Run this first; the prep packet reuses it automatically.',
        },
        'prep-packet': {
          title: 'Prep packet mode',
          body: 'The full prep artifact: a first-person statement draft, an evidence index, a chronology, and a missing-items checklist. If you generated the claim map first, it is included in the packet automatically.',
        },
      },
      criticalFields: [
        'borrower_type',
        'school_name',
        'program_credential',
        'enrollment_start_date',
        'enrollment_end_date',
        'loan_status',
        'misconduct_categories',
        'exact_statements',
        'who_said_when_how',
        'reliance',
        'harm',
        'prior_application_status',
      ],
    });

    // Pill groups feed the hidden fields for the prompt.
    RADIO_NAMES.concat(['misconduct_category']).forEach(function (n) {
      document.querySelectorAll('input[name="' + n + '"]').forEach(function (r) {
        r.addEventListener('change', syncPillGroups);
      });
    });
    syncPillGroups();

    // Enrollment date math is fully client-side and deterministic.
    ['enrollment_start_date', 'enrollment_end_date'].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('change', computeDateMath);
        el.addEventListener('input', computeDateMath);
      }
    });
    computeDateMath();

    // Evidence list starts with one empty row.
    var addBtn = $('evidence-add');
    if (addBtn)
      addBtn.addEventListener('click', function () {
        addEvidenceRow('');
      });
    addEvidenceRow('');
    collectEvidence();

    // Packet sessions library: save/load/delete named packets.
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
        if (!confirm('Delete all saved packets on this device?')) return;
        try {
          localStorage.removeItem(DRAFTS_KEY);
        } catch (e) {}
        renderDrafts();
        if (window.LifeTool) LifeTool.toast('Packets cleared');
      });
    renderDrafts();

    // Save every generated output to on-device history; chain the
    // claim-map output into the prep-packet call via the hidden field.
    document.addEventListener('cs:tool-result', function (e) {
      if (!e || !e.detail || e.detail.toolId !== TOOL_ID) return;
      var out = $(e.detail.outputId || 'output-text');
      var text = out ? out.innerText || out.textContent || '' : '';
      if (!text.trim()) return;
      lastOutputText = text.trim();
      saveOutputToHistory(text);
      var mode = $('mode-value') ? $('mode-value').value : '';
      if (mode === 'claim-map') {
        var h = $('claim_map');
        if (h) {
          h.value = text.trim();
          h.dispatchEvent(new Event('input', { bubbles: true }));
          if (window.LifeTool) LifeTool.toast('Claim map saved: the prep packet will use it');
        }
      } else if (mode === 'prep-packet') {
        lastPacket = text.trim();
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

    // Packet .txt download.
    var dlBtn = $('packet-download-btn');
    if (dlBtn) dlBtn.addEventListener('click', downloadPacketTxt);
  });
})();
