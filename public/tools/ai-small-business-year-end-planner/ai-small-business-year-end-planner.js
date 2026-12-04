// ai-small-business-year-end-planner: small business year-end close planner boot.
// Guided close workflow: entity branching (sole proprietor or
// single-member LLC, partnership or multi-member LLC, S corp,
// C corp, not sure), employees, contractors, and inventory
// yes/no flags, per-payee contractor payment totals reviewed
// against the $2,000 threshold, a dated Dec to Apr task plan
// generated on this device, progress checkboxes persisted in
// named localStorage plans, a printable packet with .txt and
// .ics exports, and an optional AI narrative that only
// organizes user facts with placeholders. Planning only: this
// tool gives no tax advice and makes no filing determination.
//
// Verified facts used in this tool (2026-12-04 run): IRS
// Instructions for Forms 1099-MISC and 1099-NEC (Rev. December
// 2026) raise the threshold to $2,000 for tax years beginning
// after 2025. Form 1099-NEC is due January 31; January 31, 2027
// is a Sunday, so the 2026-payment deadline is Monday,
// February 1, 2027 for IRS filing and recipient copies. Form
// 1099-MISC recipient copies are due February 1, 2027; IRS
// paper filing March 1, 2027 (February 28 is a Sunday); e-file
// March 31, 2027. Entity return due dates, payroll form dates,
// and state dates are NOT stated here; those stay generic
// verify-with-the-IRS, your state, or a tax professional tasks.
// The threshold panel says review for possible 1099-NEC and
// never decides that a filing is or is not required. The tool
// never asks for an EIN, SSN, or bank details; payee labels and
// totals are enough.
(function () {
  'use strict';

  var TOOL_ID = 'ai-small-business-year-end-planner';
  var HISTORY_KEY = 'cs_lt_letters_' + TOOL_ID;
  var PLANS_KEY = 'cs_plans_' + TOOL_ID;
  var CURRENT_KEY = 'cs_current_' + TOOL_ID;
  var HISTORY_CAP = 20;
  var MAX_PAYEE_ROWS = 20;
  var THRESHOLD = 2000;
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

  function fmtDate(iso) {
    var parts = String(iso).split('-');
    if (parts.length !== 3) return iso;
    var m = parseInt(parts[1], 10);
    var d = parseInt(parts[2], 10);
    return MONTH_NAMES[m - 1] + ' ' + d + ', ' + parts[0];
  }

  function fmtMoney(n) {
    var v = Number(n);
    if (isNaN(v)) return '$0';
    return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 2 });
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

  // Intake readers
  function entityNow() {
    var el = $('entity_type');
    return el ? el.value : '';
  }

  function flagNow(id) {
    var el = $(id);
    return el ? el.value : '';
  }

  // Per-payee contractor rows (labels and totals only)
  var PAYMENT_TYPES = ['Services', 'Rent', 'Other', 'Not sure'];
  var PAYEE_TYPES = ['Individual or sole proprietor', 'Corporation', 'Not sure'];
  var PAYMENT_METHODS = [
    'Cash, check, or bank transfer',
    'Card or payment app',
    'Mixed',
    'Not sure',
  ];

  function addPayeeRow(data) {
    var list = $('payee-list');
    if (!list) return;
    if (list.querySelectorAll('.tl-row').length >= MAX_PAYEE_ROWS) {
      if (window.LifeTool) LifeTool.toast('Payee row limit reached');
      return;
    }
    data = data || {};
    var row = document.createElement('div');
    row.className = 'tl-row';
    row.appendChild(rowHead('Payee', 'Remove this payee', row));

    var pair = document.createElement('div');
    pair.className = 'lt-row';
    var labelInput = makeInput(
      'text',
      'payee-label-input',
      'Initials only, e.g. J.D.',
      'Payee label, initials only'
    );
    labelInput.value = data.label || '';
    pair.appendChild(makeField('Payee label (initials only)', labelInput));
    var totalInput = makeInput(
      'number',
      'payee-total-input',
      'e.g. 2400',
      'Total paid to this payee in 2026'
    );
    totalInput.setAttribute('min', '0');
    totalInput.setAttribute('step', '0.01');
    totalInput.setAttribute('inputmode', 'decimal');
    totalInput.value = data.total === undefined || data.total === null ? '' : data.total;
    pair.appendChild(makeField('Total paid in 2026 ($)', totalInput));
    row.appendChild(pair);

    var pair2 = document.createElement('div');
    pair2.className = 'lt-row';
    pair2.appendChild(
      makeField(
        'What the payment was for',
        makeSelect('payee-type-input', PAYMENT_TYPES, 'What the payment was for', data.paymentType)
      )
    );
    pair2.appendChild(
      makeField(
        'Payee type, if known',
        makeSelect('payee-kind-input', PAYEE_TYPES, 'Payee type, if known', data.payeeType)
      )
    );
    row.appendChild(pair2);

    row.appendChild(
      makeField(
        'How you paid',
        makeSelect('payee-method-input', PAYMENT_METHODS, 'How you paid', data.method)
      )
    );

    row.querySelectorAll('input, select').forEach(function (el) {
      el.addEventListener('input', refreshAll);
      el.addEventListener('change', refreshAll);
    });
    list.appendChild(row);
  }

  function setPayeeRows(items) {
    var list = $('payee-list');
    if (!list) return;
    list.innerHTML = '';
    (items && items.length ? items.slice(0, MAX_PAYEE_ROWS) : [{}]).forEach(function (item) {
      addPayeeRow(item);
    });
  }

  function readPayees() {
    var rows = [];
    document.querySelectorAll('#payee-list .tl-row').forEach(function (row) {
      function val(cls) {
        var el = row.querySelector('.' + cls);
        return el ? el.value.trim() : '';
      }
      var entry = {
        label: val('payee-label-input'),
        total: val('payee-total-input'),
        paymentType: val('payee-type-input'),
        payeeType: val('payee-kind-input'),
        method: val('payee-method-input'),
      };
      entry.touched = !!(entry.label || entry.total);
      rows.push(entry);
    });
    return rows;
  }

  // Threshold review. This panel flags rows for review only.
  // It never decides that a form is or is not required.
  function payeeReview(entry) {
    var total = Number(entry.total);
    var notes = [];
    var status;
    if (entry.total === '' || isNaN(total)) {
      status = 'Total not entered yet: add the 2026 total so this row can be reviewed.';
    } else if (total >= THRESHOLD) {
      status =
        'At or above $2,000: review for possible 1099-NEC. The payment type and the exceptions below decide what, if anything, applies; verify in the IRS instructions.';
    } else {
      status =
        'Below $2,000: no threshold flag in this panel. That is not a filing decision; exceptions and other forms can still apply, so verify in the IRS instructions.';
    }
    if (entry.method === 'Card or payment app' || entry.method === 'Mixed') {
      notes.push(
        'Payment method flagged: card and payment-app payments are generally reported by the processor on Form 1099-K, so review this row against that exception in the IRS instructions before treating it as a 1099-NEC item.'
      );
    }
    if (entry.payeeType === 'Corporation') {
      notes.push(
        'Payee type flagged: payments to corporations are generally excepted from many information returns, with exceptions of their own. Review this row against the corporation rules in the IRS instructions.'
      );
    }
    if (entry.paymentType === 'Rent' || entry.paymentType === 'Other') {
      notes.push(
        'Payment type flagged: rent and other non-service payments can fall under different information-return rules than services. Review this row in the IRS instructions for Forms 1099-MISC and 1099-NEC.'
      );
    }
    if (entry.paymentType === 'Not sure' || entry.payeeType === 'Not sure') {
      notes.push(
        'Still to confirm: the payment type or payee type for this row. Both change which rules you review against.'
      );
    }
    return { status: status, notes: notes, total: isNaN(total) ? null : total };
  }

  function payeeLine(entry) {
    var review = payeeReview(entry);
    var line =
      (entry.label || '(label missing)') +
      '; total paid in 2026: ' +
      (review.total === null ? 'not entered yet' : fmtMoney(review.total)) +
      '; payment for: ' +
      entry.paymentType +
      '; payee type: ' +
      entry.payeeType +
      '; paid by: ' +
      entry.method +
      '; review: ' +
      review.status;
    if (review.notes.length) line += ' Notes: ' + review.notes.join(' ');
    return line;
  }

  function summarizePayees() {
    var entries = readPayees().filter(function (e) {
      return e.touched;
    });
    var box = $('threshold-box');
    if (box) {
      if (!entries.length) {
        box.innerHTML =
          '<strong>Threshold review:</strong> add a payee row with initials and a 2026 total, and each row will be reviewed against the $2,000 threshold here. Review for possible 1099-NEC only; this panel never decides that a filing is or is not required.';
      } else {
        var html = '<strong>Threshold review (review for possible 1099-NEC):</strong>';
        entries.forEach(function (e) {
          html += '<br />' + escapeHtml(payeeLine(e));
        });
        html +=
          '<br />Threshold source: IRS Instructions for Forms 1099-MISC and 1099-NEC (Rev. December 2026) raise the threshold to $2,000 for tax years beginning after 2025. Exceptions, including corporations, card or payment-app payments reported on Form 1099-K by the processor, and attorney rules, are covered in those instructions. Verify every row there or with a tax professional.';
        box.innerHTML = html;
      }
    }
    var hidden = $('payees_summary');
    if (hidden) {
      hidden.value = entries.map(payeeLine).join(' | ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return entries;
  }

  // Dated task plan, Dec 2026 to Apr 2027. Dates marked as
  // planning targets are work targets set by this tool, not
  // legal deadlines. The only legal dates stated are the
  // verified 1099 dates in the task details.
  function buildTasks() {
    var entity = entityNow();
    var employees = flagNow('employees_flag');
    var contractors = flagNow('contractors_flag');
    var inventory = flagNow('inventory_flag');
    var tasks = [];

    function add(id, date, title, detail) {
      tasks.push({ id: id, date: date, title: title, detail: detail });
    }

    add(
      'reconcile-through-nov',
      '2026-12-08',
      'Reconcile accounts through November',
      'Planning target, not a legal deadline. Match bank and card accounts through November, list open invoices and unpaid bills, and note anything that does not match.'
    );
    add(
      'categorize-and-receipts',
      '2026-12-15',
      'Categorize transactions and gather receipts',
      'Planning target, not a legal deadline. Clear uncategorized transactions, attach or file receipts, and separate personal items from business items in your records.'
    );
    if (entity === 'Sole proprietor or single-member LLC') {
      add(
        'entity-sole-records',
        '2026-12-18',
        'Separate owner and business records',
        'Planning target, not a legal deadline. List owner contributions and draws separately from business income and expenses, and verify how your entity is treated for federal tax purposes in the IRS instructions or with a tax professional.'
      );
    } else if (entity === 'Partnership or multi-member LLC') {
      add(
        'entity-partnership-records',
        '2026-12-18',
        'Gather partner records',
        'Planning target, not a legal deadline. Gather partner contribution and distribution records and the partnership agreement, and verify partnership return and schedule timing in the IRS instructions or with a tax professional. No return date is stated here.'
      );
    } else if (entity === 'S corp') {
      add(
        'entity-scorp-records',
        '2026-12-18',
        'Gather shareholder and corporate records',
        'Planning target, not a legal deadline. Gather shareholder records and corporate documents, and verify S corp return and owner-payroll requirements in the IRS instructions or with a tax professional. No return date is stated here.'
      );
    } else if (entity === 'C corp') {
      add(
        'entity-ccorp-records',
        '2026-12-18',
        'Gather corporate records',
        'Planning target, not a legal deadline. Gather corporate records and shareholder information, and verify corporate return requirements in the IRS instructions or with a tax professional. No return date is stated here.'
      );
    } else if (entity === 'Not sure') {
      add(
        'entity-confirm',
        '2026-12-18',
        'Confirm your entity classification',
        'Planning target, not a legal deadline. Confirm how the business is classified for federal tax purposes from your IRS and state records or with a tax professional before you rely on any entity-specific step.'
      );
    } else {
      add(
        'entity-pick',
        '2026-12-18',
        'Pick your entity type above',
        'Planning target, not a legal deadline. Entity-specific tasks appear here once you pick an entity type. Verify classification in the IRS instructions or with a tax professional if you are not sure.'
      );
    }
    if (inventory === 'Yes') {
      add(
        'inventory-count-plan',
        '2026-12-22',
        'Plan the year-end inventory count',
        'Planning target, not a legal deadline. Schedule the physical count, print count sheets or prepare your count method, and note damaged or unsellable stock separately.'
      );
    }
    add(
      'year-end-snapshot',
      '2026-12-31',
      'Save the year-end snapshot',
      'Planning target, not a legal deadline. Save year-end bank and card statements and account balances as of December 31 so January reconciliation starts from a fixed point.'
    );
    if (inventory === 'Yes') {
      add(
        'inventory-count',
        '2027-01-04',
        'Count inventory and reconcile it to the books',
        'Planning target, not a legal deadline. Complete the physical count, compare it with your records, and write down every difference you cannot explain.'
      );
    }
    add(
      'reconcile-dec',
      '2027-01-06',
      'Reconcile December and close the month',
      'Planning target, not a legal deadline. Reconcile December accounts, record year-end adjustments your records support, and lock the closed period in your bookkeeping system if it allows that.'
    );
    if (contractors === 'Yes') {
      add(
        'contractor-totals',
        '2027-01-12',
        'Total contractor payments by payee',
        'Planning target, not a legal deadline. Total what you paid each contractor in 2026 and enter the totals in the threshold review above. Use initials only here; taxpayer identification details belong in your official records, not in this tool.'
      );
      add(
        'contractor-review',
        '2027-01-20',
        'Review each payee against the IRS instructions',
        'Planning target, not a legal deadline. For every payee flagged review for possible 1099-NEC, check the payment type, payee type, and payment method against the exceptions in the IRS Instructions for Forms 1099-MISC and 1099-NEC (Rev. December 2026), or ask a tax professional. This tool makes no filing determination.'
      );
    } else if (contractors === 'No') {
      add(
        'contractor-confirm-none',
        '2027-01-12',
        'Confirm no contractor payments',
        'Planning target, not a legal deadline. Confirm from your records that no contractors or other payees were paid in 2026. If that is wrong, change the contractors answer above and use the threshold review.'
      );
    }
    if (employees === 'Yes') {
      add(
        'payroll-records',
        '2027-01-15',
        'Gather payroll records and verify payroll filings',
        'Planning target, not a legal deadline. Gather payroll registers and wage records for 2026, and verify every payroll form, wage statement, and deadline with the IRS, your state, or your payroll provider. No payroll dates are stated here.'
      );
    } else if (employees === 'No') {
      add(
        'payroll-confirm-none',
        '2027-01-15',
        'Confirm no employees were paid',
        'Planning target, not a legal deadline. Confirm from your records that nobody was paid as an employee in 2026. If anyone was, change the employees answer above and verify payroll requirements with the IRS or a tax professional.'
      );
    }
    if (contractors === 'Yes') {
      add(
        '1099-nec-deadline',
        '2027-02-01',
        'Form 1099-NEC deadline for 2026 payments',
        'Verified date: Form 1099-NEC is due January 31; January 31, 2027 is a Sunday, so the 2026-payment deadline is Monday, February 1, 2027 for IRS filing and recipient copies. Verify your rows in the IRS instructions before filing anything.'
      );
      add(
        '1099-misc-recipient',
        '2027-02-01',
        'Form 1099-MISC recipient copies',
        'Verified date: Form 1099-MISC recipient copies for 2026 payments are due February 1, 2027. Verify whether any row belongs on this form in the IRS instructions or with a tax professional.'
      );
    }
    add(
      'entity-return-verify',
      '2027-02-09',
      'Verify your entity return requirements',
      'Planning target, not a legal deadline. Verify your entity return, its due date, and any extension process in the IRS instructions for your entity type or with a tax professional. No entity return date is stated here.'
    );
    add(
      'state-verify',
      '2027-02-16',
      'Verify state filing requirements',
      'Planning target, not a legal deadline. Verify state return, license, and information-return requirements with your state. No state dates are stated here.'
    );
    if (contractors === 'Yes') {
      add(
        '1099-misc-paper',
        '2027-03-01',
        'Form 1099-MISC IRS paper filing date',
        'Verified date: Form 1099-MISC IRS paper filing for 2026 payments is March 1, 2027, because February 28 is a Sunday. Verify your rows in the IRS instructions before filing anything.'
      );
    }
    add(
      'handoff-packet',
      '2027-03-10',
      'Build the tax-prep handoff packet',
      'Planning target, not a legal deadline. Assemble reconciled statements, the threshold review, payroll and inventory records that apply, and a missing-documents list for your tax professional or your own filing work.'
    );
    if (contractors === 'Yes') {
      add(
        '1099-misc-efile',
        '2027-03-31',
        'Form 1099-MISC e-file date',
        'Verified date: Form 1099-MISC e-file for 2026 payments is March 31, 2027. Verify your rows in the IRS instructions before filing anything.'
      );
    }
    add(
      'confirm-filing-status',
      '2027-04-08',
      'Confirm filing status and remaining deadlines',
      'Planning target, not a legal deadline. Confirm with your tax professional or the IRS instructions what has been filed, what remains, and which verified deadlines still apply to your entity and state.'
    );
    add(
      'archive-and-routine',
      '2027-04-20',
      'Archive the close and set a monthly routine',
      'Planning target, not a legal deadline. Archive the packet and records, write down what slowed the close, and set a monthly reconciliation routine so next year-end starts clean.'
    );

    tasks.sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    });
    return tasks;
  }

  // Progress checkboxes, persisted in named plans and in the
  // current on-device state.
  var checkedTasks = {};

  function taskLine(task) {
    return (
      fmtDate(task.date) +
      ' - ' +
      task.title +
      ': ' +
      task.detail +
      ' [' +
      (checkedTasks[task.id] ? 'done' : 'open') +
      ']'
    );
  }

  function renderTasks() {
    var tasks = buildTasks();
    var wrap = $('task-list');
    if (!wrap) return tasks;
    wrap.innerHTML = '';
    var currentMonth = '';
    tasks.forEach(function (task) {
      var monthKey = task.date.slice(0, 7);
      if (monthKey !== currentMonth) {
        currentMonth = monthKey;
        var h = document.createElement('div');
        h.className = 'task-month';
        var m = parseInt(task.date.slice(5, 7), 10);
        h.textContent = MONTH_NAMES[m - 1] + ' ' + task.date.slice(0, 4);
        wrap.appendChild(h);
      }
      var row = document.createElement('label');
      row.className = 'task-row';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'task-check';
      cb.setAttribute('data-task-id', task.id);
      cb.checked = !!checkedTasks[task.id];
      cb.addEventListener('change', function () {
        checkedTasks[task.id] = cb.checked;
        refreshAll();
      });
      var body = document.createElement('span');
      var head = document.createElement('strong');
      head.textContent = fmtDate(task.date) + ' - ' + task.title;
      var detail = document.createElement('span');
      detail.className = 'task-detail';
      detail.textContent = task.detail;
      body.appendChild(head);
      body.appendChild(detail);
      row.appendChild(cb);
      row.appendChild(body);
      wrap.appendChild(row);
    });
    return tasks;
  }

  function summarizeTasks(tasks) {
    var done = tasks.filter(function (t) {
      return checkedTasks[t.id];
    }).length;
    var progress = done + ' of ' + tasks.length + ' tasks checked';
    var box = $('progress-box');
    if (box) {
      box.innerHTML =
        '<strong>Progress:</strong> ' +
        escapeHtml(progress) +
        '. Check tasks off as you finish them. Progress is saved in your named plans on this device.';
    }
    var planHidden = $('task_plan_summary');
    if (planHidden) {
      planHidden.value = tasks.map(taskLine).join(' | ');
      planHidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var progHidden = $('progress_summary');
    if (progHidden) {
      progHidden.value = progress;
      progHidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return progress;
  }

  // Close checks (deterministic, from user entries only)
  function buildChecksText(payees, tasks) {
    var lines = [];
    var entity = entityNow();
    var employees = flagNow('employees_flag');
    var contractors = flagNow('contractors_flag');
    var inventory = flagNow('inventory_flag');
    lines.push('Entity type: ' + (entity || 'not picked yet') + '.');
    lines.push('Employees: ' + (employees || 'not answered yet') + '.');
    lines.push('Contractors: ' + (contractors || 'not answered yet') + '.');
    lines.push('Inventory: ' + (inventory || 'not answered yet') + '.');
    if (!entity)
      lines.push('Still to pick: your entity type. Entity tasks stay generic until you do.');
    if (entity === 'Not sure')
      lines.push(
        'Still to confirm: your entity classification, from your IRS and state records or a tax professional.'
      );
    if (!employees || !contractors || !inventory)
      lines.push(
        'Still to answer: employees, contractors, and inventory. Each answer changes the task plan.'
      );
    if (contractors === 'Yes') {
      lines.push('Payee rows entered: ' + payees.length + '.');
      if (!payees.length)
        lines.push(
          'Still to do: add a payee row for each contractor paid in 2026, initials and totals only.'
        );
      var flagged = 0;
      payees.forEach(function (e) {
        var review = payeeReview(e);
        if (!e.label) lines.push('Fix: a payee row has no label yet. Use initials only.');
        if (review.total === null)
          lines.push('Still to add: the 2026 total for ' + (e.label || '(label missing)') + '.');
        else if (review.total >= THRESHOLD) flagged += 1;
      });
      lines.push(
        'Rows at or above $2,000: ' +
          flagged +
          '. Each one is review for possible 1099-NEC, never a filing determination.'
      );
      lines.push(
        'Verified dates in this plan: Form 1099-NEC for 2026 payments, February 1, 2027 for IRS filing and recipient copies; Form 1099-MISC recipient copies February 1, 2027, IRS paper March 1, 2027, e-file March 31, 2027.'
      );
    }
    if (contractors === 'No' && payees.length)
      lines.push(
        'Resolve truthfully: contractors is set to No but payee rows are entered. Pick the version that matches your records.'
      );
    if (employees === 'Yes')
      lines.push(
        'Payroll: verify every payroll form and deadline with the IRS, your state, or your payroll provider. No payroll dates are stated here.'
      );
    if (inventory === 'Yes')
      lines.push(
        'Inventory: the count and reconciliation tasks are in the plan for late December and early January.'
      );
    var done = tasks.filter(function (t) {
      return checkedTasks[t.id];
    }).length;
    lines.push('Task progress: ' + done + ' of ' + tasks.length + ' tasks checked.');
    lines.push(
      'Not tax advice. This planner organizes the close and flags rows for review. Filing determinations belong to the IRS instructions and your tax professional.'
    );
    return lines.join('\n');
  }

  function refreshAll() {
    var payees = summarizePayees();
    var tasks = renderTasks();
    summarizeTasks(tasks);
    var checks = buildChecksText(payees, tasks);
    var box = $('checks-box');
    if (box) box.textContent = checks;
    var hidden = $('close_checks');
    if (hidden) {
      hidden.value = checks;
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    saveCurrent();
    return { payees: payees, tasks: tasks, checks: checks };
  }

  // Packet, .txt, and .ics exports (built on this device)
  var lastPacket = '';
  var lastOutputText = '';

  function buildPacketText() {
    var state = refreshAll();
    var notesEl = $('tool-input');
    var notes = notesEl ? notesEl.value.trim() : '';
    var labelEl = $('business_label');
    var lines = [];
    lines.push('SMALL BUSINESS YEAR-END CLOSE PACKET');
    lines.push('Generated ' + new Date().toLocaleString() + ' with cyberscryb.com');
    lines.push(
      'Not tax advice. This packet organizes your year-end close and flags contractor rows for review. It makes no filing determination. Verify every requirement in the IRS instructions, with your state, or with a tax professional.'
    );
    lines.push('');
    lines.push('=== CLOSE INTAKE ===');
    lines.push(
      'Business label: ' +
        (labelEl && labelEl.value.trim() ? labelEl.value.trim() : '(not entered)')
    );
    lines.push('Entity type: ' + (entityNow() || '(not picked yet)'));
    lines.push('Employees: ' + (flagNow('employees_flag') || '(not answered yet)'));
    lines.push('Contractors: ' + (flagNow('contractors_flag') || '(not answered yet)'));
    lines.push('Inventory: ' + (flagNow('inventory_flag') || '(not answered yet)'));
    lines.push('');
    lines.push('=== CONTRACTOR THRESHOLD REVIEW ===');
    lines.push(
      'Review for possible 1099-NEC only. IRS Instructions for Forms 1099-MISC and 1099-NEC (Rev. December 2026) raise the threshold to $2,000 for tax years beginning after 2025. Exceptions, including corporations, card or payment-app payments reported on Form 1099-K by the processor, and attorney rules, are covered in those instructions.'
    );
    if (state.payees.length) {
      state.payees.forEach(function (e) {
        lines.push('- ' + payeeLine(e));
      });
    } else {
      lines.push('(no payee rows entered yet)');
    }
    lines.push(
      'Verified dates: Form 1099-NEC for 2026 payments is due Monday, February 1, 2027 for IRS filing and recipient copies, because January 31, 2027 is a Sunday. Form 1099-MISC recipient copies February 1, 2027; IRS paper March 1, 2027, because February 28 is a Sunday; e-file March 31, 2027.'
    );
    lines.push('');
    lines.push('=== DATED TASK PLAN, DEC TO APR ===');
    lines.push(
      'Dates marked planning target are work targets set by this tool, not legal deadlines. Entity return dates, payroll dates, and state dates are not stated; verify them with the IRS, your state, or a tax professional.'
    );
    state.tasks.forEach(function (t) {
      lines.push('- ' + taskLine(t));
    });
    lines.push('');
    lines.push('=== CLOSE CHECKS ===');
    lines.push(state.checks);
    if (notes) {
      lines.push('');
      lines.push('=== YOUR FACTUAL NOTES ===');
      lines.push(notes);
    }
    if (lastOutputText) {
      lines.push('');
      lines.push('=== GENERATED NARRATIVE ===');
      lines.push(lastOutputText);
    }
    lines.push('');
    lines.push(
      'Not tax advice: no filing determination, no entity return date, no payroll date, and no state date is stated in this packet. Verify each requirement in the IRS instructions, with your state, or with a tax professional.'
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
    if (window.LifeTool) LifeTool.toast('Close packet built on this device');
  }

  function downloadBlob(content, type, filename, toastText) {
    var blob = new Blob([content], { type: type });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    if (window.LifeTool) LifeTool.toast(toastText);
  }

  function downloadPacketTxt() {
    if (!lastPacket) buildPacket();
    if (!lastPacket) return;
    downloadBlob(
      lastPacket,
      'text/plain;charset=utf-8',
      'year-end-close-packet.txt',
      'Packet downloaded'
    );
  }

  function icsEscape(s) {
    return String(s)
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  function icsDate(iso) {
    return iso.replace(/-/g, '');
  }

  function icsNextDay(iso) {
    var parts = iso.split('-');
    var dt = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2] + 1));
    var m = String(dt.getUTCMonth() + 1);
    var d = String(dt.getUTCDate());
    if (m.length < 2) m = '0' + m;
    if (d.length < 2) d = '0' + d;
    return dt.getUTCFullYear() + m + d;
  }

  function buildIcsText() {
    var tasks = buildTasks();
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, 'Z');
    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//CyberScryb//Year-End Close Planner//EN',
      'CALSCALE:GREGORIAN',
    ];
    tasks.forEach(function (task) {
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + task.id + '@cyberscryb.com');
      lines.push('DTSTAMP:' + stamp);
      lines.push('DTSTART;VALUE=DATE:' + icsDate(task.date));
      lines.push('DTEND;VALUE=DATE:' + icsNextDay(task.date));
      lines.push('SUMMARY:' + icsEscape('Year-end close: ' + task.title));
      lines.push(
        'DESCRIPTION:' +
          icsEscape(
            task.detail +
              ' Status in planner: ' +
              (checkedTasks[task.id] ? 'done' : 'open') +
              '. Not tax advice; verify requirements in the IRS instructions, with your state, or with a tax professional.'
          )
      );
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  function downloadIcs() {
    downloadBlob(
      buildIcsText(),
      'text/calendar;charset=utf-8',
      'year-end-close-plan.ics',
      'Calendar file downloaded'
    );
  }

  // Named plans (this device)
  function readPlans() {
    try {
      var raw = localStorage.getItem(PLANS_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function writePlans(arr) {
    try {
      localStorage.setItem(PLANS_KEY, JSON.stringify(arr.slice(0, HISTORY_CAP)));
    } catch (e) {
      /* private mode */
    }
  }

  function collectSession(name) {
    return {
      name: name,
      date: new Date().toISOString(),
      mode: $('mode-value') ? $('mode-value').value : '',
      businessLabel: $('business_label') ? $('business_label').value : '',
      entity: entityNow(),
      employees: flagNow('employees_flag'),
      contractors: flagNow('contractors_flag'),
      inventory: flagNow('inventory_flag'),
      payees: readPayees().map(function (e) {
        return {
          label: e.label,
          total: e.total,
          paymentType: e.paymentType,
          payeeType: e.payeeType,
          method: e.method,
        };
      }),
      checkedTasks: checkedTasks,
      notes: $('tool-input') ? $('tool-input').value : '',
      packet: lastPacket,
      output: lastOutputText,
    };
  }

  function applySession(session, silent) {
    if (!session) return;
    function setVal(id, v) {
      var el = $(id);
      if (el) el.value = v || '';
    }
    setVal('business_label', session.businessLabel);
    setVal('entity_type', session.entity);
    setVal('employees_flag', session.employees);
    setVal('contractors_flag', session.contractors);
    setVal('inventory_flag', session.inventory);
    setPayeeRows(session.payees || []);
    checkedTasks = session.checkedTasks || {};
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
    if (!silent && window.LifeTool) LifeTool.toast('Plan loaded: ' + session.name);
  }

  function saveCurrent() {
    try {
      localStorage.setItem(CURRENT_KEY, JSON.stringify(collectSession('current')));
    } catch (e) {
      /* private mode */
    }
  }

  function restoreCurrent() {
    try {
      var raw = localStorage.getItem(CURRENT_KEY);
      if (!raw) return false;
      var session = JSON.parse(raw);
      if (!session) return false;
      applySession(session, true);
      return true;
    } catch (e) {
      return false;
    }
  }

  function renderPlans() {
    var list = $('plans-list');
    if (!list) return;
    var arr = readPlans();
    list.innerHTML = '';
    if (!arr.length) {
      var li = document.createElement('li');
      li.style.cssText = 'font-size:0.8rem;color:var(--text-faint);';
      li.textContent = 'No saved plans yet.';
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
      var doneCount = Object.keys(session.checkedTasks || {}).filter(function (k) {
        return session.checkedTasks[k];
      }).length;
      ex.textContent =
        (session.entity || 'Entity not picked') + ', ' + doneCount + ' tasks checked';
      btn.appendChild(title);
      btn.appendChild(ex);
      btn.addEventListener('click', function () {
        applySession(session);
      });
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'hist-del';
      del.textContent = 'Delete this plan';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        var cur = readPlans();
        cur.splice(idx, 1);
        writePlans(cur);
        renderPlans();
        if (window.LifeTool) LifeTool.toast('Plan deleted');
      });
      li.appendChild(btn);
      li.appendChild(del);
      list.appendChild(li);
    });
  }

  function savePlan() {
    var nameEl = $('plan-name');
    var name = nameEl ? nameEl.value.trim() : '';
    if (!name) {
      if (window.LifeTool) LifeTool.toast('Name the plan first');
      else alert('Name the plan first.');
      if (nameEl) nameEl.focus();
      return;
    }
    var arr = readPlans();
    var existing = -1;
    arr.forEach(function (s, i) {
      if (s.name === name) existing = i;
    });
    var session = collectSession(name);
    if (existing >= 0) arr[existing] = session;
    else arr.unshift(session);
    writePlans(arr);
    renderPlans();
    if (nameEl) nameEl.value = '';
    if (window.LifeTool) LifeTool.toast('Plan saved on this device');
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
        'Pick your entity type, answer employees, contractors, and inventory, and enter contractor totals with initials so the dated plan and threshold review can be built.',
      fieldIds: [
        'business_label',
        'entity_type',
        'employees_flag',
        'contractors_flag',
        'inventory_flag',
        'payees_summary',
        'task_plan_summary',
        'progress_summary',
        'close_checks',
      ],
      modeLabels: {
        'plan-summary': 'Close plan summary',
        'handoff-checklist': 'Tax-prep handoff checklist',
      },
      modeTips: {
        'plan-summary': {
          title: 'Close plan summary mode',
          body: 'A short summary of your close plan: entity branch, contractor threshold review, dated tasks with progress, and open checks. Dates and totals are taken as given, never recomputed.',
        },
        'handoff-checklist': {
          title: 'Tax-prep handoff checklist mode',
          body: 'Turns your plan into a handoff checklist for a tax professional: records gathered, payee rows flagged for review, tasks still open, and placeholders for anything missing.',
        },
      },
      criticalFields: ['entity_type'],
    });

    [
      'entity_type',
      'employees_flag',
      'contractors_flag',
      'inventory_flag',
      'business_label',
    ].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('change', refreshAll);
        el.addEventListener('input', refreshAll);
      }
    });

    var addRow = $('payee-add');
    if (addRow)
      addRow.addEventListener('click', function () {
        addPayeeRow({});
        refreshAll();
      });

    if (!restoreCurrent()) {
      setPayeeRows([]);
      refreshAll();
    }

    var clearBtn = $('clear-form-btn');
    if (clearBtn)
      clearBtn.addEventListener('click', function () {
        checkedTasks = {};
        setPayeeRows([]);
        setTimeout(refreshAll, 50);
      });

    var saveBtn = $('save-plan-btn');
    if (saveBtn) saveBtn.addEventListener('click', savePlan);
    var nameEl = $('plan-name');
    if (nameEl)
      nameEl.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          savePlan();
        }
      });
    var clearPlans = $('clear-plans-btn');
    if (clearPlans)
      clearPlans.addEventListener('click', function () {
        if (!confirm('Delete all saved plans on this device?')) return;
        try {
          localStorage.removeItem(PLANS_KEY);
        } catch (e) {}
        renderPlans();
        if (window.LifeTool) LifeTool.toast('Plans cleared');
      });
    renderPlans();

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
    var icsBtn = $('ics-download-btn');
    if (icsBtn) icsBtn.addEventListener('click', downloadIcs);
  });
})();
