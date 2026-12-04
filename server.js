'use strict';
// PeopleDesk HRMS backend: REST API + static file server. Zero npm dependencies (Node 22.13+).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { db, seed, hashPw, newSalt, addUser, createEmployee, applyLeaveToAttendance } = require('./db');

const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'change-this-secret-in-production';
const PUBLIC = path.join(__dirname, 'public');
const DEPTS = ['HR', 'IT', 'Finance', 'Sales', 'Operations'];
const ENT = { CL: 12, SL: 12, EL: 15 };
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

/* ---------- helpers ---------- */
const fail = (msg, status = 400) => { throw Object.assign(new Error(msg), { status }); };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s));
const EMAIL = /^\S+@\S+\.\S+$/;
const days = (f, t) => { let n = 0; for (let d = new Date(f); d <= new Date(t); d.setDate(d.getDate() + 1)) if (d.getDay() !== 0) n++; return n; };

// Signed token (HMAC-SHA256), valid 8 hours
function sign(payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 8 * 3600e3 })).toString('base64url');
  return body + '.' + crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
}
function verify(tok) {
  if (!tok || !tok.includes('.')) return null;
  const [body, sig] = tok.split('.');
  const exp = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (exp.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(sig))) return null;
  const p = JSON.parse(Buffer.from(body, 'base64url'));
  return p.exp > Date.now() ? p : null;
}

const attempts = new Map(); // simple login rate-limit: 10 tries / 10 min / IP
function throttle(ip) {
  const now = Date.now(), a = (attempts.get(ip) || []).filter(t => now - t < 600e3);
  if (a.length >= 10) fail('Too many login attempts. Try again in a few minutes.', 429);
  a.push(now); attempts.set(ip, a);
}

function empBody(b) {
  const e = { name: String(b.name || '').trim(), des: String(b.des || '').trim(), dept: b.dept, doj: b.doj, phone: String(b.phone || '').trim(), email: String(b.email || '').trim().toLowerCase(), basic: Number(b.basic) };
  if (e.name.length < 2 || !e.des) fail('Name and designation are required');
  if (!DEPTS.includes(e.dept)) fail('Invalid department');
  if (!isDate(e.doj)) fail('Invalid joining date');
  if (!/^\+?[\d ]{8,15}$/.test(e.phone)) fail('Invalid phone number');
  if (!EMAIL.test(e.email)) fail('Invalid email');
  if (!(e.basic >= 0)) fail('Invalid basic salary');
  return e;
}

/* ---------- routes ---------- */
const R = [];
// roles: null = public, [] = any logged-in user, ['admin','hr'] = only those roles
const route = (m, p, roles, h) => R.push({ m, roles, h, re: new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$') });
const pub = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, empId: u.emp_id });

route('POST', '/api/auth/login', null, c => {
  throttle(c.ip);
  const { email, password, role } = c.b;
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(email || '').trim().toLowerCase());
  if (!u || hashPw(String(password || ''), u.salt) !== u.pw_hash) fail('Invalid email or password', 401);
  if (u.status === 'pending') fail('Your registration is awaiting admin approval', 403);
  if (u.status === 'rejected') fail('Your registration was not approved. Contact your administrator', 403);
  if (role && u.role !== role) fail(`This is a ${u.role.toUpperCase()} account. Select the ${u.role.toUpperCase()} tab`, 403);
  return { token: sign({ id: u.id, role: u.role, empId: u.emp_id }), user: pub(u) };
});

route('POST', '/api/auth/register', null, c => {
  const name = String(c.b.name || '').trim(), email = String(c.b.email || '').trim().toLowerCase(), pw = String(c.b.password || '');
  if (name.length < 3) fail('Enter your full name');
  if (!EMAIL.test(email)) fail('Enter a valid email address');
  if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(pw)) fail('Password needs 8+ characters with a letter and a number');
  if (!['employee', 'hr'].includes(c.b.role)) fail('Invalid role');
  if (!DEPTS.includes(c.b.dept)) fail('Invalid department');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) fail('This email is already registered', 409);
  addUser(name, email, pw, c.b.role, c.b.dept, 'pending', '');
  return [201, { ok: true }];
});

route('GET', '/api/bootstrap', [], c => {
  const own = c.u.role === 'employee';
  const emps = own ? db.prepare('SELECT * FROM employees WHERE id=?').all(c.u.empId) : db.prepare('SELECT * FROM employees ORDER BY id').all();
  const ids = new Set(emps.map(e => e.id)), attendance = {}, onboarding = {};
  emps.forEach(e => attendance[e.id] = Array(30).fill('P'));
  db.prepare("SELECT * FROM attendance WHERE date LIKE '2026-11-%'").all().forEach(r => { if (ids.has(r.emp_id)) attendance[r.emp_id][+r.date.slice(8) - 1] = r.status; });
  db.prepare('SELECT * FROM onboarding').all().forEach(r => { if (ids.has(r.emp_id)) (onboarding[r.emp_id] = onboarding[r.emp_id] || {})[r.item] = r.done; });
  const leaves = (own ? db.prepare('SELECT * FROM leaves WHERE emp_id=?').all(c.u.empId) : db.prepare('SELECT * FROM leaves').all());
  const out = { employees: emps, attendance, leaves, onboarding };
  if (c.u.role === 'admin') out.users = db.prepare('SELECT id,name,email,role,dept,status,emp_id,created FROM users ORDER BY id').all();
  return out;
});

/* employees */
route('POST', '/api/employees', ['admin', 'hr'], c => [201, { id: createEmployee(empBody(c.b)) }]);
route('PUT', '/api/employees/:id', ['admin', 'hr'], c => {
  const e = empBody(c.b);
  const r = db.prepare('UPDATE employees SET name=?,des=?,dept=?,doj=?,phone=?,email=?,basic=? WHERE id=?').run(e.name, e.des, e.dept, e.doj, e.phone, e.email, e.basic, c.p.id);
  if (!r.changes) fail('Employee not found', 404);
  return { ok: true };
});
route('DELETE', '/api/employees/:id', ['admin'], c => {
  for (const t of ['attendance', 'leaves', 'onboarding']) db.prepare(`DELETE FROM ${t} WHERE emp_id=?`).run(c.p.id);
  db.prepare("UPDATE users SET emp_id='' WHERE emp_id=?").run(c.p.id);
  if (!db.prepare('DELETE FROM employees WHERE id=?').run(c.p.id).changes) fail('Employee not found', 404);
  return { ok: true };
});

/* attendance */
route('PUT', '/api/attendance', ['admin', 'hr'], c => {
  const { emp_id, date, status } = c.b;
  if (!['P', 'LT', 'A', 'L', 'WO'].includes(status)) fail('Invalid status');
  if (!isDate(date)) fail('Invalid date');
  if (!db.prepare('SELECT 1 FROM employees WHERE id=?').get(emp_id)) fail('Employee not found', 404);
  db.prepare('INSERT OR REPLACE INTO attendance VALUES(?,?,?)').run(emp_id, date, status);
  return { ok: true };
});

/* leaves */
route('POST', '/api/leaves', [], c => {
  const emp = c.u.role === 'employee' ? c.u.empId : c.b.emp_id, { type, from, to } = c.b;
  if (!emp || !db.prepare('SELECT 1 FROM employees WHERE id=?').get(emp)) fail('Employee not found', 404);
  if (!ENT[type]) fail('Invalid leave type');
  if (!isDate(from) || !isDate(to) || to < from) fail('Enter a valid date range');
  let used = 0;
  db.prepare('SELECT from_date,to_date FROM leaves WHERE emp_id=? AND type=?').all(emp, type).forEach(l => used += days(l.from_date, l.to_date));
  if (days(from, to) > ENT[type] - used) fail(`Insufficient ${type} balance`);
  const r = db.prepare('INSERT INTO leaves(emp_id,type,from_date,to_date) VALUES(?,?,?,?)').run(emp, type, from, to);
  applyLeaveToAttendance(emp, from, to);
  return [201, { id: Number(r.lastInsertRowid) }];
});
route('DELETE', '/api/leaves/:id', [], c => {
  const l = db.prepare('SELECT * FROM leaves WHERE id=?').get(c.p.id);
  if (!l) fail('Leave not found', 404);
  if (c.u.role === 'employee' && l.emp_id !== c.u.empId) fail('Forbidden', 403);
  db.prepare('DELETE FROM leaves WHERE id=?').run(c.p.id);
  return { ok: true };
});

/* onboarding */
route('PUT', '/api/onboarding/:emp', ['admin', 'hr'], c => {
  if (!/^[a-z0-9]{1,10}$/.test(c.b.item || '')) fail('Invalid item');
  db.prepare('INSERT OR REPLACE INTO onboarding VALUES(?,?,?)').run(c.p.emp, c.b.item, c.b.done ? 1 : 0);
  return { ok: true };
});

/* user management (admin only) */
route('PUT', '/api/users/:id/approve', ['admin'], c => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(c.p.id);
  if (!u) fail('User not found', 404);
  if (!['employee', 'hr'].includes(c.b.role) || !DEPTS.includes(c.b.dept)) fail('Invalid role or department');
  const empId = u.emp_id || createEmployee({ name: u.name, des: c.b.role === 'hr' ? 'HR Executive' : 'New Joiner', dept: c.b.dept, doj: new Date().toISOString().slice(0, 10), phone: '+91 98000 00000', email: u.email, basic: 20000 });
  db.prepare("UPDATE users SET status='approved',role=?,dept=?,emp_id=? WHERE id=?").run(c.b.role, c.b.dept, empId, u.id);
  return { ok: true, empId };
});
route('PUT', '/api/users/:id/reject', ['admin'], c => { db.prepare("UPDATE users SET status='rejected' WHERE id=?").run(c.p.id); return { ok: true }; });
route('DELETE', '/api/users/:id', ['admin'], c => {
  if (+c.p.id === c.u.id) fail('You cannot delete your own account');
  db.prepare('DELETE FROM users WHERE id=?').run(c.p.id);
  return { ok: true };
});
route('POST', '/api/reset', ['admin'], () => { seed(); return { ok: true }; });

/* ---------- server ---------- */
function readBody(req) {
  return new Promise((res, rej) => {
    let d = ''; req.on('data', x => { d += x; if (d.length > 1e6) { rej(Object.assign(new Error('Payload too large'), { status: 413 })); req.destroy(); } });
    req.on('end', () => { try { res(d ? JSON.parse(d) : {}); } catch { rej(Object.assign(new Error('Invalid JSON'), { status: 400 })); } });
  });
}
const send = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };

async function api(req, res, url) {
  try {
    const r = R.find(x => x.m === req.method && x.re.test(url.pathname));
    if (!r) return send(res, 404, { error: 'Not found' });
    const c = { p: url.pathname.match(r.re).groups || {}, b: ['POST', 'PUT'].includes(req.method) ? await readBody(req) : {}, ip: req.socket.remoteAddress };
    if (r.roles) {
      c.u = verify((req.headers.authorization || '').replace('Bearer ', ''));
      if (!c.u) fail('Please log in', 401);
      if (r.roles.length && !r.roles.includes(c.u.role)) fail('You do not have permission for this action', 403);
    }
    const out = r.h(c);
    Array.isArray(out) ? send(res, out[0], out[1]) : send(res, 200, out);
  } catch (e) {
    if (!e.status) console.error(e);
    send(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
  }
}

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname); if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  url.pathname.startsWith('/api/') ? api(req, res, url) : serveStatic(req, res, url);
}).listen(PORT, () => console.log(`PeopleDesk HRMS running at http://localhost:${PORT}`));
