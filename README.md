# PeopleDesk HRMS (Node.js + SQLite)

Full-stack HRMS demo: landing page, login/registration, role-based dashboard,
REST API and SQLite database. **Dummy data only.** No `npm install` needed (zero dependencies).

## Run it
1. Install Node.js **22.13 or newer** (https://nodejs.org). Check with `node -v`.
2. Open this folder in VS Code, then open the terminal (Ctrl+`).
3. Run: `npm start`
4. Open http://localhost:3000

(Do not open the HTML files by double-clicking: the pages talk to the API, so they must be loaded from the server.)

## Demo accounts
| Role | Email | Password |
|---|---|---|
| Admin | admin@peopledesk.com | Admin@123 |
| HR | hr@peopledesk.com | Hr@12345 |
| Employee | priya.nair@example.com | Emp@12345 |

New users register at /register.html, stay "pending", and an Admin approves them in
**Users & Access** (this also creates their employee profile).

## Project structure
```
server.js     HTTP server, REST API, auth (scrypt + signed tokens), role checks
db.js         SQLite schema, seed data, helpers
data/hrms.db  The database file (created on first run)
public/       Frontend: index, login, register, app (dashboard), css/, js/
```

## Database tables (data/hrms.db)
users, employees, attendance, leaves, onboarding.
View it with the "SQLite Viewer" VS Code extension or DB Browser for SQLite.
Admin > "Reset demo data" restores the seed data. Delete data/hrms.db to start fresh.

## API (all JSON, send `Authorization: Bearer <token>`)
| Method & path | Who |
|---|---|
| POST /api/auth/login, /api/auth/register | public |
| GET /api/bootstrap | any logged-in user (employees get only their own data) |
| POST /api/employees, PUT /api/employees/:id | admin, hr |
| DELETE /api/employees/:id | admin |
| PUT /api/attendance | admin, hr |
| POST /api/leaves, DELETE /api/leaves/:id | any (employees: own only) |
| PUT /api/onboarding/:empId | admin, hr |
| PUT /api/users/:id/approve, /reject; DELETE /api/users/:id; POST /api/reset | admin |

## Configuration (optional environment variables)
PORT (default 3000), JWT_SECRET (set a long random value for any real use), DATA_DIR.

## Security notes
Passwords are salted and hashed with scrypt; tokens are HMAC-signed and expire after 8 hours;
permissions are enforced on the server. This is a demo: for production add HTTPS, a strong JWT_SECRET,
a proper session/refresh strategy, audit logging and backups.
