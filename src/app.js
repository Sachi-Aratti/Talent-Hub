'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const auth = require('./auth');
const { calculateEligibility } = require('./services/eligibility.service');
const studentRepo = require('./repositories/student.repository');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const STATIC = {
  '/': { file: path.join(PUBLIC_DIR, 'index.html'), type: 'text/html; charset=utf-8' },
  '/app.js': { file: path.join(PUBLIC_DIR, 'app.js'), type: 'text/javascript; charset=utf-8' },
  '/style.css': { file: path.join(PUBLIC_DIR, 'style.css'), type: 'text/css; charset=utf-8' },
};
const MAX_BODY_BYTES = 100 * 1024;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

function createApp({ db, offerDir }) {
  const failedLogins = new Map(); // key: ip|username -> { count, firstAt }
  fs.mkdirSync(offerDir, { recursive: true });
  const routes = [];

  function add(method, pattern, handler, opts = {}) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, handler, opts });
  }

  function send(res, status, body, type = 'application/json') {
    res.writeHead(status, {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'Cache-Control': 'no-store',
    });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      let tooLarge = false;
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY_BYTES) { tooLarge = true; return; } // discard, keep draining
        chunks.push(c);
      });
      req.on('end', () => {
        if (tooLarge) return reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        const raw = Buffer.concat(chunks).toString('utf8');
        if (!raw) return resolve({});
        try { resolve(JSON.parse(raw)); }
        catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
      });
      req.on('error', reject);
    });
  }

  // ---------- Auth ----------
  add('POST', '/api/auth/login', ({ req, res, body }) => {
    if (typeof body.username !== 'string' || typeof body.password !== 'string') {
      return send(res, 400, { error: 'username and password are required' });
    }
    const key = `${req.socket.remoteAddress}|${body.username}`;
    const rec = failedLogins.get(key);
    if (rec && Date.now() - rec.firstAt > LOCKOUT_MS) failedLogins.delete(key);
    if (failedLogins.has(key) && failedLogins.get(key).count >= MAX_FAILED_LOGINS) {
      return send(res, 429, { error: 'Too many failed attempts. Try again later.' });
    }
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(body.username);
    if (!user || !auth.verifyPassword(body.password, user.password_hash)) {
      const cur = failedLogins.get(key) || { count: 0, firstAt: Date.now() };
      cur.count += 1;
      failedLogins.set(key, cur);
      return send(res, 401, { error: 'Invalid credentials' });
    }
    failedLogins.delete(key);
    send(res, 200, { token: auth.createSession(user), role: user.role });
  }, { public: true });

  add('GET', '/api/me', ({ res, user }) => send(res, 200, user));

  // ---------- Jobs ----------
  add('GET', '/api/jobs', ({ res }) => {
    send(res, 200, db.prepare('SELECT id, title, company, min_cgpa, max_backlogs, branches FROM jobs').all());
  });

  add('POST', '/api/jobs', ({ res, body, user }) => {
    if (!['tpo', 'recruiter'].includes(user.role)) return send(res, 403, { error: 'Forbidden' });
    const { title, company, minCgpa, maxBacklogs, branches } = body;
    if (!title || !company || typeof minCgpa !== 'number' || typeof maxBacklogs !== 'number' || !branches) {
      return send(res, 400, { error: 'title, company, minCgpa, maxBacklogs, branches are required' });
    }
    const r = db.prepare(
      'INSERT INTO jobs (title, company, min_cgpa, max_backlogs, branches, created_by) VALUES (?,?,?,?,?,?)'
    ).run(title, company, minCgpa, maxBacklogs, branches, user.id);
    send(res, 201, { id: Number(r.lastInsertRowid), title, company });
  });

  // ---------- Students ----------
  add('GET', '/api/students/search', ({ res, query, user }) => {
    if (!['tpo', 'recruiter'].includes(user.role)) return send(res, 403, { error: 'Forbidden' });
    const branch = query.get('branch');
    if (!branch) return send(res, 400, { error: 'branch is required' });
    send(res, 200, studentRepo.searchByBranch(db, branch));
  });

  add('GET', '/api/students/:studentId/jobs/:jobId/eligibility', ({ res, params, user }) => {
    // Object-level authorization: a student may only check their OWN eligibility.
    const allowed = user.role === 'tpo' ||
      (user.role === 'student' && String(user.studentId) === params.studentId);
    if (!allowed) return send(res, 403, { error: 'Forbidden' });
    const result = calculateEligibility(db, params.studentId, params.jobId);
    if (!result) return send(res, 404, { error: 'Student or job not found' });
    // Return only what the caller needs - no personal data (email/phone/dob/address).
    send(res, 200, {
      studentId: result.student.id,
      jobId: result.job.id,
      jobTitle: result.job.title,
      eligible: result.eligible,
      reasons: result.reasons,
    });
  });

  // ---------- Offers ----------
  add('POST', '/api/offers', ({ res, body, user }) => {
    if (user.role !== 'tpo') return send(res, 403, { error: 'Forbidden' });
    const { studentId, jobId } = body;
    if (!Number.isInteger(studentId) || !Number.isInteger(jobId)) {
      return send(res, 400, { error: 'studentId and jobId must be integers' });
    }
    const result = calculateEligibility(db, studentId, jobId);
    if (!result) return send(res, 404, { error: 'Student or job not found' });
    if (!result.eligible) return send(res, 422, { error: 'Student is not eligible', reasons: result.reasons });
    const dup = db.prepare('SELECT id FROM offers WHERE student_id = ? AND job_id = ?').get(studentId, jobId);
    if (dup) return send(res, 409, { error: 'Offer already issued' });

    const filename = `offer_${crypto.randomUUID()}.txt`; // unguessable; authorization is still enforced on download
    const letter = `OFFER LETTER\n\nCandidate: ${result.student.name} (${result.student.roll_no})\n` +
      `Position: ${result.job.title}\nCompany: ${result.job.company}\n`;
    fs.writeFileSync(path.join(offerDir, filename), letter);
    const r = db.prepare('INSERT INTO offers (student_id, job_id, filename) VALUES (?,?,?)').run(studentId, jobId, filename);
    send(res, 201, { id: Number(r.lastInsertRowid), filename });
  });

  add('GET', '/api/offers/mine', ({ res, user }) => {
    if (user.role !== 'student') return send(res, 403, { error: 'Forbidden' });
    send(res, 200, db.prepare('SELECT id, job_id, filename FROM offers WHERE student_id = ?').all(user.studentId));
  });

  add('GET', '/api/offers/files/:filename', ({ res, params, user }) => {
    // Only files recorded in the offers table can be served (blocks path traversal)
    // and only to the owning student or the TPO (blocks IDOR / guessable names).
    const offer = db.prepare('SELECT student_id, filename FROM offers WHERE filename = ?').get(params.filename);
    const allowed = offer && (user.role === 'tpo' || (user.role === 'student' && user.studentId === offer.student_id));
    if (!allowed) return send(res, 404, { error: 'Not found' });
    const filePath = path.join(offerDir, path.basename(offer.filename));
    if (!fs.existsSync(filePath)) return send(res, 404, { error: 'Not found' });
    send(res, 200, fs.readFileSync(filePath, 'utf8'), 'text/plain; charset=utf-8');
  });

  // ---------- Dispatcher ----------
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      // Static web UI: fixed whitelist of files (no user-controlled paths).
      const asset = req.method === 'GET' ? STATIC[url.pathname] : null;
      if (asset) {
        res.writeHead(200, {
          'Content-Type': asset.type,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
          'Cache-Control': 'no-store',
        });
        return res.end(fs.readFileSync(asset.file));
      }
      let matched = null;
      const params = {};
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(url.pathname);
        if (m) { matched = r; r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); break; }
      }
      if (!matched) return send(res, 404, { error: 'Not found' });

      let user = null;
      if (!matched.opts.public) {
        const h = req.headers.authorization || '';
        user = auth.getSession(h.startsWith('Bearer ') ? h.slice(7) : '');
        if (!user) return send(res, 401, { error: 'Authentication required' });
      }
      const body = req.method === 'POST' ? await readBody(req) : {};
      await matched.handler({ req, res, params, query: url.searchParams, body, user });
    } catch (err) {
      if (err instanceof URIError) return send(res, 400, { error: 'Bad request' });
      if (err.status && err.status < 500) return send(res, err.status, { error: err.message });
      console.error('Unhandled error:', err); // details stay in server logs only
      send(res, 500, { error: 'Internal server error' });
    }
  });
}

module.exports = { createApp };
