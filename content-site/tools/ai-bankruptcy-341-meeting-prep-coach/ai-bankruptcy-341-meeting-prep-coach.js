// ai-bankruptcy-341-meeting-prep-coach — flagship life tool boot
// Bankruptcy 341 meeting of creditors preparation: guided intake
// (chapter, meeting format from the user's notice, meeting date,
// assets and debts in plain words), a deterministic document checklist
// built on the photo ID and proof of Social Security number standard,
// deterministic days-until-meeting calendar math from the date the
// user entered, an AI prep summary and practice-feedback mode, a
// branching mock trustee practice flow (identity and signature
// questions, assets and debts completeness, transfers, income changes,
// Chapter 13 plan questions) with typed answers and one AI feedback
// note per answer, named prep sessions and past-output history in
// localStorage, and a printable packet plus .txt download. The tool
// never requests case numbers, Social Security numbers, or account
// numbers, and never predicts any outcome or discharge.
(function () {
  'use strict';

  var TOOL_ID = 'ai-bankruptcy-341-meeting-prep-coach';
  var HISTORY_KEY = 'cs_lt_letters_' + TOOL_ID;
  var DRAFTS_KEY = 'cs_drafts_' + TOOL_ID;
  var HISTORY_CAP = 20;
  var MAX_MOCK_EXCHANGES = 8;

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

  // ── Deterministic days-until-meeting math ───────────────
  // Calendar math from the meeting date the user entered only. The
  // 7-days-before date is shown as a reference because U.S. Trustee
  // guidance uses at least 7 days before the meeting for the most
  // recent federal tax return; the box always says the trustee and
  // court notices control every deadline. The tool sets no deadlines
  // and predicts no outcome.
  function computeCountdown() {
    var meeting = parseDateInput($('meeting_date'));
    var box = $('deadline-box');
    var mathHidden = $('deadline_math');
    var text = '';
    if (meeting) {
      var today = new Date();
      today.setHours(12, 0, 0, 0);
      var remaining = Math.ceil((meeting.getTime() - today.getTime()) / 86400000);
      var h = 'Meeting ' + fmtDate(meeting);
      if (remaining > 1) h += '; ' + remaining + ' days away';
      else if (remaining === 1) h += '; tomorrow';
      else if (remaining === 0) h += '; today';
      else h += '; ' + Math.abs(remaining) + ' days past';
      var weekBefore = new Date(meeting.getTime() - 7 * 86400000);
      h +=
        '. Seven days before your meeting date is ' +
        fmtDate(weekBefore) +
        ' (reference only: U.S. Trustee guidance uses at least 7 days before the meeting for the most recent federal tax return)';
      text = h;
    }
    if (mathHidden) {
      mathHidden.value = text;
      mathHidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (box) {
      if (text) {
        box.innerHTML =
          '<strong>Meeting countdown:</strong> ' +
          escapeHtml(text) +
          '. Calendar math from the date you entered only. Your trustee and court notices control every deadline; confirm them there, not here.';
      } else {
        box.innerHTML =
          '<strong>Meeting countdown:</strong> enter the meeting date from your notice to see how many days you have left. Calendar math from the date you entered only. Your trustee and court notices control every deadline; confirm them there, not here.';
      }
    }
  }

  // ── Pill groups -> hidden fields for the prompt ──────────
  var PILL_GROUPS = [
    'chapter',
    'meeting_format',
    'attorney_status',
    'transfers_flag',
    'income_change',
  ];

  function syncPill(name) {
    var checked = document.querySelector('input[name="' + name + '"]:checked');
    var hidden = $(name);
    if (hidden) {
      hidden.value = checked ? checked.value : '';
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function syncAllPills() {
    PILL_GROUPS.forEach(syncPill);
  }

  function pillValue(name) {
    var hidden = $(name);
    return hidden ? hidden.value : '';
  }

  // ── Document checklist -> hidden summary ─────────────────
  function docChecks() {
    return Array.prototype.slice.call(document.querySelectorAll('.doc-check'));
  }

  function collectDocs() {
    var have = [];
    var todo = [];
    docChecks().forEach(function (el) {
      var label = el.getAttribute('data-doc') || '';
      if (!label) return;
      if (el.checked) have.push(label);
      else todo.push(label);
    });
    var summary =
      'Checked off (' +
      have.length +
      ' of ' +
      (have.length + todo.length) +
      '): ' +
      (have.length ? have.join('; ') : 'none yet') +
      '. Still to do: ' +
      (todo.length ? todo.join('; ') : 'nothing; all items checked');
    var hidden = $('doc_summary');
    if (hidden) {
      hidden.value = summary;
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return { have: have, todo: todo, summary: summary };
  }

  function setDocs(haveLabels) {
    var set = {};
    (haveLabels || []).forEach(function (l) {
      set[l] = true;
    });
    docChecks().forEach(function (el) {
      el.checked = !!set[el.getAttribute('data-doc') || ''];
    });
    collectDocs();
  }

  // ── Named prep sessions (this device) ────────────────────
  var SESSION_FIELDS = ['your_name', 'meeting_date', 'assets_notes'];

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
    var radios = {};
    PILL_GROUPS.forEach(function (g) {
      var checked = document.querySelector('input[name="' + g + '"]:checked');
      radios[g] = checked ? checked.value : '';
    });
    var story = $('tool-input');
    var mode = $('mode-value');
    return {
      name: name,
      date: new Date().toISOString(),
      mode: mode ? mode.value : '',
      story: story ? story.value : '',
      radios: radios,
      fields: fields,
      docsHave: collectDocs().have,
      summary: lastSummary,
      transcript: mockTranscript.slice(),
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
      Object.keys(session.radios).forEach(function (g) {
        var val = session.radios[g];
        if (!val) return;
        var radio = document.querySelector('input[name="' + g + '"][value="' + val + '"]');
        if (radio) {
          radio.checked = true;
          radio.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    }
    setDocs(session.docsHave || []);
    lastSummary = session.summary || '';
    mockTranscript = Array.isArray(session.transcript) ? session.transcript : [];
    mockAnswers = mockTranscript.filter(function (m) {
      return m.role === 'you';
    }).length;
    mockQueue = buildQuestionQueue();
    mockIndex = Math.min(mockAnswers, mockQueue.length);
    renderMock();
    updateMockCount();
    if (mockTranscript.length) {
      setMockUI(mockIndex >= mockQueue.length ? 'done' : 'live');
    } else {
      setMockUI('idle');
    }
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
    syncAllPills();
    computeCountdown();
    if (window.LifeTool) LifeTool.toast('Session loaded: ' + session.name);
  }

  function renderDrafts() {
    var list = $('drafts-list');
    if (!list) return;
    var arr = readDrafts();
    list.innerHTML = '';
    if (!arr.length) {
      var li = document.createElement('li');
      li.style.cssText = 'font-size:0.8rem;color:var(--text-faint);';
      li.textContent = 'No saved sessions yet.';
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
      var det = (session.fields && session.fields.assets_notes) || '';
      ex.textContent = det.slice(0, 120) + (det.length > 120 ? '\u2026' : '');
      btn.appendChild(title);
      btn.appendChild(ex);
      btn.addEventListener('click', function () {
        applySession(session);
      });
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'hist-del';
      del.textContent = 'Delete this session';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        var cur = readDrafts();
        cur.splice(idx, 1);
        writeDrafts(cur);
        renderDrafts();
        if (window.LifeTool) LifeTool.toast('Session deleted');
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
      if (window.LifeTool) LifeTool.toast('Name the session first');
      else alert('Name the session first.');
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
    if (window.LifeTool) LifeTool.toast('Session saved on this device');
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

  // ── Shared generation state ──────────────────────────────
  var lastSummary = '';
  var lastOutputText = '';
  var mockTranscript = [];
  var mockQueue = [];
  var mockIndex = 0;
  var mockAnswers = 0;
  var mockBusy = false;

  function intakeFactsText() {
    collectDocs();
    var parts = [];
    function val(id) {
      var el = $(id);
      return el ? el.value.trim() : '';
    }
    var name = val('your_name');
    if (name) parts.push('Name: ' + name);
    var chapter = val('chapter');
    if (chapter) parts.push('Chapter: ' + chapter);
    var format = val('meeting_format');
    if (format) parts.push('Meeting format from notice: ' + format);
    var meeting = val('meeting_date');
    if (meeting) parts.push('Meeting date: ' + meeting);
    var math = val('deadline_math');
    if (math) parts.push('Computed days until meeting: ' + math);
    var attorney = val('attorney_status');
    if (attorney) parts.push('Attorney status: ' + attorney);
    var transfers = val('transfers_flag');
    if (transfers) parts.push('Transfers practice flag: ' + transfers);
    var income = val('income_change');
    if (income) parts.push('Income since filing: ' + income);
    var assets = val('assets_notes');
    if (assets) parts.push('Assets and debts in own words: ' + assets);
    var docs = val('doc_summary');
    if (docs) parts.push('Document checklist status: ' + docs);
    var story = $('tool-input');
    if (story && story.value.trim()) parts.push('Questions or worries: ' + story.value.trim());
    return parts.join('\n');
  }

  function transcriptText() {
    return mockTranscript
      .map(function (m) {
        if (m.role === 'trustee') return 'TRUSTEE: ' + m.text;
        if (m.role === 'feedback') return 'FEEDBACK: ' + m.text;
        return 'YOU: ' + m.text;
      })
      .join('\n');
  }

  // ── Branching mock trustee question bank ─────────────────
  // Question order is deterministic and branches from the intake:
  // identity and signature questions first, then assets and debts
  // completeness, a transfers follow-up only when the intake flags
  // transfers, an income follow-up when income changed or is unsure,
  // and Chapter 13 plan questions only for Chapter 13. The closing
  // correction question always ends the practice. The AI writes the
  // feedback note on each answer; it never writes the questions.
  function buildQuestionQueue() {
    var chapter = pillValue('chapter');
    var transfers = pillValue('transfers_flag');
    var income = pillValue('income_change');
    var queue = [
      'Please state your full name for the record. Does the name on your photo identification match the name on your bankruptcy petition?',
      'Did you sign your bankruptcy petition and schedules, and did you read them before you signed?',
      'Are all of your assets listed in your schedules, including bank accounts, vehicles, and anything you own together with someone else? Do not give account numbers.',
      'Are all of your debts listed in your schedules, including debts you plan to keep paying?',
      'Have you given away, sold, or transferred any property, or repaid money to a family member or friend, before filing?',
    ];
    if (transfers.indexOf('Yes') === 0) {
      queue.push(
        'Walk through that transfer or repayment in plain terms: what it was, roughly when it happened, and what you received in return. Do not give account numbers.'
      );
    }
    queue.push('Has your income or employment changed since you filed your case?');
    if (income.indexOf('changed') !== -1 || income.indexOf('Not sure') === 0) {
      queue.push('What changed about your income or employment, and when did it change?');
    }
    if (chapter === 'Chapter 13') {
      queue.push('Are you current on your Chapter 13 plan payments?');
      queue.push(
        'Has anything changed that affects your ability to keep making your plan payment?'
      );
    }
    queue.push('Is the income and expense information in your paperwork still accurate today?');
    var closing =
      'Is there anything in your paperwork you want to correct or add before we finish?';
    var capped = queue.slice(0, MAX_MOCK_EXCHANGES - 1);
    capped.push(closing);
    return capped;
  }

  // ── Mock trustee room ────────────────────────────────────
  function renderMock() {
    var box = $('mock-transcript');
    if (!box) return;
    box.innerHTML = '';
    if (!mockTranscript.length) {
      var p = document.createElement('p');
      p.className = 'lt-side-note';
      p.style.margin = '0';
      p.id = 'mock-empty';
      p.textContent =
        'No mock practice yet. Press \u201cStart mock practice\u201d when your intake is ready.';
      box.appendChild(p);
      return;
    }
    mockTranscript.forEach(function (m) {
      var b = document.createElement('div');
      b.className = 'mock-bubble ' + m.role;
      var who = document.createElement('strong');
      who.textContent =
        m.role === 'trustee' ? 'Trustee: ' : m.role === 'feedback' ? 'Feedback: ' : 'You: ';
      b.appendChild(who);
      b.appendChild(document.createTextNode(m.text));
      box.appendChild(b);
    });
    box.scrollTop = box.scrollHeight;
  }

  function updateMockCount() {
    var c = $('mock-count');
    var total = mockQueue.length || MAX_MOCK_EXCHANGES;
    if (c) c.textContent = mockAnswers + ' of ' + total + ' exchanges';
  }

  // state: 'idle' | 'live' | 'done'
  function setMockUI(state) {
    var start = $('mock-start-btn');
    var row = $('mock-answer-row');
    var end = $('mock-end-btn');
    var badge = $('mock-status');
    if (state === 'live') {
      if (start) start.disabled = true;
      if (row) row.hidden = false;
      if (end) end.hidden = false;
      if (badge) {
        badge.textContent = 'In progress';
        badge.classList.add('show');
      }
      var ans = $('mock-answer');
      if (ans) ans.focus();
    } else if (state === 'done') {
      if (start) start.disabled = true;
      if (row) row.hidden = true;
      if (end) end.hidden = true;
      if (badge) {
        badge.textContent = 'Mock practice complete';
        badge.classList.add('show');
      }
    } else {
      if (start) start.disabled = false;
      if (row) row.hidden = true;
      if (end) end.hidden = true;
      if (badge) {
        badge.textContent = 'Not started';
        badge.classList.remove('show');
      }
    }
    updateMockCount();
  }

  function feedbackCall(inputText) {
    return fetch('/api/ai-generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tool: TOOL_ID,
        input: inputText,
        params: { mode: 'mock-feedback', modeLabel: 'Mock trustee practice feedback' },
      }),
    })
      .then(function (res) {
        if (!res.ok) throw new Error('Request failed (' + res.status + '). Please try again.');
        return res.json();
      })
      .then(function (data) {
        var result = (data && data.result) || '';
        if (!result.trim()) throw new Error('Empty response. Please try again.');
        return result.trim();
      });
  }

  function startMock() {
    if (mockBusy) return;
    syncAllPills();
    var facts = intakeFactsText();
    if (!pillValue('chapter') || !facts) {
      if (window.LifeTool) LifeTool.toast('Pick your chapter and fill in your intake first');
      else alert('Pick your chapter and fill in your intake first.');
      return;
    }
    mockQueue = buildQuestionQueue();
    mockIndex = 0;
    mockAnswers = 0;
    mockTranscript = [{ role: 'trustee', text: mockQueue[0] }];
    setMockUI('live');
    renderMock();
    updateMockCount();
    if (window.LifeTool) LifeTool.toast('The mock trustee is ready. Answer, then get feedback.');
  }

  function askNext() {
    if (mockBusy) return;
    var ansEl = $('mock-answer');
    var ans = ansEl ? ansEl.value.trim() : '';
    if (!ans) {
      if (window.LifeTool) LifeTool.toast('Type your practice answer first');
      else alert('Type your practice answer first.');
      if (ansEl) ansEl.focus();
      return;
    }
    if (mockIndex >= mockQueue.length) return;
    var question = mockQueue[mockIndex];
    var finalRound = mockIndex >= mockQueue.length - 1;
    mockAnswers += 1;
    mockTranscript.push({ role: 'you', text: ans });
    if (ansEl) ansEl.value = '';
    mockBusy = true;
    renderMock();
    updateMockCount();
    var input =
      'MOCK 341 PRACTICE FEEDBACK REQUEST.\n\nIntake facts:\n' +
      intakeFactsText() +
      '\n\nTrustee question ' +
      (mockIndex + 1) +
      ' of ' +
      mockQueue.length +
      ': ' +
      question +
      '\n\nPractice answer: ' +
      ans +
      (finalRound
        ? '\n\nTHIS IS THE FINAL EXCHANGE. Give your short feedback note on this answer, then a brief closing readiness remark (what improved, what still needs practice). Ask no further question and predict no outcome.'
        : '\n\nGive one short feedback note on this answer only: one thing to keep, one thing to fix. Ask no question; the next question is already set.');
    feedbackCall(input)
      .then(function (note) {
        mockTranscript.push({ role: 'feedback', text: note });
        mockIndex += 1;
        if (mockIndex < mockQueue.length) {
          mockTranscript.push({ role: 'trustee', text: mockQueue[mockIndex] });
        }
        renderMock();
        updateMockCount();
        if (finalRound) {
          setMockUI('done');
          if (window.LifeTool) LifeTool.toast('Mock practice complete');
        }
      })
      .catch(function (err) {
        // Roll back so the user can retry this exchange.
        mockAnswers -= 1;
        mockTranscript.pop();
        renderMock();
        updateMockCount();
        if (window.LifeTool) LifeTool.toast(err.message || 'Request failed. Try again.');
      })
      .then(function () {
        mockBusy = false;
      });
  }

  function endMockEarly() {
    if (mockBusy) return;
    mockBusy = false;
    setMockUI('done');
    var badge = $('mock-status');
    if (badge) badge.textContent = 'Ended early';
    mockTranscript.push({
      role: 'feedback',
      text: 'Mock practice ended. Review the feedback above and re-run any exchange you want to practice again.',
    });
    renderMock();
    if (window.LifeTool) LifeTool.toast('Mock practice ended');
  }

  // ── Prep packet: printable text + .txt download ──────────
  function buildPacketText() {
    var lines = [];
    lines.push('BANKRUPTCY 341 MEETING PREP PACKET');
    lines.push('Generated ' + new Date().toLocaleString() + ' — cyberscryb.com');
    lines.push('');
    lines.push('=== YOUR INTAKE ===');
    lines.push(intakeFactsText() || '(no intake entered)');
    if (lastSummary) {
      lines.push('');
      lines.push('=== PREP SUMMARY ===');
      lines.push(lastSummary);
    } else if (lastOutputText) {
      lines.push('');
      lines.push('=== LATEST OUTPUT ===');
      lines.push(lastOutputText);
    }
    if (mockTranscript.length) {
      lines.push('');
      lines.push('=== MOCK TRUSTEE PRACTICE TRANSCRIPT ===');
      lines.push(transcriptText());
    }
    lines.push('');
    lines.push(
      'Preparation only, not legal advice. Confirm every deadline against your trustee and court notices, and review your case with a bankruptcy attorney or legal aid organization before your meeting.'
    );
    return lines.join('\n');
  }

  function hasPacketContent() {
    return !!(lastSummary || lastOutputText || mockTranscript.length);
  }

  function downloadPacketTxt() {
    if (!hasPacketContent()) {
      if (window.LifeTool) LifeTool.toast('Generate a prep summary or run the mock practice first');
      else alert('Generate a prep summary or run the mock practice first.');
      return;
    }
    var blob = new Blob([buildPacketText()], { type: 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'bankruptcy-341-meeting-prep-packet.txt';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    if (window.LifeTool) LifeTool.toast('Packet downloaded');
  }

  function printPacket() {
    if (!hasPacketContent()) {
      if (window.LifeTool)
        LifeTool.toast('Generate a prep summary or run the mock practice first, then print');
      else alert('Generate a prep summary or run the mock practice first, then print.');
      return;
    }
    var area = $('print-area');
    if (area) area.textContent = buildPacketText();
    window.print();
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (!window.LifeTool) {
      console.error('LifeTool missing');
      return;
    }

    LifeTool.mount({
      toolId: TOOL_ID,
      emptyMessage:
        'Pick your chapter and the meeting format from your notice, then add your assets and debts so the coach can build your prep summary.',
      fieldIds: [
        'your_name',
        'meeting_date',
        'deadline_math',
        'chapter',
        'meeting_format',
        'attorney_status',
        'transfers_flag',
        'income_change',
        'assets_notes',
        'doc_summary',
      ],
      modeLabels: {
        'prep-summary': 'Prep summary',
        'mock-trustee': 'Practice feedback',
      },
      modeTips: {
        'prep-summary': {
          title: 'Prep summary mode',
          body: 'One summary from your facts: your meeting snapshot, your document checklist status, the questions to expect, and your practice priorities. Run this first; the mock trustee room uses the same intake.',
        },
        'mock-trustee': {
          title: 'Practice feedback mode',
          body: 'Feedback on how your intake answers would land: vague spots, gaps against your own facts, and clearer factual phrasing. For live question-and-answer rehearsal, use the mock trustee room below.',
        },
      },
      criticalFields: ['chapter', 'meeting_format', 'assets_notes'],
    });

    // Pill groups feed the hidden fields for the prompt.
    PILL_GROUPS.forEach(function (name) {
      document.querySelectorAll('input[name="' + name + '"]').forEach(function (r) {
        r.addEventListener('change', function () {
          syncPill(name);
        });
      });
    });
    syncAllPills();

    // Meeting countdown math is fully client-side and deterministic.
    var meetingEl = $('meeting_date');
    if (meetingEl) {
      meetingEl.addEventListener('change', computeCountdown);
      meetingEl.addEventListener('input', computeCountdown);
    }
    computeCountdown();

    // Document checklist feeds the hidden summary for the prompt.
    docChecks().forEach(function (el) {
      el.addEventListener('change', collectDocs);
    });
    collectDocs();

    // Prep sessions library: save/load/delete named sessions.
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
        if (!confirm('Delete all saved sessions on this device?')) return;
        try {
          localStorage.removeItem(DRAFTS_KEY);
        } catch (e) {}
        renderDrafts();
        if (window.LifeTool) LifeTool.toast('Sessions cleared');
      });
    renderDrafts();

    // Save every generated output to on-device history; keep the
    // prep summary for the printable packet.
    document.addEventListener('cs:tool-result', function (e) {
      if (!e || !e.detail || e.detail.toolId !== TOOL_ID) return;
      var out = $(e.detail.outputId || 'output-text');
      var text = out ? out.innerText || out.textContent || '' : '';
      if (!text.trim()) return;
      lastOutputText = text.trim();
      saveOutputToHistory(text);
      var mode = $('mode-value') ? $('mode-value').value : '';
      if (mode === 'prep-summary') {
        lastSummary = text.trim();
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

    // Mock trustee room.
    var startBtn = $('mock-start-btn');
    if (startBtn) startBtn.addEventListener('click', startMock);
    var nextBtn = $('mock-next-btn');
    if (nextBtn) nextBtn.addEventListener('click', askNext);
    var ansInput = $('mock-answer');
    if (ansInput)
      ansInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          askNext();
        }
      });
    var endBtn = $('mock-end-btn');
    if (endBtn) endBtn.addEventListener('click', endMockEarly);

    // Prep packet .txt download and print.
    var dlBtn = $('packet-download-btn');
    if (dlBtn) dlBtn.addEventListener('click', downloadPacketTxt);
    var printBtn = $('packet-print-btn');
    if (printBtn) printBtn.addEventListener('click', printPacket);
    window.__cs341Print = printPacket;
  });
})();
