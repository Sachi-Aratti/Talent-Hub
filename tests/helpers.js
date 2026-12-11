'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../src/db');
const { seed } = require('../src/seed');
const { createApp } = require('../src/app');

async function boot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'talenthub-'));
  const offerDir = path.join(root, 'offers');
  const db = openDb(':memory:');
  seed(db);
  const server = createApp({ db, offerDir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, url, { token, body, raw } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + url, {
      method, headers,
      body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* plain text */ }
    return { status: res.status, headers: res.headers, text, json };
  }
  async function login(username, password = 'Passw0rd!') {
    const r = await call('POST', '/api/auth/login', { body: { username, password } });
    return r.json && r.json.token;
  }
  return { root, offerDir, db, server, call, login, close: () => server.close() };
}
module.exports = { boot };
