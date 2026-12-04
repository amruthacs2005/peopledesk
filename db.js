'use strict';
// SQLite database (built-in node:sqlite, no npm packages needed). File: data/hrms.db
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DIR, { recursive: true });
const db = new DatabaseSync(path.join(DIR, 'hrms.db'));

db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  pw_hash TEXT NOT NULL, salt TEXT NOT NULL, role TEXT NOT NULL, dept TEXT,
  status TEXT NOT NULL DEFAULT 'pending', emp_id TEXT DEFAULT '', created TEXT);
CREATE TABLE IF NOT EXISTS employees(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, des TEXT, dept TEXT, doj TEXT, phone TEXT, email TEXT,
  basic REAL DEFAULT 0, status TEXT DEFAULT 'Active', exit_date TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS attendance(
  emp_id TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL, PRIMARY KEY(emp_id, date));
CREATE TABLE IF NOT EXISTS leaves(
  id INTEGER PRIMARY KEY AUTOINCREMENT, emp_id TEXT NOT NULL, type TEXT NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS onboarding(
  emp_id TEXT NOT NULL, item TEXT NOT NULL, done INTEGER DEFAULT 0, PRIMARY KEY(emp_id, item));
`);

const newSalt = () => crypto.randomBytes(16).toString('hex');
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const pad = n => String(n).padStart(2, '0');
const today = () => new Date().toISOString().slice(0, 10);

function addUser(name, email, pw, role, dept, status, empId) {
  const s = newSalt();
  return db.prepare('INSERT INTO users(name,email,pw_hash,salt,role,dept,status,emp_id,created) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(name, email.toLowerCase(), hashPw(pw, s), s, role, dept, status, empId || '', today());
}

// Default November 2026 register for a new employee: Sundays off, everyone else present
function defaultAttendance(empId) {
  const ins = db.prepare('INSERT OR IGNORE INTO attendance VALUES(?,?,?)');
  for (let d = 1; d <= 30; d++) ins.run(empId, `2026-11-${pad(d)}`, new Date(2026, 10, d).getDay() === 0 ? 'WO' : 'P');
}

function nextEmpId() {
  const r = db.prepare("SELECT MAX(CAST(SUBSTR(id,4) AS INTEGER)) m FROM employees").get();
  return 'EMP' + String((r.m || 0) + 1).padStart(3, '0');
}

function createEmployee(e) {
  const id = nextEmpId();
  db.prepare('INSERT INTO employees(id,name,des,dept,doj,phone,email,basic) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, e.name, e.des, e.dept, e.doj, e.phone, e.email, e.basic);
  defaultAttendance(id);
  return id;
}

function applyLeaveToAttendance(empId, from, to) {
  const up = db.prepare("UPDATE attendance SET status='L' WHERE emp_id=? AND date=?");
  for (let d = new Date(from); d <= new Date(to); d.setDate(d.getDate() + 1)) {
    if (d.getDay() !== 0 && d.getFullYear() === 2026 && d.getMonth() === 10)
      up.run(empId, `2026-11-${pad(d.getDate())}`);
  }
}

function seed() {
  db.exec('BEGIN');
  try {
    for (const t of ['users', 'employees', 'attendance', 'leaves', 'onboarding']) db.exec('DELETE FROM ' + t);
    db.exec("DELETE FROM sqlite_sequence");
    const E = [
      ['Aarav Sharma', 'HR Manager', 'HR', '2022-04-11', 45000], ['Priya Nair', 'Software Engineer', 'IT', '2023-01-16', 38000],
      ['Rohan Gupta', 'Accountant', 'Finance', '2023-06-05', 28000], ['Sneha Reddy', 'Sales Executive', 'Sales', '2024-02-12', 12000],
      ['Karthik Iyer', 'Support Associate', 'Operations', '2024-08-19', 15000], ['Meera Joshi', 'QA Engineer', 'IT', '2026-11-03', 32000],
      ['Vikram Singh', 'Sales Manager', 'Sales', '2021-09-27', 52000], ['Ananya Das', 'HR Executive', 'HR', '2026-11-10', 24000],
      ['Imran Khan', 'Ops Supervisor', 'Operations', '2022-12-01', 30000], ['Divya Menon', 'Finance Analyst', 'Finance', '2023-10-09', 34000]];
    const insE = db.prepare('INSERT INTO employees VALUES(?,?,?,?,?,?,?,?,?,?)');
    const insA = db.prepare('INSERT INTO attendance VALUES(?,?,?)');
    let s = 7; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    E.forEach((e, i) => {
      const id = 'EMP' + pad(i + 1).padStart(3, '0');
      insE.run(id, e[0], e[1], e[2], e[3], '+91 98' + (40000000 + i * 1234567).toString().slice(0, 8),
        e[0].toLowerCase().replace(' ', '.') + '@example.com', e[4], i === 9 ? 'Exited' : 'Active', i === 9 ? '2026-11-25' : '');
      for (let d = 1; d <= 30; d++) {
        let st = 'WO';
        if (new Date(2026, 10, d).getDay() !== 0) { const x = rnd(); st = x < .83 ? 'P' : x < .91 ? 'LT' : x < .97 ? 'A' : 'P'; }
        insA.run(id, `2026-11-${pad(d)}`, st);
      }
    });
    const L = [['EMP001', 'CL', '2026-11-12', '2026-11-13'], ['EMP002', 'SL', '2026-11-18', '2026-11-19'], ['EMP003', 'EL', '2026-11-23', '2026-11-25'],
      ['EMP004', 'CL', '2026-11-05', '2026-11-05'], ['EMP005', 'SL', '2026-11-26', '2026-11-26'], ['EMP001', 'EL', '2026-10-05', '2026-10-08'], ['EMP002', 'CL', '2026-09-14', '2026-09-14']];
    L.forEach(l => { db.prepare('INSERT INTO leaves(emp_id,type,from_date,to_date) VALUES(?,?,?,?)').run(...l); applyLeaveToAttendance(l[0], l[2], l[3]); });
    const ob = db.prepare('INSERT INTO onboarding VALUES(?,?,1)');
    [['EMP006', 'offer'], ['EMP006', 'appt'], ['EMP006', 'id'], ['EMP008', 'offer']].forEach(r => ob.run(...r));
    addUser('Admin User', 'admin@peopledesk.com', 'Admin@123', 'admin', 'HR', 'approved', '');
    addUser('Aarav Sharma', 'hr@peopledesk.com', 'Hr@12345', 'hr', 'HR', 'approved', 'EMP001');
    addUser('Priya Nair', 'priya.nair@example.com', 'Emp@12345', 'employee', 'IT', 'approved', 'EMP002');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

if (db.prepare('SELECT COUNT(*) c FROM users').get().c === 0) seed();

module.exports = { db, seed, hashPw, newSalt, addUser, createEmployee, defaultAttendance, applyLeaveToAttendance };
