// ai-fafsa-prep-assistant: FAFSA preparation tool boot.
// Guided prep workflow: a prep intake that helps the user list
// people who might be contributors so the user can verify them
// against the official FAFSA dependency questions, a contributor
// invite and account checklist, a document checklist for the
// 2025 tax year, a school list builder capped at 20 with
// user-entered deadlines and deterministic days-until-deadline
// math, a printable prep packet with .txt download, named
// drafts in localStorage, and an optional AI summary and
// next-steps checklist that only organize user facts with
// placeholders. Preparation only: no eligibility call, no SAI
// or aid prediction, and no dependency determination. The tool
// never asks for a Social Security number, account numbers, or
// tax figures. Filing routes to StudentAid.gov.
//
// Verified facts used in this tool (2026-12-01 run): the
// 2027-28 FAFSA uses 2025 tax year data; the online form
// allows up to 20 schools; each contributor needs a separate
// StudentAid.gov account; consent for IRS tax data transfer
// is required; the official filing route is StudentAid.gov.
// No other FAFSA specifics are stated; everything else is
// user-entered or labeled verify on StudentAid.gov.
(function () {
  'use strict';

  var TOOL_ID = 'ai-fafsa-prep-assistant';
  var HISTORY_KEY = 'cs_lt_letters_' + TOOL_ID;
  var DRAFTS_KEY = 'cs_drafts_' + TOOL_ID;
  var HISTORY_CAP = 20;
  var MAX_SCHOOLS = 20;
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

  function fmtDate(dt) {
    if (!dt) return '?';
    return MONTH_NAMES[dt.getUTCMonth()] + ' ' + dt.getUTCDate() + ', ' + dt.getUTCFullYear();
  }

  function dayCountWord(n) {
    return n + (n === 1 ? ' day' : ' days');
  }

  function daysUntilText(days) {
    if (days === null || days === undefined) return 'no deadline entered yet';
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

  // Contributor rows (labels only; the user verifies each person
  // against the official dependency questions on StudentAid.gov)
  var RELATIONSHIP_OPTIONS = [
    'Student (me)',
    'Parent or guardian',
    'Spouse',
    'Other family member',
    'Other person',
    'Not sure yet',
  ];
  var VERIFY_OPTIONS = [
    'To verify on StudentAid.gov',
    'I verified: contributor',
    'I verified: not a contributor',
    'Not sure yet',
  ];
  var ACCOUNT_OPTIONS = [
    'Account not started',
    'Account created',
    'Does not apply',
    'Not sure yet',
  ];
  var INVITE_OPTIONS = [
    'Invite not sent yet',
    'Invite sent',
    'Invite received',
    'Does not apply',
    'Not sure yet',
  ];

  function addContributorRow(data) {
    var list = $('contributors-list');
    if (!list) return;
    data = data || {};
    var row = document.createElement('div');
    row.className = 'tl-row';
    row.appendChild(rowHead('Possible contributor', 'Remove this person', row));

    var labelInput = makeInput(
      'text',
      'ct-label-input',
      'Label only, e.g. Me, Parent 1, Spouse',
      'Person label'
    );
    labelInput.value = data.label || '';
    row.appendChild(makeField('Label', labelInput));

    var pair1 = document.createElement('div');
    pair1.className = 'lt-row';
    pair1.appendChild(
      makeField(
        'Relationship',
        makeSelect('ct-rel-input', RELATIONSHIP_OPTIONS, 'Relationship', data.relationship)
      )
    );
    pair1.appendChild(
      makeField(
        'Verify against official questions',
        makeSelect('ct-verify-input', VERIFY_OPTIONS, 'Verification status', data.verify)
      )
    );
    row.appendChild(pair1);

    var pair2 = document.createElement('div');
    pair2.className = 'lt-row';
    pair2.appendChild(
      makeField(
        'StudentAid.gov account',
        makeSelect('ct-account-input', ACCOUNT_OPTIONS, 'Account status', data.account)
      )
    );
    pair2.appendChild(
      makeField(
        'Invite status',
        makeSelect('ct-invite-input', INVITE_OPTIONS, 'Invite status', data.invite)
      )
    );
    row.appendChild(pair2);

    var consentWrap = document.createElement('label');
    consentWrap.className = 'tl-check-line';
    var consent = document.createElement('input');
    consent.type = 'checkbox';
    consent.className = 'ct-consent-input';
    consent.checked = !!data.consentReviewed;
    consentWrap.appendChild(consent);
    consentWrap.appendChild(
      document.createTextNode(
        ' Consent step reviewed (consent for IRS tax data transfer is required)'
      )
    );
    row.appendChild(consentWrap);

    row.querySelectorAll('input, select').forEach(function (el) {
      el.addEventListener('input', refreshAll);
      el.addEventListener('change', refreshAll);
    });
    list.appendChild(row);
  }

  function setContributorRows(items) {
    var list = $('contributors-list');
    if (!list) return;
    list.innerHTML = '';
    (items && items.length ? items : [{}]).forEach(function (item) {
      addContributorRow(item);
    });
  }

  function readContributors() {
    var rows = [];
    document.querySelectorAll('#contributors-list .tl-row').forEach(function (row) {
      function val(cls) {
        var el = row.querySelector('.' + cls);
        return el ? el.value.trim() : '';
      }
      var consentEl = row.querySelector('.ct-consent-input');
      var entry = {
        label: val('ct-label-input'),
        relationship: val('ct-rel-input'),
        verify: val('ct-verify-input'),
        account: val('ct-account-input'),
        invite: val('ct-invite-input'),
        consentReviewed: !!(consentEl && consentEl.checked),
      };
      entry.touched = !!entry.label;
      rows.push(entry);
    });
    return rows;
  }

  function contributorLine(entry) {
    return (
      (entry.label || '(label missing)') +
      ' (' +
      (entry.relationship || 'relationship not picked') +
      '); verify: ' +
      entry.verify +
      '; account: ' +
      entry.account +
      '; invite: ' +
      entry.invite +
      '; consent step reviewed: ' +
      (entry.consentReviewed ? 'yes' : 'no')
    );
  }

  function summarizeContributors() {
    var entries = readContributors().filter(function (e) {
      return e.touched;
    });
    var hidden = $('contributors_summary');
    if (hidden) {
      hidden.value = entries.map(contributorLine).join(' | ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var checklist = $('contributor_checklist_summary');
    if (checklist) {
      var lines = entries.map(function (e) {
        var steps = [];
        if (e.verify === 'To verify on StudentAid.gov' || e.verify === 'Not sure yet')
          steps.push('verify against the official dependency questions');
        if (e.account === 'Account not started' || e.account === 'Not sure yet')
          steps.push('separate StudentAid.gov account still to confirm');
        if (e.invite === 'Invite not sent yet' || e.invite === 'Not sure yet')
          steps.push('invite still to send or confirm');
        if (!e.consentReviewed) steps.push('consent step not reviewed yet');
        return (
          (e.label || '(label missing)') +
          ': ' +
          (steps.length ? steps.join('; ') : 'prep steps marked done')
        );
      });
      checklist.value = lines.join(' | ');
      checklist.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return entries;
  }

  // Topics to verify against the official dependency questions
  function readVerifyTopics() {
    var checked = [];
    document.querySelectorAll('.verify-check').forEach(function (el) {
      if (el.checked) checked.push(el.value);
    });
    return checked;
  }

  function summarizeVerifyTopics() {
    var checked = readVerifyTopics();
    var hidden = $('verify_topics_summary');
    if (hidden) {
      hidden.value = checked.join('; ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return checked;
  }

  // Document checklist for the 2025 tax year (have / get / does
  // not apply). No tax figures are ever requested.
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

  // School list builder, capped at 20, with user-entered
  // deadlines and deterministic days-until math.
  var PRIORITY_OPTIONS = ['Top choice', 'Likely', 'Backup', 'Not sure yet'];

  function addSchoolRow(data) {
    var list = $('schools-list');
    if (!list) return;
    if (list.querySelectorAll('.tl-row').length >= MAX_SCHOOLS) {
      if (window.LifeTool) LifeTool.toast('The online form allows up to 20 schools');
      return;
    }
    data = data || {};
    var row = document.createElement('div');
    row.className = 'tl-row';
    row.appendChild(rowHead('School', 'Remove this school', row));

    var nameInput = makeInput('text', 'sc-name-input', 'School name as you know it', 'School name');
    nameInput.value = data.name || '';
    row.appendChild(makeField('School name', nameInput));

    var pair = document.createElement('div');
    pair.className = 'lt-row';
    var dateInput = makeInput('date', 'sc-deadline-input', '', 'Deadline you entered');
    dateInput.value = data.deadline || '';
    dateInput.style.colorScheme = 'dark';
    pair.appendChild(makeField('Deadline you confirmed', dateInput));
    pair.appendChild(
      makeField(
        'Priority',
        makeSelect('sc-priority-input', PRIORITY_OPTIONS, 'Priority', data.priority)
      )
    );
    row.appendChild(pair);

    row.querySelectorAll('input, select').forEach(function (el) {
      el.addEventListener('input', refreshAll);
      el.addEventListener('change', refreshAll);
    });
    list.appendChild(row);
  }

  function setSchoolRows(items) {
    var list = $('schools-list');
    if (!list) return;
    list.innerHTML = '';
    (items && items.length ? items.slice(0, MAX_SCHOOLS) : [{}]).forEach(function (item) {
      addSchoolRow(item);
    });
  }

  function readSchools() {
    var today = todayUtc();
    var rows = [];
    document.querySelectorAll('#schools-list .tl-row').forEach(function (row) {
      function val(cls) {
        var el = row.querySelector('.' + cls);
        return el ? el.value.trim() : '';
      }
      var deadline = parseDateValue(val('sc-deadline-input'));
      var entry = {
        name: val('sc-name-input'),
        deadline: deadline,
        deadlineRaw: val('sc-deadline-input'),
        priority: val('sc-priority-input'),
        daysUntil: deadline ? diffDays(deadline, today) : null,
      };
      entry.touched = !!(entry.name || entry.deadlineRaw);
      rows.push(entry);
    });
    return rows;
  }

  function schoolLine(entry) {
    return (
      (entry.name || '(school name missing)') +
      ' (' +
      (entry.priority || 'priority not picked') +
      '); deadline entered: ' +
      (entry.deadline ? fmtDate(entry.deadline) : 'none') +
      '; days until deadline: ' +
      daysUntilText(entry.daysUntil)
    );
  }

  function sortedSchools(schools) {
    return schools.slice().sort(function (a, b) {
      if (a.deadline && b.deadline) return a.deadline.getTime() - b.deadline.getTime();
      if (a.deadline) return -1;
      if (b.deadline) return 1;
      return 0;
    });
  }

  function deadlineLines(schools) {
    var lines = [];
    var entered = schools.filter(function (s) {
      return s.touched;
    });
    if (!entered.length) {
      lines.push(
        'Add schools with the deadlines you confirmed and the days-until counts will appear here. The online form allows up to 20 schools.'
      );
      return lines;
    }
    lines.push(
      'Schools entered: ' + entered.length + ' of ' + MAX_SCHOOLS + ' allowed on the online form.'
    );
    var withDates = entered.filter(function (s) {
      return s.deadline;
    });
    var upcoming = withDates
      .filter(function (s) {
        return s.daysUntil >= 0;
      })
      .sort(function (a, b) {
        return a.daysUntil - b.daysUntil;
      });
    var past = withDates.filter(function (s) {
      return s.daysUntil < 0;
    });
    if (upcoming.length) {
      lines.push(
        'Nearest upcoming deadline you entered: ' +
          (upcoming[0].name || '(school name missing)') +
          ', ' +
          fmtDate(upcoming[0].deadline) +
          ' (' +
          daysUntilText(upcoming[0].daysUntil) +
          ').'
      );
    }
    var soon = upcoming.filter(function (s) {
      return s.daysUntil <= 30;
    });
    if (soon.length) {
      lines.push(
        'Due within 30 days (tool flag, counted from your dates): ' +
          soon
            .map(function (s) {
              return (s.name || '(school name missing)') + ' (' + daysUntilText(s.daysUntil) + ')';
            })
            .join('; ') +
          '.'
      );
    }
    if (past.length) {
      lines.push(
        'Entered deadlines already past: ' +
          past
            .map(function (s) {
              return (s.name || '(school name missing)') + ' (' + daysUntilText(s.daysUntil) + ')';
            })
            .join('; ') +
          '. Confirm the current deadline with the school.'
      );
    }
    var noDate = entered.filter(function (s) {
      return !s.deadline;
    });
    if (noDate.length) {
      lines.push(
        'No deadline entered yet for: ' +
          noDate
            .map(function (s) {
              return s.name || '(school name missing)';
            })
            .join('; ') +
          '.'
      );
    }
    lines.push(
      'Deadline math from dates you entered only. Confirm every deadline with the school and file at StudentAid.gov.'
    );
    return lines;
  }

  function summarizeSchools() {
    var schools = readSchools();
    var entered = schools.filter(function (s) {
      return s.touched;
    });
    var hidden = $('schools_summary');
    if (hidden) {
      hidden.value = sortedSchools(entered).map(schoolLine).join(' | ');
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var lines = deadlineLines(schools);
    var mathHidden = $('deadline_math');
    if (mathHidden) {
      mathHidden.value = entered.length ? lines.join('\n') : '';
      mathHidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var box = $('deadline-box');
    if (box) {
      box.innerHTML =
        '<strong>School deadlines:</strong> ' +
        escapeHtml(lines.join('\n')).replace(/\n/g, '<br />');
    }
    var countEl = $('school-count');
    if (countEl) {
      countEl.textContent =
        entered.length + ' of ' + MAX_SCHOOLS + ' schools entered (online form limit)';
    }
    return schools;
  }

  // Prep checks (deterministic, from user entries only)
  function buildChecksText(contributors, topics, docInfo, schools) {
    var lines = [];
    var applicant = $('applicant_label') ? $('applicant_label').value.trim() : '';
    var start = $('target_start') ? $('target_start').value.trim() : '';
    lines.push('Applicant label: ' + (applicant || 'not entered yet (use a label only)'));
    lines.push('Target start you entered: ' + (start || 'not entered yet'));
    lines.push(
      'Possible contributors listed: ' +
        contributors.length +
        '. This tool makes no dependency determination; verify each person against the official dependency questions on StudentAid.gov.'
    );
    contributors.forEach(function (e) {
      if (!e.label) lines.push('Fix: a contributor row has no label yet.');
      if (e.verify === 'To verify on StudentAid.gov' || e.verify === 'Not sure yet')
        lines.push(
          'To verify: ' +
            (e.label || '(label missing)') +
            ' against the official dependency questions.'
        );
      if (e.verify === 'I verified: contributor') {
        if (e.account !== 'Account created')
          lines.push(
            'Still to confirm: separate StudentAid.gov account for ' +
              (e.label || '(label missing)') +
              '.'
          );
        if (e.invite === 'Invite not sent yet')
          lines.push('Still to send: invite for ' + (e.label || '(label missing)') + '.');
        if (!e.consentReviewed)
          lines.push(
            'Still to review: consent step with ' +
              (e.label || '(label missing)') +
              ' (consent for IRS tax data transfer is required).'
          );
      }
    });
    lines.push(
      'Topics flagged to verify on StudentAid.gov: ' +
        (topics.length ? topics.join('; ') : 'none flagged yet') +
        '.'
    );
    lines.push(
      '2025 tax year documents: ' +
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
    var entered = schools.filter(function (s) {
      return s.touched;
    });
    lines.push('Schools entered: ' + entered.length + ' of ' + MAX_SCHOOLS + '.');
    entered.forEach(function (s) {
      if (!s.name) lines.push('Fix: a school row has a deadline but no school name.');
      if (s.name && !s.deadline)
        lines.push('Still to confirm: deadline for ' + s.name + ' with the school.');
      if (s.daysUntil !== null && s.daysUntil < 0)
        lines.push(
          'Check now: entered deadline for ' +
            (s.name || '(school name missing)') +
            ' passed ' +
            dayCountWord(Math.abs(s.daysUntil)) +
            ' ago. Confirm the current deadline with the school.'
        );
    });
    lines.push(
      'Checks counted from your entries only. Preparation only: no eligibility call, no SAI or aid prediction, no dependency determination. File at StudentAid.gov.'
    );
    return lines.join('\n');
  }

  function refreshAll() {
    var contributors = summarizeContributors();
    var topics = summarizeVerifyTopics();
    var docInfo = summarizeDocuments();
    var schools = summarizeSchools();
    var checks = buildChecksText(contributors, topics, docInfo, schools);
    var box = $('checks-box');
    if (box) box.textContent = checks;
    var hidden = $('prep_checks');
    if (hidden) {
      hidden.value = checks;
      hidden.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return {
      contributors: contributors,
      topics: topics,
      docInfo: docInfo,
      schools: schools,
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
    var applicant = $('applicant_label') ? $('applicant_label').value.trim() : '';
    var start = $('target_start') ? $('target_start').value.trim() : '';
    var lines = [];
    lines.push('FAFSA PREP PACKET (2027-28)');
    lines.push('Generated ' + new Date().toLocaleString() + ' with cyberscryb.com');
    lines.push(
      'Preparation only. This packet does not submit a FAFSA, decide eligibility, predict an SAI or aid amount, or determine dependency status. File at StudentAid.gov.'
    );
    lines.push('');
    lines.push('=== PREP INTAKE ===');
    lines.push('Applicant label: ' + (applicant || '(not entered yet)'));
    lines.push('Target start you entered: ' + (start || '(not entered yet)'));
    lines.push('Tax year for the 2027-28 FAFSA: 2025.');
    lines.push('');
    lines.push('=== PEOPLE TO VERIFY AGAINST THE OFFICIAL DEPENDENCY QUESTIONS ===');
    if (state.contributors.length) {
      state.contributors.forEach(function (e) {
        lines.push('- ' + contributorLine(e));
      });
    } else {
      lines.push('(no people listed yet)');
    }
    lines.push(
      'This list makes no dependency determination. Answer the official dependency questions at StudentAid.gov to confirm who counts as a contributor.'
    );
    lines.push('');
    lines.push('=== TOPICS TO VERIFY ON STUDENTAID.GOV ===');
    if (state.topics.length) {
      state.topics.forEach(function (t) {
        lines.push('- ' + t);
      });
    } else {
      lines.push('(none flagged yet)');
    }
    lines.push('');
    lines.push('=== CONTRIBUTOR INVITE AND ACCOUNT CHECKLIST ===');
    lines.push('Each contributor needs a separate StudentAid.gov account.');
    lines.push('Consent for IRS tax data transfer is required.');
    state.contributors.forEach(function (e) {
      lines.push(
        '- ' +
          (e.label || '(label missing)') +
          ': account ' +
          e.account +
          '; invite ' +
          e.invite +
          '; consent step reviewed ' +
          (e.consentReviewed ? 'yes' : 'no') +
          '.'
      );
    });
    lines.push('');
    lines.push('=== 2025 TAX YEAR DOCUMENT CHECKLIST ===');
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
      'Locate records only. Never enter tax figures, account numbers, or Social Security numbers in this tool. Verify the official document list at StudentAid.gov.'
    );
    lines.push('');
    lines.push('=== SCHOOL LIST AND DEADLINES (UP TO 20) ===');
    var entered = state.schools.filter(function (s) {
      return s.touched;
    });
    if (entered.length) {
      sortedSchools(entered).forEach(function (s, i) {
        lines.push(i + 1 + '. ' + schoolLine(s));
      });
    } else {
      lines.push('(no schools entered yet)');
    }
    deadlineLines(state.schools).forEach(function (l) {
      lines.push(l);
    });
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
      'Preparation only: not financial aid advice, no eligibility decision, no SAI or aid prediction, and no dependency determination. File the real FAFSA at StudentAid.gov and confirm deadlines with each school.'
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
    a.download = 'fafsa-prep-packet.txt';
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
      applicantLabel: $('applicant_label') ? $('applicant_label').value : '',
      targetStart: $('target_start') ? $('target_start').value : '',
      contributors: readContributors().map(function (e) {
        return {
          label: e.label,
          relationship: e.relationship,
          verify: e.verify,
          account: e.account,
          invite: e.invite,
          consentReviewed: e.consentReviewed,
        };
      }),
      verifyTopics: readVerifyTopics(),
      docStatuses: docStatuses,
      schools: readSchools().map(function (s) {
        return { name: s.name, deadline: s.deadlineRaw, priority: s.priority };
      }),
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
    setVal('applicant_label', session.applicantLabel);
    setVal('target_start', session.targetStart);
    setContributorRows(session.contributors || []);
    document.querySelectorAll('.verify-check').forEach(function (el) {
      el.checked = (session.verifyTopics || []).indexOf(el.value) !== -1;
    });
    document.querySelectorAll('.doc-status').forEach(function (el) {
      var saved = (session.docStatuses || {})[el.getAttribute('data-doc') || ''];
      if (saved) el.value = saved;
    });
    setSchoolRows(session.schools || []);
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
        (session.schools ? session.schools.length : 0) +
        ' schools, ' +
        (session.contributors ? session.contributors.length : 0) +
        ' people listed';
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
        'Add an applicant label, list the people to verify against the official dependency questions, and add your schools with deadlines so the prep checks can be counted.',
      fieldIds: [
        'applicant_label',
        'target_start',
        'contributors_summary',
        'contributor_checklist_summary',
        'verify_topics_summary',
        'documents_summary',
        'schools_summary',
        'deadline_math',
        'prep_checks',
      ],
      modeLabels: {
        'prep-summary': 'Prep packet summary',
        'next-steps': 'Next-steps checklist',
      },
      modeTips: {
        'prep-summary': {
          title: 'Prep packet summary mode',
          body: 'A short summary of your prep packet: people to verify, contributor account and invite status, 2025 document status, and your school deadlines in order. Days-until counts are taken as given, never recomputed.',
        },
        'next-steps': {
          title: 'Next-steps checklist mode',
          body: 'Turns your prep checks into an ordered next-steps checklist: what to verify on StudentAid.gov, which accounts and invites still need attention, which documents to get, and which school deadlines come first.',
        },
      },
      criticalFields: ['applicant_label', 'contributors_summary', 'schools_summary'],
    });

    ['applicant_label', 'target_start'].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('change', refreshAll);
        el.addEventListener('input', refreshAll);
      }
    });

    var addContributor = $('contributor-add');
    if (addContributor)
      addContributor.addEventListener('click', function () {
        addContributorRow({});
        refreshAll();
      });
    setContributorRows([]);

    var addSchool = $('school-add');
    if (addSchool)
      addSchool.addEventListener('click', function () {
        addSchoolRow({});
        refreshAll();
      });
    setSchoolRows([]);

    document.querySelectorAll('.verify-check').forEach(function (el) {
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
