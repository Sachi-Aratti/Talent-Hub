'use strict';
// Functional / regression tests: must PASS before AND after security corrections.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helpers');

let t, tpo, rec, s1, s2;
before(async () => {
  t = await boot();
  [tpo, rec, s1, s2] = await Promise.all(['tpo1', 'rec1', 'stud1', 'stud2'].map((u) => t.login(u)));
});
after(() => t.close());

test('F1 login succeeds with valid credentials and fails with invalid ones', async () => {
  assert.ok(s1, 'token issued');
  const bad = await t.call('POST', '/api/auth/login', { body: { username: 'stud1', password: 'wrong' } });
  assert.equal(bad.status, 401);
});

test('F2 authenticated user can list jobs; anonymous cannot', async () => {
  const ok = await t.call('GET', '/api/jobs', { token: s1 });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.length, 2);
  assert.equal((await t.call('GET', '/api/jobs')).status, 401);
});

test('F3 student checks OWN eligibility - eligible case', async () => {
  const r = await t.call('GET', '/api/students/1/jobs/1/eligibility', { token: s1 });
  assert.equal(r.status, 200);
  assert.equal(r.json.eligible, true);
});

test('F4 student checks OWN eligibility - ineligible case returns reasons', async () => {
  const r = await t.call('GET', '/api/students/1/jobs/2/eligibility', { token: s1 });
  assert.equal(r.status, 200);
  assert.equal(r.json.eligible, false);
  assert.ok(r.json.reasons.includes('Branch not eligible'));
});

test('F5 TPO can create a job; recruiter can create a job', async () => {
  const body = { title: 'QA Engineer', company: 'Test Co', minCgpa: 6, maxBacklogs: 2, branches: 'CSE' };
  assert.equal((await t.call('POST', '/api/jobs', { token: tpo, body })).status, 201);
  assert.equal((await t.call('POST', '/api/jobs', { token: rec, body })).status, 201);
});

test('F6 TPO can search students by branch', async () => {
  const r = await t.call('GET', '/api/students/search?branch=CSE', { token: tpo });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.map((s) => s.name).sort(), ['Aarav Kulkarni', 'Rohan Naik']);
});

test('F7 recruiter can search students by branch', async () => {
  const r = await t.call('GET', '/api/students/search?branch=ECE', { token: rec });
  assert.equal(r.status, 200);
  assert.equal(r.json.length, 1);
});

test('F8 offer lifecycle: TPO issues, student lists and downloads own offer', async () => {
  const issue = await t.call('POST', '/api/offers', { token: tpo, body: { studentId: 1, jobId: 1 } });
  assert.equal(issue.status, 201);
  const mine = await t.call('GET', '/api/offers/mine', { token: s1 });
  assert.equal(mine.status, 200);
  assert.equal(mine.json.length, 1);
  const dl = await t.call('GET', `/api/offers/files/${encodeURIComponent(mine.json[0].filename)}`, { token: s1 });
  assert.equal(dl.status, 200);
  assert.match(dl.text, /Aarav Kulkarni/);
});

test('F9 ineligible student cannot be issued an offer; duplicates rejected', async () => {
  assert.equal((await t.call('POST', '/api/offers', { token: tpo, body: { studentId: 3, jobId: 1 } })).status, 422);
  assert.equal((await t.call('POST', '/api/offers', { token: tpo, body: { studentId: 1, jobId: 1 } })).status, 409);
});

test('F10 student cannot issue offers', async () => {
  assert.equal((await t.call('POST', '/api/offers', { token: s2, body: { studentId: 2, jobId: 2 } })).status, 403);
});

test('F11 web UI is served at / and static assets load; unknown paths still 404', async () => {
  const page = await t.call('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.text, /TalentHub/);
  assert.equal((await t.call('GET', '/app.js')).status, 200);
  assert.equal((await t.call('GET', '/style.css')).status, 200);
  assert.equal((await t.call('GET', '/../package.json')).status, 404);
});
