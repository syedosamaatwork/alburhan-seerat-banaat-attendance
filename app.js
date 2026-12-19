'use strict';

const KEY = 'friday-attendance-v1';
const $ = (id) => document.getElementById(id);
const STATUS = { P: 'Present', A: 'Absent', L: 'Leave' };

// ---------- data ----------
const FIRST_SABAQ_COUNT = 8;

// { info: {teacher, area, city, province, code}, students: [{id, name, phone, area}], sabaqs: [{number, date}], attendance: { sabaqNumber: { studentId: 'P'|'A'|'L' } } }
const INFO_FIELDS = ['teacher', 'area', 'city', 'province', 'code'];
// prefilled heading of the printed sheet, used until any of these fields has been filled in
const DEFAULT_INFO = { teacher: '', area: '', city: 'کراچی', province: 'سندھ', code: '' };
const cleanInfo = (info) => {
  const source = INFO_FIELDS.some((f) => info?.[f]) ? info : DEFAULT_INFO;
  return Object.fromEntries(INFO_FIELDS.map((f) => [f, String(source[f] || '')]));
};
const defaultSabaqs = (n = FIRST_SABAQ_COUNT) => Array.from({ length: n }, (_, i) => ({ number: i + 1, date: '' }));
let db = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return clean(JSON.parse(raw));
  } catch (e) {
    console.error('Could not read saved data', e);
    // keep the unreadable copy so a later save does not destroy it
    try { localStorage.setItem(KEY + '-damaged', localStorage.getItem(KEY)); } catch (_) {}
  }
  return { info: cleanInfo(), students: [], sabaqs: defaultSabaqs(), attendance: {} };
}

// Validates stored or restored data and drops anything unusable.
function clean(data) {
  if (!data || !Array.isArray(data.students) || typeof data.attendance !== 'object' || !data.attendance) {
    throw new Error('Not an attendance backup');
  }
  const students = data.students
    .filter((s) => s && s.id && s.name)
    .map((s) => ({ id: String(s.id), name: String(s.nameUr || s.name), phone: String(s.phone || ''), area: String(s.area || '') }));
  const ids = new Set(students.map((s) => s.id));
  const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);

  // The first version stored attendance by date: those dates become Sabaq 1, 2, 3...
  let saved = data.sabaqs, marksByNumber = data.attendance;
  if (!Array.isArray(saved)) {
    const dates = Object.keys(data.attendance).filter(isDate).sort();
    saved = dates.map((date, i) => ({ number: i + 1, date }));
    marksByNumber = Object.fromEntries(dates.map((date, i) => [i + 1, data.attendance[date]]));
  }

  const highest = Math.max(FIRST_SABAQ_COUNT, ...saved.map((s) => Number(s?.number)).filter(Number.isInteger));
  const sabaqs = defaultSabaqs(highest);
  for (const s of saved) {
    if (sabaqs[s?.number - 1] && isDate(s.date)) sabaqs[s.number - 1].date = s.date;
  }
  const attendance = {};
  for (const { number } of sabaqs) {
    const kept = Object.entries(marksByNumber[number] || {}).filter(([id, v]) => ids.has(id) && Object.hasOwn(STATUS, v));
    if (kept.length) attendance[number] = Object.fromEntries(kept);
  }
  return { info: cleanInfo(data.info), students, sabaqs, attendance };
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch (e) {
    toast('Could not save. Device storage may be full.');
  }
}

const sortedStudents = () => [...db.students].sort((a, b) => a.name.localeCompare(b.name, 'ur', { numeric: true }));

const sabaq = (number) => db.sabaqs[number - 1];

// sabaq with attendance recorded, oldest class first
const heldSabaqs = () => db.sabaqs
  .filter((s) => db.attendance[s.number])
  .sort((a, b) => a.date.localeCompare(b.date) || a.number - b.number);

function count(number) {
  const marks = db.attendance[number] || {};
  const c = { P: 0, A: 0, L: 0 };
  for (const v of Object.values(marks)) c[v]++;
  c.unmarked = db.students.length - c.P - c.A - c.L;
  return c;
}

// Leave and unmarked classes do not count for or against the percentage.
const percent = (p, a) => (p + a ? Math.round((p / (p + a)) * 100) : null);
const percentText = (v) => (v === null ? '—' : v + '%');

// ---------- dates (local time, never UTC) ----------
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const pretty = (s) => parse(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
// Friday on or before the given date
const fridayOf = (s) => addDays(s, -((parse(s).getDay() + 2) % 7));
const latestFriday = () => fridayOf(iso(new Date()));

let currentSabaq = null; // number of the open sabaq, null while the list is shown
let editingId = null;

// ---------- helpers ----------
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2500);
}

function ask(message) {
  const dialog = $('confirmDialog');
  $('confirmText').textContent = message;
  dialog.returnValue = 'no';
  dialog.showModal();
  return new Promise((resolve) =>
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true }));
}

function matches(student, query) {
  const q = query.trim().toLowerCase();
  return !q || [student.name, student.phone, student.area].some((v) => v.toLowerCase().includes(q));
}

const studentName = (s) => el('bdi', { lang: 'ur', textContent: s.name });

const empty = (text) => el('li', { className: 'muted', textContent: text });

// ---------- dashboard ----------
function card(label, value, kind = '') {
  return el('div', { className: 'card ' + kind }, el('b', { textContent: value }), el('span', { textContent: label }));
}

function renderDashboard() {
  const today = iso(new Date());
  const latest = latestFriday();
  const next = latest === today ? today : addDays(latest, 7);
  $('nextClass').textContent = next === today ? 'Class is today.' : `Next class: ${pretty(next)}`;

  const held = heldSabaqs();
  const last = held.at(-1);
  const c = count(last?.number);
  $('lastClassTitle').textContent = last ? `Last class · Sabaq ${last.number} · ${pretty(last.date)}` : 'Last class';
  $('lastClassCards').replaceChildren(
    card('Present', c.P, 'present'), card('Absent', c.A, 'absent'),
    card('Leave', c.L, 'leave'), card('Not marked', c.unmarked));

  let p = 0, a = 0;
  for (const s of held) { const x = count(s.number); p += x.P; a += x.A; }
  $('overallCards').replaceChildren(
    card('Total students', db.students.length), card('Sabaq completed', `${held.length} / ${db.sabaqs.length}`),
    card('Average attendance', percentText(percent(p, a))));

  $('recentList').replaceChildren(...held.slice(-8).reverse().map((s) => {
    const x = count(s.number);
    const open = el('button', { className: 'ghost', textContent: 'Open' });
    open.onclick = () => { show('attendance'); openSabaq(s.number); };
    return el('li', {},
      el('div', {}, `Sabaq ${s.number} · ${pretty(s.date)}`,
        el('small', { textContent: `${x.P} present · ${x.A} absent · ${x.L} leave` })), open);
  }));
  if (!held.length) $('recentList').replaceChildren(empty('No attendance recorded yet.'));
}

// ---------- attendance ----------
function setMark(number, id, value) {
  const marks = db.attendance[number] || (db.attendance[number] = {});
  if (value) {
    marks[id] = value;
    // a sabaq gets this week's Friday the first time it is marked
    sabaq(number).date ||= latestFriday();
  } else delete marks[id];
  if (!Object.keys(marks).length) delete db.attendance[number];
}

function openSabaq(number) {
  currentSabaq = number;
  $('attSearch').value = '';
  renderAttendance();
  window.scrollTo(0, 0);
}

function renderSabaqList() {
  $('sabaqList').replaceChildren(...db.sabaqs.map((s) => {
    const done = Boolean(db.attendance[s.number]);
    const c = count(s.number);
    const button = el('button', { className: done ? 'done' : '' },
      el('strong', { textContent: `Sabaq ${s.number}` }),
      el('small', { textContent: done ? pretty(s.date) : 'Not taken' }),
      el('small', { textContent: done ? `${c.P} P · ${c.A} A · ${c.L} L` : '' }));
    button.onclick = () => openSabaq(s.number);
    return el('li', {}, button);
  }));
}

function renderAttendance() {
  const open = currentSabaq !== null && Boolean(sabaq(currentSabaq));
  $('sabaqListView').hidden = open;
  $('sabaqDetail').hidden = !open;
  if (!open) return renderSabaqList();

  const number = currentSabaq;
  const { date } = sabaq(number);
  $('sabaqTitle').textContent = `Sabaq ${number}`;
  $('dateInput').value = date || latestFriday();
  $('dateInput').max = latestFriday();
  // only an added, unused sabaq at the end can be removed
  $('removeSabaq').hidden = !(number === db.sabaqs.length && number > FIRST_SABAQ_COUNT && !db.attendance[number]);

  const c = count(number);
  $('summary').textContent = `${c.P} present · ${c.A} absent · ${c.L} leave · ${c.unmarked} not marked`;
  $('allPresent').disabled = !db.students.length;
  $('clearDay').disabled = !db.attendance[number];

  const marks = db.attendance[number] || {};
  const list = sortedStudents().filter((s) => matches(s, $('attSearch').value));
  $('attList').replaceChildren(...list.map((s) => {
    const buttons = Object.entries(STATUS).map(([code, label]) => {
      const button = el('button', { className: code, textContent: code, title: label });
      button.setAttribute('aria-label', `${label}: ${s.name}`);
      button.setAttribute('aria-pressed', marks[s.id] === code);
      button.onclick = () => {
        setMark(number, s.id, marks[s.id] === code ? null : code);
        save();
        renderAttendance();
      };
      return button;
    });
    return el('li', {},
      el('div', {}, studentName(s), el('small', { textContent: [s.phone, s.area].filter(Boolean).join(' · ') })),
      el('div', { className: 'marks' }, ...buttons));
  }));
  if (!list.length) {
    $('attList').replaceChildren(empty(db.students.length ? 'No student matches.' : 'Add students first, from the Students tab.'));
  }
}

$('addSabaq').onclick = () => {
  const number = db.sabaqs.length + 1;
  db.sabaqs.push({ number, date: '' });
  save();
  renderAttendance();
  toast(`Sabaq ${number} added`);
};
$('backToList').onclick = () => { currentSabaq = null; renderAttendance(); };
$('removeSabaq').onclick = async () => {
  if (!(await ask(`Remove Sabaq ${currentSabaq}?`))) return;
  db.sabaqs.pop();
  currentSabaq = null;
  save();
  renderAttendance();
};
$('dateInput').onchange = (e) => {
  if (!e.target.value) return renderAttendance();
  const max = latestFriday();
  let friday = fridayOf(e.target.value);
  if (friday !== e.target.value) toast('Classes are on Fridays. Using that week’s Friday.');
  if (friday > max) friday = max;
  sabaq(currentSabaq).date = friday;
  save();
  renderAttendance();
};
$('attSearch').oninput = renderAttendance;
$('allPresent').onclick = () => {
  // keeps anyone already marked absent or on leave
  const marks = db.attendance[currentSabaq] || {};
  for (const s of db.students) if (!marks[s.id]) setMark(currentSabaq, s.id, 'P');
  save();
  renderAttendance();
  toast('Unmarked students set to present');
};
$('clearDay').onclick = async () => {
  if (!(await ask(`Clear all attendance for Sabaq ${currentSabaq}?`))) return;
  delete db.attendance[currentSabaq];
  save();
  renderAttendance();
};

// ---------- students ----------
const form = $('studentForm');

function resetForm() {
  editingId = null;
  form.reset();
  $('formTitle').textContent = 'Add student';
  $('saveStudent').textContent = 'Add student';
  $('cancelEdit').hidden = true;
  $('formError').textContent = '';
}

// coloured boxes like the P / A / L buttons, showing the count instead of the letter
function countBoxes(c) {
  return el('div', { className: 'counts' }, ...Object.entries(STATUS).map(([code, label]) => {
    const box = el('span', { className: code, textContent: c[code], title: label });
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', `${label}: ${c[code]}`);
    return box;
  }));
}

function renderStudents() {
  $('studentCount').textContent = `Students (${db.students.length})`;
  const list = sortedStudents().filter((s) => matches(s, $('stuSearch').value));
  $('stuList').replaceChildren(...list.map((s) => {
    const c = { P: 0, A: 0, L: 0 };
    for (const marks of Object.values(db.attendance)) if (marks[s.id]) c[marks[s.id]]++;
    const edit = el('button', { className: 'ghost', textContent: 'Edit' });
    edit.onclick = () => {
      editingId = s.id;
      for (const field of ['name', 'phone', 'area']) form.elements[field].value = s[field];
      $('formTitle').textContent = 'Edit student';
      $('saveStudent').textContent = 'Save changes';
      $('cancelEdit').hidden = false;
      $('formError').textContent = '';
      form.scrollIntoView();
      form.elements.name.focus();
    };
    const remove = el('button', { className: 'ghost', textContent: 'Delete' });
    remove.onclick = async () => {
      if (!(await ask(`Delete ${s.name} and all of their attendance records?`))) return;
      db.students = db.students.filter((x) => x.id !== s.id);
      for (const { number } of db.sabaqs) if (db.attendance[number]) setMark(number, s.id, null);
      save();
      resetForm();
      renderStudents();
    };
    const details = [s.phone, s.area, `Attendance ${percentText(percent(c.P, c.A))}`].filter(Boolean).join(' · ');
    return el('li', {},
      el('div', {}, studentName(s), el('small', { textContent: details }),
        countBoxes(c)),
      el('div', { className: 'actions' }, edit, remove));
  }));
  if (!list.length) $('stuList').replaceChildren(empty(db.students.length ? 'No student matches.' : 'No students yet.'));
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// one name per line. In a CSV the column headed "Name" (or نام) is used,
// otherwise the first column that is not just a number.
function cells(line) {
  const found = line.replace(/\uFEFF/g, '').match(/("(?:[^"]|"")*"|[^,;\t]*)([,;\t]|$)/g) || [];
  return found.map((cell) => cell.replace(/[,;\t]$/, '').replace(/"/g, '').trim());
}

function parseNames(text) {
  const rows = text.split(/\r?\n/).map(cells);
  const column = (rows[0] || []).findIndex((cell) => /^(name|نام)$/i.test(cell));
  if (column >= 0) rows.shift();
  return rows
    .map((row) => (column >= 0 ? row[column] : row.find((cell) => /\p{L}/u.test(cell))) || '')
    .map((name) => name.replace(/^\s*\p{Nd}+\s*[.)\-۔:]?\s*/u, '').trim().slice(0, 80)) // list numbers such as "1." or "۲۔"
    .filter(Boolean);
}

$('bulkAdd').onclick = () => {
  const names = parseNames($('bulkNames').value);
  if (!names.length) { $('bulkResult').textContent = 'Type or paste at least one name.'; return; }
  const known = new Set(db.students.map((s) => s.name));
  const notUrdu = [];
  let added = 0, repeated = 0;
  for (const name of names) {
    if (/\p{Script=Latin}/u.test(name)) { notUrdu.push(name); continue; }
    if (known.has(name)) { repeated++; continue; }
    known.add(name);
    db.students.push({ id: newId(), name, phone: '', area: '' });
    added++;
  }
  if (added) { navigator.storage?.persist?.(); save(); }
  // names that need fixing stay in the box
  $('bulkNames').value = notUrdu.join('\n');
  $('bulkResult').textContent = [
    `${added} added.`,
    repeated ? `${repeated} skipped, already in the list.` : '',
    notUrdu.length ? `${notUrdu.length} not added: write these in Urdu.` : '',
  ].filter(Boolean).join(' ');
  renderStudents();
};

$('bulkFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const names = parseNames(await file.text());
  $('bulkNames').value = names.join('\n');
  $('bulkResult').textContent = names.length
    ? `${names.length} names loaded. Check them, then tap "Add all names".`
    : 'No names found in that file.';
};

form.onsubmit = (e) => {
  e.preventDefault();
  const name = form.elements.name.value.trim();
  const phone = form.elements.phone.value.trim();
  const area = form.elements.area.value.trim();
  const digits = phone.replace(/\D/g, '');
  const fail = (message) => { $('formError').textContent = message; };
  if (!name) return fail('Name is required.');
  if (/\p{Script=Latin}/u.test(name)) return fail('Please write the name in Urdu.');
  if (phone && digits.length < 7) return fail('Enter a valid phone number, or leave it empty.');
  // brothers and sisters may share a phone, so only the same name and phone is a duplicate
  if (db.students.some((s) => s.id !== editingId && s.name.toLowerCase() === name.toLowerCase() && s.phone.replace(/\D/g, '') === digits)) {
    return fail('This student is already added.');
  }
  if (editingId) {
    Object.assign(db.students.find((s) => s.id === editingId), { name, phone, area });
  } else {
    db.students.push({ id: newId(), name, phone, area });
    navigator.storage?.persist?.();
  }
  save();
  toast(editingId ? 'Student updated' : `${name} added`);
  resetForm();
  renderStudents();
};
$('cancelEdit').onclick = resetForm;
$('stuSearch').oninput = renderStudents;

// ---------- export and backup ----------
function download(parts, filename, type) {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  const link = el('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function renderExport() {
  for (const field of INFO_FIELDS) $('infoForm').elements[field].value = db.info[field];
  const months = [...new Set(heldSabaqs().map((s) => s.date.slice(0, 7)))].reverse();
  const selected = $('period').value;
  $('period').replaceChildren(
    el('option', { value: '', textContent: 'All classes' }),
    ...months.map((m) => el('option', {
      value: m,
      textContent: parse(m + '-01').toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    })));
  $('period').value = months.includes(selected) ? selected : '';
}

function buildSheets(period) {
  const held = heldSabaqs().filter((s) => s.date.startsWith(period)).sort((a, b) => a.number - b.number);
  const students = sortedStudents();
  const register = [['S. No.', 'Name', 'Phone', 'Area', ...held.map((s) => `Sabaq ${s.number}`), 'Present', 'Absent', 'Leave', 'Attendance %']];
  students.forEach((s, i) => {
    const marks = held.map((h) => db.attendance[h.number][s.id] || '');
    const total = (code) => marks.filter((m) => m === code).length;
    const pc = percent(total('P'), total('A'));
    register.push([i + 1, s.name, s.phone, s.area, ...marks, total('P'), total('A'), total('L'), pc === null ? '' : pc]);
  });
  const classes = [['Sabaq', 'Date', 'Present', 'Absent', 'Leave', 'Not marked']];
  for (const h of held) {
    const c = count(h.number);
    classes.push([`Sabaq ${h.number}`, h.date, c.P, c.A, c.L, c.unmarked]);
  }
  return [
    { name: 'Attendance', rows: register },
    { name: 'Sabaq', rows: classes },
    { name: 'Students', rows: [['Name', 'Phone', 'Area'], ...students.map((s) => [s.name, s.phone, s.area])] },
  ];
}

$('exportBtn').onclick = () => {
  if (!db.students.length) return toast('Add students before exporting');
  const period = $('period').value;
  download(buildXlsx(buildSheets(period)), `attendance-${period || iso(new Date())}.xlsx`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
};

$('infoForm').oninput = (e) => {
  db.info[e.target.name] = e.target.value;
  save();
};
$('infoForm').onsubmit = (e) => e.preventDefault();

// what the printed register needs: names and marks by sabaq number
function registerData() {
  const taken = db.sabaqs.filter((s) => db.attendance[s.number]).map((s) => s.number);
  const students = sortedStudents().map((s) => ({
    name: s.name,
    marks: Object.fromEntries(taken.filter((n) => db.attendance[n][s.id]).map((n) => [n, db.attendance[n][s.id]])),
  }));
  return { info: db.info, students, highest: Math.max(0, ...taken) };
}

$('pdfBtn').onclick = async () => {
  if (!db.students.length) return toast('Add students before exporting');
  $('pdfBtn').disabled = true;
  try {
    download(await buildRegisterPdf(registerData()), `register-${iso(new Date())}.pdf`, 'application/pdf');
  } catch (e) {
    console.error(e);
    toast('Could not create the sheet');
  } finally {
    $('pdfBtn').disabled = false;
  }
};

$('backupBtn').onclick = () =>
  download([JSON.stringify(db)], `attendance-backup-${iso(new Date())}.json`, 'application/json');

$('restoreInput').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let restored;
  try {
    restored = clean(JSON.parse(await file.text()));
  } catch (err) {
    return toast('That file is not a valid backup');
  }
  if (!(await ask(`Replace all data on this device with the backup (${restored.students.length} students)?`))) return;
  db = restored;
  save();
  currentSabaq = null;
  resetForm();
  renderExport();
  toast('Backup restored');
};

// ---------- navigation ----------
const views = { dashboard: renderDashboard, attendance: renderAttendance, students: renderStudents, export: renderExport };
let activeView = 'dashboard';

function show(name) {
  activeView = name;
  for (const view of Object.keys(views)) $('view-' + view).hidden = view !== name;
  for (const button of document.querySelectorAll('nav button')) {
    if (button.dataset.view === name) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  views[name]();
  window.scrollTo(0, 0);
}

for (const button of document.querySelectorAll('nav button')) button.onclick = () => { currentSabaq = null; show(button.dataset.view); };

// keep several open tabs from overwriting each other
window.addEventListener('storage', (e) => {
  if (e.key === KEY) { db = load(); views[activeView](); }
});

// ---------- PWA ----------
let installEvent;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  $('installBtn').hidden = false;
});
$('installBtn').onclick = async () => {
  installEvent.prompt();
  await installEvent.userChoice;
  $('installBtn').hidden = true;
};
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.error('Offline support unavailable', e));
}

resetForm();
show('dashboard');
