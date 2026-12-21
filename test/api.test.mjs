import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInitialAdmin, handleApi } from '../server/api.mjs';
import { openStore } from '../server/store.mjs';

const base = 'http://127.0.0.1:8080';
const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/hZsAAAAASUVORK5CYII=', 'base64');
const validReport = {
  title: '=Sample maintenance request',
  category: 'Electrical',
  location: 'Academic Building, Room 204',
  description: 'The ceiling fixture flickers when switched on.',
};

async function setup(t, settings = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'campusfix-test-'));
  const store = openStore(directory, migrations);
  t.after(async () => {
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const env = { ...store, ...settings };

  function client() {
    let cookie;
    async function call(path, method = 'GET', body, extra = {}) {
      const headers = new Headers(extra);
      if (cookie) headers.set('Cookie', cookie);
      if (body && !(body instanceof FormData)) {
        headers.set('Content-Type', 'application/json');
        body = JSON.stringify(body);
      }
      const response = await handleApi(new Request(base + '/api/' + path, { method, body, headers }), env);
      const setCookie = response.headers.get('Set-Cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return response;
    }
    async function demo(role) {
      const result = await call('demo', 'POST', { role });
      assert.equal(result.status, 200);
      return (await result.json()).user;
    }
    return { call, demo };
  }
  return { client, directory, store };
}

function reportForm(values = validReport, file) {
  const form = new FormData();
  Object.entries(values).forEach(([key, value]) => form.set(key, value));
  if (file) form.set('photo', file, 'campus.png');
  return form;
}

test('report, protect, assign, update, resolve and export a facility issue', async t => {
  const { client, directory } = await setup(t);
  const student = client();
  const technician = client();
  const administrator = client();
  assert.equal((await student.call('reports')).status, 401);
  await student.demo('reporter');
  const tech = await technician.demo('maintenance');
  await administrator.demo('admin');
  const submit = await student.call('reports', 'POST', reportForm(validReport, new Blob([png], { type: 'image/png' })));
  assert.equal(submit.status, 201);
  const { report } = await submit.json();
  assert.equal(report.status, 'Submitted');
  const adminReports = await (await administrator.call('reports', 'GET')).json();
  assert.equal(adminReports.reports[0].id, report.id);
  assert.equal(adminReports.reports[0].assigneeId, null);
  const maintenanceBeforeAssignment = await (await technician.call('reports')).json();
  assert.ok(!maintenanceBeforeAssignment.reports.some(entry => entry.id === report.id));
  assert.equal((await student.call('reports/FAC-1005')).status, 404);
  assert.equal((await technician.call('reports/' + report.id)).status, 404);
  assert.equal((await technician.call('reports/' + report.id + '/photo')).status, 404);
  assert.equal((await student.call('users')).status, 403);
  assert.equal((await student.call('reports/export')).status, 403);
  assert.equal((await student.call('reports/' + report.id, 'PATCH', { assigneeId: tech.id })).status, 403);
  const studentDetails = await (await student.call('reports/' + report.id)).json();
  assert.deepEqual(studentDetails.technicians, []);
  assert.equal(studentDetails.history.length, 1);

  const idPath = 'reports/' + report.id;
  const staleRequest = await administrator.call(idPath, 'PATCH', { assigneeId: tech.id }, {
    'X-CampusFix-User': studentDetails.report.reporterId,
  });
  assert.equal(staleRequest.status, 409);
  assert.equal((await staleRequest.json()).code, 'session_changed');
  assert.equal((await administrator.call('logout', 'POST', undefined, {
    'X-CampusFix-User': studentDetails.report.reporterId,
  })).status, 409);
  const beforeAssignment = await (await administrator.call(idPath)).json();
  assert.equal(beforeAssignment.report.status, 'Submitted');
  const assigned = await administrator.call(idPath, 'PATCH', { assigneeId: tech.id, priority: 'High' });
  assert.equal(assigned.status, 200);
  assert.equal((await assigned.json()).report.status, 'Assigned');
  const maintenanceAfterAssignment = await (await technician.call('reports')).json();
  assert.equal(maintenanceAfterAssignment.reports.find(entry => entry.id === report.id)?.status, 'Assigned');
  assert.equal((await technician.call(idPath, 'PATCH', { priority: 'Low' })).status, 403);
  assert.equal((await technician.call(idPath, 'PATCH', { status: 'Resolved', resolution: 'Fixed.' })).status, 400);
  const photo = await technician.call(idPath + '/photo');
  assert.equal(photo.headers.get('Content-Type'), 'image/png');
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), png);
  const started = await technician.call(idPath, 'PATCH', { status: 'In Progress', note: 'Checked the light switch.' });
  assert.equal(started.status, 200);
  assert.equal((await technician.call(idPath, 'PATCH', { status: 'Resolved' })).status, 400);
  const resolution = 'Replaced the faulty fixture and tested it.';
  const resolved = await technician.call(idPath, 'PATCH', { status: 'Resolved', resolution });
  assert.equal(resolved.status, 200);
  assert.equal((await technician.call(idPath, 'PATCH', { note: 'Extra note' })).status, 409);
  const updated = await (await student.call(idPath)).json();
  assert.equal(updated.report.status, 'Resolved');
  assert.equal(updated.report.resolution, resolution);
  assert.equal(updated.history.length, 4);
  assert.equal(updated.history[0].actorName, tech.name);
  assert.ok(new Date(updated.history[0].createdAt).valueOf());
  const csv = await administrator.call('reports/export');
  assert.match(csv.headers.get('Content-Type'), /^text\/csv/);
  assert.ok((await csv.text()).includes("'=Sample maintenance request"));

  const reopened = openStore(directory, migrations);
  try {
    const saved = reopened.DB.prepare('SELECT location, status FROM reports WHERE id = ?').bind(report.id).first();
    assert.equal(saved.location, validReport.location);
    assert.equal(saved.status, 'Resolved');
    assert.deepEqual((await reopened.BUCKET.get(report.id)).body, png);
  } finally {
    reopened.close();
  }
});

test('validates submissions and rejects cross-origin mutations', async t => {
  const { client } = await setup(t);
  const student = client();
  await student.demo('reporter');
  assert.equal((await student.call('reports', 'POST', reportForm({ ...validReport, location: '' }))).status, 400);
  assert.equal((await student.call('reports', 'POST', reportForm(validReport,
    new Blob(['<svg/>'], { type: 'image/png' })))).status, 400);
  assert.equal((await student.call('reports', 'POST', reportForm(validReport,
    new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/png' })))).status, 413);
  assert.equal((await student.call('reports', 'POST', reportForm(validReport), { Origin: 'https://outside.example' })).status, 403);
});

test('an admin can start and resolve work, and reassignment moves the technician queue', async t => {
  const { client } = await setup(t);
  const administrator = client();
  const technician = client();
  const admin = await administrator.demo('admin');
  const tech = await technician.demo('maintenance');
  const id = 'FAC-1006';
  const uri = 'reports/' + id;

  const before = await (await technician.call(uri)).json();
  assert.equal(before.report.status, 'Assigned');
  const reassigned = await administrator.call(uri, 'PATCH', { assigneeId: 'demo-technician' });
  assert.equal(reassigned.status, 200);
  assert.equal((await technician.call(uri)).status, 404);
  const redirected = await administrator.call(uri, 'PATCH', { assigneeId: tech.id });
  assert.equal(redirected.status, 200);
  const started = await administrator.call(uri, 'PATCH', { status: 'In Progress' });
  assert.equal(started.status, 200);
  const finished = await administrator.call(uri, 'PATCH', {
    status: 'Resolved',
    resolution: 'Replaced the faulty handle and checked that the door closes properly.',
  });
  assert.equal(finished.status, 200);
  const maintenanceDetails = await (await technician.call(uri)).json();
  assert.equal(maintenanceDetails.report.status, 'Resolved');
  assert.equal(maintenanceDetails.history[0].actorName, admin.name);
});

test('admin creates and deactivates an account, and revoked sessions stop working', async t => {
  const { client, store } = await setup(t, { DEMO_MODE: 'off' });
  const credentials = { email: 'administrator@example.test', password: 'Long-campus-admin-passphrase!' };
  await createInitialAdmin(store.DB, { name: 'Test Administrator', ...credentials });
  const administrator = client();
  assert.equal((await administrator.call('login', 'POST', credentials)).status, 200);
  const faculty = client();
  const person = { email: 'faculty-test@example.test', password: 'Long-faculty-passphrase!' };
  const create = await administrator.call('users', 'POST', { name: 'Test Faculty', role: 'faculty', ...person });
  assert.equal(create.status, 201);
  const { user } = await create.json();
  assert.equal((await faculty.call('login', 'POST', person)).status, 200);
  assert.equal((await faculty.call('reports', 'POST', reportForm())).status, 201);
  assert.equal((await faculty.call('users', 'POST', { name: 'Other', role: 'admin', ...person })).status, 403);
  assert.equal((await administrator.call('users/' + user.id, 'PATCH', { active: false })).status, 200);
  assert.equal((await faculty.call('reports')).status, 401);
  assert.equal((await faculty.call('login', 'POST', person)).status, 401);
});

test('Worker secrets can provision only the first administrator with demo mode off', async t => {
  const credentials = { email: 'first-admin@example.test', password: 'Initial-admin-passphrase!' };
  const settings = {
    CAMPUS_ADMIN_NAME: 'First Administrator',
    CAMPUS_ADMIN_EMAIL: credentials.email,
    CAMPUS_ADMIN_PASSWORD: credentials.password,
  };
  const demo = await setup(t, settings);
  assert.equal((await demo.client().call('login', 'POST', credentials)).status, 401);

  const { client, store } = await setup(t, { ...settings, DEMO_MODE: 'off' });
  const administrator = client();
  assert.equal((await administrator.call('login', 'POST', { ...credentials, password: 'Incorrect-password!' })).status, 401);
  const login = await administrator.call('login', 'POST', credentials);
  assert.equal(login.status, 200);
  assert.equal((await login.json()).user.role, 'admin');
  assert.equal((await administrator.call('users')).status, 200);

  const secondEmail = 'second-admin@example.test';
  const secondEnv = { ...store, ...settings, DEMO_MODE: 'off', CAMPUS_ADMIN_EMAIL: secondEmail };
  const rejected = await handleApi(new Request(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...credentials, email: secondEmail }),
  }), secondEnv);
  assert.equal(rejected.status, 401);
  assert.equal(store.DB.prepare("SELECT count(*) AS total FROM users WHERE role = 'admin'").first().total, 1);
});
