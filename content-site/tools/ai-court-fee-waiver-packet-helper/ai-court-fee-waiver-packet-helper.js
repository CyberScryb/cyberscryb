// ai-court-fee-waiver-packet-helper: court fee waiver
// preparation tool boot. Guided packet prep: state and
// household size entered by the user, repeatable income
// sources with pay frequency, deterministic client-side
// conversion to monthly and annual totals (weekly x52/12,
// biweekly x26/12, semimonthly x2, monthly x1, annual /12),
// a preparation-only comparison against 125 percent of the
// 2026 federal poverty guideline for the 48 contiguous
// states and the District of Columbia (Alaska and Hawaii
// show a verify-with-the-court label instead of a number),
// public-benefit flags, a monthly basic-needs expense
// worksheet with totals, a proof-of-income document
// checklist, a printable packet with .txt download, named
// drafts in localStorage, and an optional AI hardship
// statement worksheet that only organizes user facts with
// placeholders. Preparation only: no filing, no eligibility
// decision, no outcome prediction, no legal advice, and no
// legal citations in generated output. The tool never asks
// for a Social Security number, date of birth, case number,
// or account number.
(function () {
  'use strict';

  var TOOL_ID = 'ai-court-fee-waiver-packet-helper';
  var HISTORY_KEY = 'cs_lt_letters_' + TOOL_ID;
  var DRAFTS_KEY = 'cs_drafts_' + TOOL_ID;
  var HISTORY_CAP = 20;

  // 125 percent of the 2026 federal poverty guideline, 48
  // contiguous states and District of Columbia, households
  // 1 through 8. Add 7100 per additional person.
  var FPL125 = [19950, 27050, 34150, 41250, 48350, 55450, 62550, 69650];
  var FPL125_EXTRA = 7100;

  var FREQ_MONTHLY = {
    weekly: 52 / 12,
    biweekly: 26 / 12,
    semimonthly: 2,
    monthly: 1,
    annual: 1 / 12,
  };
  var FREQ_LABEL = {
    weekly: 'weekly',
    biweekly: 'every two weeks',
    semimonthly: 'twice a month',
    monthly: 'monthly',
    annual: 'yearly',
  };

  var lastPacket = '';
  var lastOutputText = '';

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

  function parseAmount(v) {
    var n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, ''));
    return isNaN(n) ? null : n;
  }

  function fmtMoney(n) {
    if (n == null || isNaN(n)) return '$0.00';
    var neg = n < 0;
    var parts = Math.abs(n).toFixed(2).split('.');
    var whole = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-$' : '$') + whole + '.' + parts[1];
  }

  function fmtMoneyRound(n) {
    if (n == null || isNaN(n)) return '$0';
    var neg = n < 0;
    var whole = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-$' : '$') + whole;
  }

  function guideline125(size) {
    if (!size || size < 1) return null;
    if (size <= 8) return FPL125[size - 1];
    return FPL125[7] + (size - 8) * FPL125_EXTRA;
  }

  function isVerifyState(state) {
    return state === 'Alaska' || state === 'Hawaii';
  }

  // Income rows (repeatable, built on this device)
  function incomeRowHtml(idx, entry) {
    var e = entry || {};
    var freq = e.freq || 'monthly';
    function opt(v, label) {
      return (
        '<option value="' + v + '"' + (freq === v ? ' selected' : '') + '>' + label + '</option>'
      );
    }
    return (
      '<div class="inc-row-head"><span>Income source ' +
      (idx + 1) +
      '</span>' +
      '<button type="button" class="inc-del" aria-label="Remove income source ' +
      (idx + 1) +
      '">&times;</button></div>' +
      '<div class="lt-row">' +
      '<div class="lt-field"><label class="lt-label">Label</label>' +
      '<input class="lt-input inc-label" type="text" placeholder="Example: Job 1" value="' +
      escapeHtml(e.label || '') +
      '" /></div>' +
      '<div class="lt-field"><label class="lt-label">Amount</label>' +
      '<input class="lt-input inc-amount" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0" value="' +
      escapeHtml(e.amount || '') +
      '" /></div>' +
      '<div class="lt-field"><label class="lt-label">How often</label>' +
      '<select class="lt-input inc-freq">' +
      opt('weekly', 'Weekly') +
      opt('biweekly', 'Every two weeks') +
      opt('semimonthly', 'Twice a month') +
      opt('monthly', 'Monthly') +
      opt('annual', 'Yearly') +
      '</select></div>' +
      '</div>' +
      '<div class="inc-converted" aria-live="polite"></div>'
    );
  }

  function addIncomeRow(entry) {
    var list = $('income-list');
    if (!list) return;
    var row = document.createElement('div');
    row.className = 'inc-row';
    row.innerHTML = incomeRowHtml(list.children.length, entry);
    list.appendChild(row);
    renumberIncomeRows();
  }

  function renumberIncomeRows() {
    var list = $('income-list');
    if (!list) return;
    Array.prototype.forEach.call(list.children, function (row, idx) {
      var head = row.querySelector('.inc-row-head span');
      if (head) head.textContent = 'Income source ' + (idx + 1);
      var del = row.querySelector('.inc-del');
      if (del) del.setAttribute('aria-label', 'Remove income source ' + (idx + 1));
    });
  }

  function setIncomeRows(entries) {
    var list = $('income-list');
    if (!list) return;
    list.innerHTML = '';
    var arr = entries && entries.length ? entries : [{}];
    arr.forEach(function (e) {
      addIncomeRow(e);
    });
  }

  function readIncome() {
    var out = [];
    document.querySelectorAll('#income-list .inc-row').forEach(function (row) {
      var labelEl = row.querySelector('.inc-label');
      var amountEl = row.querySelector('.inc-amount');
      var freqEl = row.querySelector('.inc-freq');
      var amount = amountEl ? parseAmount(amountEl.value) : null;
      var freq = freqEl ? freqEl.value : 'monthly';
      var factor = FREQ_MONTHLY[freq] || 1;
      var monthly = amount == null ? null : amount * factor;
      out.push({
        label: labelEl ? labelEl.value.trim() : '',
        amountRaw: amountEl ? amountEl.value : '',
        amount: amount,
        freq: freq,
        monthly: monthly,
        annual: monthly == null ? null : monthly * 12,
        row: row,
      });
    });
    return out;
  }

  function readExpenses() {
    var out = [];
    var total = 0;
    var any = false;
    document.querySelectorAll('.exp-input').forEach(function (el) {
      var v = parseAmount(el.value);
      if (v != null) {
        any = true;
        total += v;
        out.push({ name: el.getAttribute('data-exp') || el.id, amount: v });
      }
    });
    return { items: out, total: total, any: any };
  }

  function readChecked(selector) {
    var out = [];
    document.querySelectorAll(selector).forEach(function (el) {
      if (el.checked) out.push(el.value);
    });
    return out;
  }

  function readState() {
    var state = $('fee_state') ? $('fee_state').value : '';
    var sizeRaw = $('household_size') ? $('household_size').value : '';
    var size = parseInt(sizeRaw, 10);
    if (isNaN(size) || size < 1) size = null;
    var fee = $('fee_amount') ? parseAmount($('fee_amount').value) : null;
    var income = readIncome();
    var monthlyTotal = 0;
    var annualTotal = 0;
    var counted = 0;
    income.forEach(function (e) {
      if (e.monthly != null) {
        monthlyTotal += e.monthly;
        annualTotal += e.annual;
        counted++;
      }
    });
    var expenses = readExpenses();
    var benefits = readChecked('.benefit-check');
    var docsHave = readChecked('.doc-check');
    var docsAll = [];
    document.querySelectorAll('.doc-check').forEach(function (el) {
      docsAll.push(el.value);
    });
    var docsMissing = docsAll.filter(function (d) {
      return docsHave.indexOf(d) === -1;
    });
    return {
      state: state,
      size: size,
      fee: fee,
      income: income,
      counted: counted,
      monthlyTotal: monthlyTotal,
      annualTotal: annualTotal,
      expenses: expenses,
      benefits: benefits,
      docsHave: docsHave,
      docsMissing: docsMissing,
    };
  }

  function incomeLine(e, idx) {
    var label = e.label || 'Income source ' + (idx + 1);
    if (e.amount == null) return label + ': amount not entered yet';
    return (
      label +
      ': ' +
      fmtMoney(e.amount) +
      ' ' +
      (FREQ_LABEL[e.freq] || e.freq) +
      ' = ' +
      fmtMoney(e.monthly) +
      ' per month, ' +
      fmtMoney(e.annual) +
      ' per year'
    );
  }

  function comparisonText(s) {
    if (!s.state || !s.size || !s.counted) {
      return (
        'Comparison line: enter your state, household size, and at least one income amount ' +
        'and the tool shows your monthly and annual totals next to 125 percent of the 2026 ' +
        'federal poverty guideline for your household size. This is preparation information ' +
        'only. It is not an eligibility decision, and courts apply their own standards. The ' +
        'court decides; verify the form, the fee, and the rules with the clerk.'
      );
    }
    var head =
      'Your entered income totals: ' +
      fmtMoney(s.monthlyTotal) +
      ' per month, ' +
      fmtMoney(s.annualTotal) +
      ' per year (household of ' +
      s.size +
      ', ' +
      s.state +
      '). ';
    if (isVerifyState(s.state)) {
      return (
        head +
        'Alaska and Hawaii use different poverty guideline figures, so no comparison number ' +
        'is shown here. Verify the figure and the standard with the court clerk. This is ' +
        'preparation information only; the court decides.'
      );
    }
    var line = guideline125(s.size);
    var diff = s.annualTotal - line;
    var rel =
      diff <= 0
        ? 'falls below that line by ' + fmtMoneyRound(Math.abs(diff))
        : 'falls above that line by ' + fmtMoneyRound(diff);
    return (
      head +
      'The 125 percent line for a household of ' +
      s.size +
      ' is ' +
      fmtMoneyRound(line) +
      ' per year. Your entered annual total ' +
      rel +
      '. This is preparation information only. It is not an eligibility decision: courts ' +
      'set their own standards and may also consider expenses and hardship. The court ' +
      'decides; verify the form, the fee, and the rules with the clerk.'
    );
  }

  function checksText(s) {
    var lines = [];
    if (!s.state) lines.push('Still needed: pick your state.');
    if (!s.size) lines.push('Still needed: enter your household size.');
    if (!s.counted) {
      lines.push('Still needed: enter at least one income amount with its pay frequency.');
    } else {
      lines.push(
        'Income counted from ' +
          s.counted +
          (s.counted === 1 ? ' source' : ' sources') +
          ': ' +
          fmtMoney(s.monthlyTotal) +
          ' per month, ' +
          fmtMoney(s.annualTotal) +
          ' per year.'
      );
    }
    if (s.expenses.any) {
      var leftover = s.monthlyTotal - s.expenses.total;
      lines.push(
        'Basic-needs expenses total ' +
          fmtMoney(s.expenses.total) +
          ' per month. Entered monthly income minus entered basic needs: ' +
          fmtMoney(leftover) +
          '.'
      );
    } else {
      lines.push('Still needed: enter your monthly basic-needs expenses.');
    }
    if (s.fee != null) {
      lines.push(
        'Court fee you entered: ' + fmtMoney(s.fee) + '. Verify the current fee with the clerk.'
      );
    }
    if (s.benefits.length) {
      lines.push(
        'Benefits flagged: ' +
          s.benefits.join(', ') +
          '. Many courts treat benefit receipt as one route to a waiver; bring proof. The ' +
          'court still decides.'
      );
    }
    if (s.docsMissing.length) {
      lines.push('Documents still to gather: ' + s.docsMissing.join('; ') + '.');
    } else {
      lines.push('Every document on the checklist is marked as in hand.');
    }
    lines.push(
      'Preparation only: the court decides. Verify the form, the fee, and the rules with ' +
        'the court clerk.'
    );
    return lines.join('\n');
  }

  function setHidden(id, value) {
    var el = $(id);
    if (el) el.value = value || '';
  }

  function refreshAll() {
    var s = readState();

    s.income.forEach(function (e) {
      var box = e.row ? e.row.querySelector('.inc-converted') : null;
      if (!box) return;
      box.textContent =
        e.amount == null
          ? 'Enter an amount to see the monthly and annual conversion.'
          : 'Converts to ' +
            fmtMoney(e.monthly) +
            ' per month, ' +
            fmtMoney(e.annual) +
            ' per year.';
    });

    var incomeSummary = s.counted
      ? s.income
          .map(function (e, idx) {
            return incomeLine(e, idx);
          })
          .join('\n') +
        '\nTotals: ' +
        fmtMoney(s.monthlyTotal) +
        ' per month, ' +
        fmtMoney(s.annualTotal) +
        ' per year.'
      : '';
    setHidden('income_summary', incomeSummary);

    var compare = comparisonText(s);
    var compareBox = $('compare-box');
    if (compareBox) {
      compareBox.innerHTML =
        '<strong>Comparison line:</strong> ' +
        escapeHtml(compare.replace(/^Comparison line: /, ''));
    }
    setHidden('comparison_summary', s.state && s.size && s.counted ? compare : '');

    setHidden(
      'benefits_summary',
      s.benefits.length
        ? 'Public benefits flagged: ' +
            s.benefits.join(', ') +
            '. Many courts treat benefit receipt as one route to a waiver; bring proof. The court still decides.'
        : ''
    );

    setHidden(
      'expenses_summary',
      s.expenses.any
        ? s.expenses.items
            .map(function (i) {
              return i.name + ': ' + fmtMoney(i.amount) + ' per month';
            })
            .join('\n') +
            '\nTotal basic-needs expenses: ' +
            fmtMoney(s.expenses.total) +
            ' per month.'
        : ''
    );

    setHidden(
      'documents_summary',
      'Have it: ' +
        (s.docsHave.length ? s.docsHave.join('; ') : 'none marked yet') +
        '\nStill to gather: ' +
        (s.docsMissing.length ? s.docsMissing.join('; ') : 'none')
    );

    var checks = checksText(s);
    var checksBox = $('checks-box');
    if (checksBox) checksBox.textContent = checks;
    setHidden('prep_checks', checks);
  }

  // Packet (built on this device)
  function buildPacketText() {
    var s = readState();
    var notes = $('tool-input') ? $('tool-input').value.trim() : '';
    var lines = [];
    lines.push('COURT FEE WAIVER PREP PACKET');
    lines.push(
      'Preparation only. The court decides. Verify the form, the fee, and the rules with the court clerk.'
    );
    lines.push('');
    lines.push('=== HOUSEHOLD ===');
    lines.push('State: ' + (s.state || '(not picked yet)'));
    lines.push('Household size: ' + (s.size || '(not entered yet)'));
    lines.push(
      'Court fee you entered: ' +
        (s.fee != null
          ? fmtMoney(s.fee) + ' (verify the current fee with the clerk)'
          : '(not entered)')
    );
    lines.push('');
    lines.push('=== INCOME ===');
    if (s.counted) {
      s.income.forEach(function (e, idx) {
        lines.push('- ' + incomeLine(e, idx));
      });
      lines.push(
        'Totals: ' +
          fmtMoney(s.monthlyTotal) +
          ' per month, ' +
          fmtMoney(s.annualTotal) +
          ' per year.'
      );
    } else {
      lines.push('(no income amounts entered yet)');
    }
    lines.push('');
    lines.push('=== COMPARISON LINE (PREPARATION ONLY) ===');
    lines.push(comparisonText(s));
    lines.push('');
    lines.push('=== PUBLIC BENEFITS ===');
    if (s.benefits.length) {
      lines.push('Flagged: ' + s.benefits.join(', ') + '.');
      lines.push(
        'Many courts treat benefit receipt as one route to a waiver. Bring proof such as a benefit letter. The court still decides.'
      );
    } else {
      lines.push('(none flagged)');
    }
    lines.push('');
    lines.push('=== MONTHLY BASIC-NEEDS EXPENSES ===');
    if (s.expenses.any) {
      s.expenses.items.forEach(function (i) {
        lines.push('- ' + i.name + ': ' + fmtMoney(i.amount) + ' per month');
      });
      lines.push('Total: ' + fmtMoney(s.expenses.total) + ' per month.');
      lines.push(
        'Entered monthly income minus entered basic needs: ' +
          fmtMoney(s.monthlyTotal - s.expenses.total) +
          '.'
      );
    } else {
      lines.push('(no expenses entered yet)');
    }
    lines.push('');
    lines.push('=== DOCUMENT CHECKLIST ===');
    lines.push('Have it: ' + (s.docsHave.length ? s.docsHave.join('; ') : 'none marked yet'));
    lines.push('Still to gather: ' + (s.docsMissing.length ? s.docsMissing.join('; ') : 'none'));
    lines.push('Ask the clerk what your court wants, and bring copies so you keep your originals.');
    lines.push('');
    lines.push('=== PREP CHECKS ===');
    lines.push(checksText(s));
    if (notes) {
      lines.push('');
      lines.push('=== YOUR FACTUAL NOTES ===');
      lines.push(notes);
    }
    if (lastOutputText) {
      lines.push('');
      lines.push('=== GENERATED HARDSHIP WORKSHEET ===');
      lines.push(lastOutputText);
    }
    lines.push('');
    lines.push(
      'Preparation only: not legal advice, no eligibility decision, and no outcome prediction. Fill out the real court form yourself, and verify the form, the fee, and the rules with the court clerk.'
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
    if (window.LifeTool) LifeTool.toast('Packet built on this device');
  }

  function downloadPacketTxt() {
    if (!lastPacket) buildPacket();
    if (!lastPacket) return;
    var blob = new Blob([lastPacket], { type: 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'court-fee-waiver-packet.txt';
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
    var expenses = {};
    document.querySelectorAll('.exp-input').forEach(function (el) {
      expenses[el.id] = el.value;
    });
    return {
      name: name,
      date: new Date().toISOString(),
      mode: $('mode-value') ? $('mode-value').value : '',
      state: $('fee_state') ? $('fee_state').value : '',
      householdSize: $('household_size') ? $('household_size').value : '',
      feeAmount: $('fee_amount') ? $('fee_amount').value : '',
      income: readIncome().map(function (e) {
        return { label: e.label, amount: e.amountRaw, freq: e.freq };
      }),
      benefits: readChecked('.benefit-check'),
      expenses: expenses,
      docs: readChecked('.doc-check'),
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
    setVal('fee_state', session.state);
    setVal('household_size', session.householdSize);
    setVal('fee_amount', session.feeAmount);
    setIncomeRows(session.income || []);
    document.querySelectorAll('.benefit-check').forEach(function (el) {
      el.checked = (session.benefits || []).indexOf(el.value) !== -1;
    });
    document.querySelectorAll('.exp-input').forEach(function (el) {
      el.value = (session.expenses || {})[el.id] || '';
    });
    document.querySelectorAll('.doc-check').forEach(function (el) {
      el.checked = (session.docs || []).indexOf(el.value) !== -1;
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
        'Household of ' +
        (session.householdSize || '?') +
        (session.state ? ' \u00b7 ' + session.state : '');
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

    LifeTool.mount({
      toolId: TOOL_ID,
      emptyMessage:
        'Pick your state, enter your household size, and add your income sources so the totals, comparison, and worksheet can be counted.',
      fieldIds: [
        'fee_state',
        'household_size',
        'fee_amount',
        'income_summary',
        'comparison_summary',
        'benefits_summary',
        'expenses_summary',
        'documents_summary',
        'prep_checks',
      ],
      modeLabels: {
        'hardship-worksheet': 'Hardship statement worksheet',
      },
      modeTips: {
        'hardship-worksheet': {
          title: 'Hardship statement worksheet mode',
          body: 'Organizes your own facts into a hardship statement worksheet: household and income, the preparation-only comparison line, basic-needs expenses, and documents to bring, with placeholders for anything still missing. Numbers are taken as given, never recomputed.',
        },
      },
      criticalFields: ['fee_state', 'household_size', 'income_summary'],
    });

    ['fee_state', 'household_size', 'fee_amount'].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('change', refreshAll);
        el.addEventListener('input', refreshAll);
      }
    });

    var incomeList = $('income-list');
    if (incomeList) {
      incomeList.addEventListener('input', refreshAll);
      incomeList.addEventListener('change', refreshAll);
      incomeList.addEventListener('click', function (e) {
        var t = e.target;
        if (t && t.classList && t.classList.contains('inc-del')) {
          var row = t.closest ? t.closest('.inc-row') : null;
          if (row) {
            row.remove();
            if (!incomeList.children.length) addIncomeRow({});
            renumberIncomeRows();
            refreshAll();
          }
        }
      });
    }
    var addBtn = $('income-add');
    if (addBtn)
      addBtn.addEventListener('click', function () {
        addIncomeRow({});
        refreshAll();
      });
    setIncomeRows([]);

    document.querySelectorAll('.benefit-check').forEach(function (el) {
      el.addEventListener('change', refreshAll);
    });
    document.querySelectorAll('.doc-check').forEach(function (el) {
      el.addEventListener('change', refreshAll);
    });
    document.querySelectorAll('.exp-input').forEach(function (el) {
      el.addEventListener('change', refreshAll);
      el.addEventListener('input', refreshAll);
    });

    refreshAll();

    var clearBtn = $('clear-form-btn');
    if (clearBtn)
      clearBtn.addEventListener('click', function () {
        setTimeout(function () {
          setIncomeRows([]);
          refreshAll();
        }, 50);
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
