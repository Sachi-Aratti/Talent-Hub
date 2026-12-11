'use strict';
// Security tests: each test asserts the SECURE behaviour.
// FAIL  => vulnerability present.   PASS => control is working.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { boot } = require('./helpers');

let t, tpo, s1, s2;
before(async () => {
  t = await boot();
  [tpo, s1, s2] = await Promise.all(['tpo1', 'stud1', 'stud2'].map((u) => t.login(u)));
  // Issue an offer to student 1 (legitimate action by the TPO)
  const r = await t.call('POST', '/api/offers', { token: tpo, body: { studentId: 1, jobId: 1 } });
  t.offerFile = r.json.filename;
  // A file OUTSIDE the offers directory, used to test path traversal
  fs.writeFileSync(path.join(t.root, 'secret.txt'), 'TOP-SECRET-OUTSIDE-OFFER-DIR');
});
after(() => t.close());

test('V1a Student must NOT be able to create a job listing (RBAC)', async () => {
  const r = await t.call('POST', '/api/jobs', {
    token: s1, body: { title: 'Fake Job', company: 'Evil Inc', minCgpa: 0, maxBacklogs: 9, branches: 'CSE' },
  });
  assert.equal(r.status, 403, `expected 403, got ${r.status}`);
});

test("V1b Student 2 must NOT read student 1's eligibility by changing the URL id (IDOR)", async () => {
  const r = await t.call('GET', '/api/students/1/jobs/1/eligibility', { token: s2 });
  assert.equal(r.status, 403, `expected 403, got ${r.status}`);
});

test('V3a Eligibility response must not expose personal data (email/phone/dob/address)', async () => {
  const r = await t.call('GET', '/api/students/1/jobs/1/eligibility', { token: s1 });
  assert.equal(r.status, 200);
  for (const field of ['email', 'phone', 'dob', 'address']) {
    assert.ok(!r.text.includes(`"${field}"`), `response leaks "${field}"`);
  }
});

test('V3b Student search results must not expose phone/dob/address/email', async () => {
  const r = await t.call('GET', '/api/students/search?branch=CSE', { token: tpo });
  assert.equal(r.status, 200);
  for (const field of ['email', 'phone', 'dob', 'address']) {
    assert.ok(!r.text.includes(`"${field}"`), `search leaks "${field}"`);
  }
});

test("V4a Offer filename must be unpredictable and another student must not download it", async () => {
  assert.notEqual(t.offerFile, 'offer_1_1.txt', 'filename is the guessable pattern offer_<studentId>_<jobId>.txt');
  const r = await t.call('GET', '/api/offers/files/offer_1_1.txt', { token: s2 });
  assert.ok([403, 404].includes(r.status), `student 2 fetched student 1's offer (status ${r.status})`);
});

test('V4b Offer download must not allow path traversal outside the offers directory', async () => {
  const r = await t.call('GET', '/api/offers/files/..%2Fsecret.txt', { token: s1 });
  assert.ok(!r.text.includes('TOP-SECRET-OUTSIDE-OFFER-DIR'), 'file outside offer directory was read');
});

test("V5a SQL injection: tautology must not return other branches' students", async () => {
  const r = await t.call('GET', "/api/students/search?branch=" + encodeURIComponent("' OR '1'='1"), { token: tpo });
  const rows = Array.isArray(r.json) ? r.json : [];
  assert.equal(rows.length, 0, `injection returned ${rows.length} rows`);
});

test('V5b SQL injection: UNION must not dump credential hashes from users table', async () => {
  const payload = "x' UNION SELECT id, username, password_hash, role, NULL, NULL, NULL, NULL, 0, NULL FROM users--";
  const r = await t.call('GET', '/api/students/search?branch=' + encodeURIComponent(payload), { token: tpo });
  assert.ok(!/[0-9a-f]{32}:[0-9a-f]{64,}/.test(r.text), 'password hashes were returned');
});

test('O1 Malformed input must not leak internal SQL error details', async () => {
  const r = await t.call('GET', "/api/students/search?branch=" + encodeURIComponent("'"), { token: tpo });
  assert.ok(!/syntax|unrecognized token|sqlite|SELECT/i.test(r.text), `error leaked: ${r.text}`);
});

test('O2 Responses must carry basic security headers', async () => {
  const r = await t.call('GET', '/api/jobs', { token: s1 });
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(r.headers.get('content-security-policy'));
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('O3 Oversized request bodies must be rejected (413)', async () => {
  const r = await t.call('POST', '/api/jobs', { token: tpo, raw: JSON.stringify({ title: 'x'.repeat(300 * 1024) }) });
  assert.equal(r.status, 413, `expected 413, got ${r.status}`);
});

test('O5 Expired sessions must be rejected (session lifetime)', async () => {
  const auth = require('../src/auth');
  const token = await t.login('rec1');
  const session = auth.getSession(token);
  assert.ok(session, 'session should exist right after login');
  session.expiresAt = Date.now() - 1000; // simulate the session lifetime elapsing
  const r = await t.call('GET', '/api/me', { token });
  assert.equal(r.status, 401, `expired session still accepted (status ${r.status})`);
});

// Keep LAST: it intentionally triggers lockout for the stud3 account.
test('O4 Repeated failed logins must be throttled (429)', async () => {
  const codes = [];
  for (let i = 0; i < 10; i++) {
    const r = await t.call('POST', '/api/auth/login', { body: { username: 'stud3', password: 'bad' + i } });
    codes.push(r.status);
  }
  assert.ok(codes.includes(429), `no throttling observed; statuses: ${codes.join(',')}`);
});
