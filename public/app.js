'use strict';
// All dynamic content is written with textContent (never innerHTML) to avoid XSS.
const $ = (id) => document.getElementById(id);
let token = null;
let me = null;

async function api(method, url, body) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* plain text */ }
  return { status: r.status, json, text };
}
function out(r) {
  $('out').textContent = 'HTTP ' + r.status + '\n' + (r.json ? JSON.stringify(r.json, null, 2) : r.text);
}
function applyRole() {
  document.querySelectorAll('[data-roles]').forEach((el) => {
    el.hidden = !el.dataset.roles.split(',').includes(me.role);
  });
  if (me.role === 'student') { $('es').value = me.studentId; $('es').readOnly = true; }
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await api('POST', '/api/auth/login', { username: $('u').value, password: $('p').value });
  if (r.status !== 200) { alert(r.json && r.json.error ? r.json.error : 'Login failed'); return; }
  token = r.json.token;
  me = (await api('GET', '/api/me')).json;
  $('who').textContent = me.username + ' (' + me.role + ')';
  $('logout').hidden = false; $('loginCard').hidden = true; $('app').hidden = false;
  applyRole(); loadJobs(); if (me.role === 'student') loadOffers();
});
$('logout').addEventListener('click', () => location.reload());

async function loadJobs() {
  const r = await api('GET', '/api/jobs');
  const tb = $('jobs').querySelector('tbody'); tb.replaceChildren();
  (r.json || []).forEach((j) => {
    const tr = document.createElement('tr');
    [j.id, j.title, j.company, j.min_cgpa, j.max_backlogs, j.branches].forEach((v) => {
      const td = document.createElement('td'); td.textContent = v; tr.appendChild(td);
    });
    tb.appendChild(tr);
  });
}
$('loadJobs').addEventListener('click', loadJobs);

$('jobForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await api('POST', '/api/jobs', {
    title: $('jt').value, company: $('jc').value, minCgpa: Number($('jm').value),
    maxBacklogs: Number($('jb').value), branches: $('jbr').value,
  });
  out(r); loadJobs();
});
$('searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  out(await api('GET', '/api/students/search?branch=' + encodeURIComponent($('sb').value)));
});
$('eligForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  out(await api('GET', '/api/students/' + encodeURIComponent($('es').value) + '/jobs/' + encodeURIComponent($('ej').value) + '/eligibility'));
});
$('offerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  out(await api('POST', '/api/offers', { studentId: Number($('os').value), jobId: Number($('oj').value) }));
});

async function loadOffers() {
  const r = await api('GET', '/api/offers/mine');
  const ul = $('offers'); ul.replaceChildren();
  if (!r.json || !r.json.length) { const li = document.createElement('li'); li.textContent = 'No offers yet.'; ul.appendChild(li); return; }
  r.json.forEach((o) => {
    const li = document.createElement('li');
    li.textContent = 'Job ' + o.job_id + ' - ';
    const b = document.createElement('button'); b.textContent = 'View letter';
    b.addEventListener('click', async () => out(await api('GET', '/api/offers/files/' + encodeURIComponent(o.filename))));
    li.appendChild(b); ul.appendChild(li);
  });
}
$('loadOffers').addEventListener('click', loadOffers);
