const categories = ['Electrical', 'Plumbing', 'Classroom', 'Sanitation', 'Safety', 'General Facilities', 'Other'];
const statuses = ['Submitted', 'Assigned', 'In Progress', 'Resolved'];
const priorities = ['Low', 'Normal', 'High', 'Urgent'];
const roles = ['reporter', 'faculty', 'staff', 'maintenance', 'admin'];
const sessionCookie = 'campusfix_session';
const sessionSeconds = 12 * 60 * 60;
const maxPhotoSize = 5 * 1024 * 1024;
export const maxRequestSize = maxPhotoSize + 32 * 1024;

const reportQuery = `
  SELECT r.*, reporter.name AS reporter_name, assignee.name AS assignee_name
  FROM reports r
  JOIN users reporter ON reporter.id = r.reporter_id
  LEFT JOIN users assignee ON assignee.id = r.assignee_id
`;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new HttpError(status, message);
}

function statement(db, sql, ...values) {
  const prepared = db.prepare(sql);
  return values.length ? prepared.bind(...values) : prepared;
}

async function all(db, sql, ...values) {
  return (await statement(db, sql, ...values).all()).results;
}

function json(value, status = 200, headers = {}) {
  return Response.json(value, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}

function userView(row) {
  if (!row) return null;
  const { id, name, email, role, active, demo } = row;
  return { id, name, email, role, active: Boolean(active), demo: Boolean(demo) };
}

function reportView(row) {
  const { id, title, category, location, description, status, priority, resolution } = row;
  return {
    id, title, category, location, description, status, priority, resolution,
    reporterId: row.reporter_id, reporterName: row.reporter_name,
    assigneeId: row.assignee_id, assigneeName: row.assignee_name,
    createdAt: row.created_at, updatedAt: row.updated_at, resolvedAt: row.resolved_at,
    photoUrl: row.photo_type ? `./api/reports/${id}/photo` : null,
  };
}

function trim(value, label, max, min = 1) {
  if (typeof value !== 'string') fail(400, `Enter ${label}.`);
  const text = value.trim();
  if (text.length < min) fail(400, `Enter ${label} with at least ${min} character${min === 1 ? '' : 's'}.`);
  if (text.length > max) fail(400, `${label} must be ${max} characters or fewer.`);
  return text;
}

function choose(value, options, label) {
  if (!options.includes(value)) fail(400, `Choose a valid ${label}.`);
  return value;
}

function emailAddress(raw) {
  const email = trim(raw, 'email address', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address.');
  return email;
}

async function readBody(request, limit) {
  const declaredSize = Number(request.headers.get('Content-Length'));
  if (declaredSize > limit) fail(413, 'The request is too large.');
  if (!request.body) return request;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      fail(413, 'The request is too large.');
    }
    chunks.push(value);
  }
  return new Response(new Blob(chunks), { headers: { 'Content-Type': request.headers.get('Content-Type') || '' } });
}

async function readJson(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) {
    fail(415, 'Send the data as JSON.');
  }
  const body = await readBody(request, 16 * 1024);
  const data = await body.json().catch(() => null);
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'The request data is invalid.');
  return data;
}

const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
const digest = async text => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));

async function hashPassword(password, salt = hex(crypto.getRandomValues(new Uint8Array(16)))) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const hash = await crypto.subtle.deriveBits({
    name: 'PBKDF2', salt: encoder.encode(salt), iterations: 100_000, hash: 'SHA-256',
  }, key, 256);
  return `${salt}:${hex(hash)}`;
}

function validatePassword(value) {
  if (typeof value !== 'string' || value.length < 12 || value.length > 128) {
    fail(400, 'Use a password between 12 and 128 characters.');
  }
  return value;
}

function sameHash(left, right) {
  let diff = left.length ^ right.length;
  for (let index = 0; index < left.length; index++) diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return diff === 0;
}

function cookie(request, token, age) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;
}

async function currentSession(request, db) {
  const value = request.headers.get('Cookie')?.match(/(?:^|;\s*)campusfix_session=([a-f0-9]{64})(?=;|$)/)?.[1];
  if (!value) return {};
  const tokenHash = await digest(value);
  const user = await statement(db, `
    SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1 AND u.auth_version = s.auth_version
  `, tokenHash, Date.now()).first();
  return { tokenHash, user };
}

async function signIn(request, db, user, previousToken) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  const old = previousToken || '';
  await db.batch([
    statement(db, 'DELETE FROM sessions WHERE expires_at <= ? OR token_hash = ?', now, old),
    statement(db, 'INSERT INTO sessions VALUES (?, ?, ?, ?)', await digest(token), user.id, user.auth_version, now + sessionSeconds * 1000),
  ]);
  return json({ user: userView(user) }, 200, { 'Set-Cookie': cookie(request, token, sessionSeconds) });
}

async function passwordLogin(request, env, previousToken) {
  const { DB: db, DEMO_MODE, CAMPUS_ADMIN_EMAIL, CAMPUS_ADMIN_NAME, CAMPUS_ADMIN_PASSWORD } = env;
  const data = await readJson(request);
  const email = emailAddress(data.email);
  const password = data.password;
  if (typeof password !== 'string' || !password.length || password.length > 128) fail(401, 'Email or password is incorrect.');
  const now = Date.now();
  const [, limit] = await db.batch([
    statement(db, 'DELETE FROM login_attempts WHERE expires_at <= ?', now),
    statement(db, `
      INSERT INTO login_attempts (email, attempts, expires_at) VALUES (?, 1, ?)
      ON CONFLICT (email) DO UPDATE SET attempts = attempts + 1 WHERE attempts < 9
      RETURNING attempts
    `, email, now + 10 * 60 * 1000),
  ]);
  if (!limit.results.length || limit.results[0].attempts > 8) {
    fail(429, 'Too many sign-in attempts. Try again in 10 minutes.');
  }
  const findAccount = () => statement(db, 'SELECT * FROM users WHERE email = ? AND active = 1', email).first();
  let user = await findAccount();
  if (!user && DEMO_MODE === 'off' && email === CAMPUS_ADMIN_EMAIL?.trim().toLowerCase() &&
      CAMPUS_ADMIN_PASSWORD && sameHash(password, CAMPUS_ADMIN_PASSWORD)) {
    await createInitialAdmin(db, { name: CAMPUS_ADMIN_NAME || 'Campus Administrator', email, password });
    user = await findAccount();
  }
  const expected = user?.password_hash || `${'0'.repeat(32)}:${'0'.repeat(64)}`;
  const candidate = await hashPassword(password, expected.split(':')[0]);
  if (!sameHash(candidate, expected) || !user?.password_hash) fail(401, 'Email or password is incorrect.');
  await statement(db, 'DELETE FROM login_attempts WHERE email = ?', email).run();
  return signIn(request, db, user, previousToken);
}

export async function createInitialAdmin(db, { name, email, password }) {
  const address = emailAddress(email);
  const adminName = trim(name, 'administrator name', 80);
  const hashed = await hashPassword(validatePassword(password));
  await statement(db, `
    INSERT INTO users (id, name, email, password_hash, role)
    SELECT ?, ?, ?, ?, 'admin'
    WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin' AND demo = 0)
  `, crypto.randomUUID(), adminName, address, hashed).run();
}

const demoAccounts = [
  ['demo-reporter', 'Alex Reyes', 'student@example.test', 'reporter'],
  ['demo-maintenance', 'Jamie Cruz', 'maintenance@example.test', 'maintenance'],
  ['demo-admin', 'Sam Rivera', 'admin@example.test', 'admin'],
  ['demo-technician', 'Dani Flores', 'technician@example.test', 'maintenance'],
  ['demo-faculty', 'Taylor Santos', 'faculty@example.test', 'faculty'],
  ['demo-staff', 'Casey de Leon', 'staff@example.test', 'staff'],
];

const demoReports = [
  ['1008', 'Flickering lights in Room 204', 'Electrical', 'Academic Building · Room 204', 'The ceiling lights near the board flicker during class.', 'Submitted', 'Normal', 'demo-reporter', null],
  ['1007', 'Water leaking under the sink', 'Plumbing', 'Main Building · Ground Floor', 'Water is leaking from the pipe beneath the handwashing sink.', 'In Progress', 'High', 'demo-reporter', 'demo-maintenance'],
  ['1006', 'Broken handle on classroom door', 'Classroom', 'Academic Building · Room 103', 'The inside handle is loose and sometimes falls off when used.', 'Assigned', 'Normal', 'demo-faculty', 'demo-maintenance'],
  ['1005', 'Clogged drain near the canteen', 'Sanitation', 'Canteen · East Entrance', 'Water collects near the drain in front of the side entrance.', 'Resolved', 'Normal', 'demo-staff', 'demo-technician', 'Cleared the drain and checked that water flows normally.'],
  ['1004', 'Loose handrail on north stairwell', 'Safety', 'Main Building · North Stairwell', 'The handrail moves when held near the second-floor landing.', 'Assigned', 'Urgent', 'demo-reporter', 'demo-maintenance'],
  ['1003', 'Projector does not turn on', 'Classroom', 'Academic Building · Room 305', 'The projector power indicator stays off when switched on.', 'Resolved', 'High', 'demo-reporter', 'demo-maintenance', 'Replaced the damaged power cable and tested the projector.'],
  ['1002', 'Damaged bench by the courtyard', 'General Facilities', 'Courtyard · Covered Walkway', 'One seating plank is cracked and bends when sat on.', 'Submitted', 'Low', 'demo-staff', null],
  ['1001', 'Leaking faucet near the library', 'Plumbing', 'Library · Ground Floor', 'The faucet continues dripping after it is turned off.', 'Resolved', 'Low', 'demo-faculty', 'demo-technician', 'Replaced the worn valve and checked for leaks.'],
];

async function ensureDemo(db) {
  if (await statement(db, "SELECT id FROM users WHERE id = 'demo-admin'").first()) return;
  const inserts = demoAccounts.map(account => statement(db,
    'INSERT OR IGNORE INTO users (id, name, email, role, demo) VALUES (?, ?, ?, ?, 1)', ...account));
  const names = Object.fromEntries(demoAccounts.map(([id, name]) => [id, name]));
  const now = Date.now();

  demoReports.forEach(([number, title, category, location, description, status, priority, reporter, assignee, resolution], index) => {
    const id = `FAC-${number}`;
    const base = now - (index + 1) * 24 * 60 * 60 * 1000;
    const history = [[reporter, 'Submitted the report.']];
    if (assignee) history.push(['demo-admin', `Assigned to ${names[assignee]}.`]);
    if (statuses.indexOf(status) >= 2) history.push([assignee, 'Changed status to In Progress.']);
    if (resolution) history.push([assignee, `Marked as resolved. ${resolution}`]);
    const timeAt = i => new Date(base + i * 90 * 60 * 1000).toISOString();
    const updated = timeAt(history.length - 1);
    inserts.push(statement(db, `
      INSERT OR IGNORE INTO reports (id, title, category, location, description, status, priority,
        reporter_id, assignee_id, created_at, updated_at, resolved_at, resolution, version)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, id, title, category, location, description, status, priority, reporter, assignee,
    timeAt(0), updated, resolution ? updated : null, resolution || null, history.length - 1));
    history.forEach(([actor, message], i) => {
      inserts.push(statement(db, 'INSERT OR IGNORE INTO history VALUES (?, ?, ?, ?, ?, ?, ?)',
        `${id}-${i}`, id, actor, names[actor], message, timeAt(i), i));
    });
  });
  await db.batch(inserts);
}

function canReport(user) {
  return ['reporter', 'faculty', 'staff'].includes(user.role);
}

async function getReport(db, id, user) {
  const row = await statement(db, `${reportQuery} WHERE r.id = ?`, id).first();
  if (!row || (user.role !== 'admin' && (
    user.role === 'maintenance' ? row.assignee_id !== user.id : row.reporter_id !== user.id
  ))) fail(404, 'Report not found.');
  return row;
}

async function listReports(db, user) {
  if (user.role === 'admin') return all(db, `${reportQuery} ORDER BY r.created_at DESC, r.id DESC`);
  const key = user.role === 'maintenance' ? 'assignee_id' : 'reporter_id';
  return all(db, `${reportQuery} WHERE r.${key} = ? ORDER BY r.created_at DESC, r.id DESC`, user.id);
}

async function reportDetail(db, row, user) {
  const [history, technicians] = await Promise.all([
    all(db, `
      SELECT id, actor_name AS actorName, message, created_at AS createdAt
      FROM history WHERE report_id = ? AND sequence <= ? ORDER BY sequence DESC
    `, row.id, row.version),
    user.role === 'admin' && row.status !== 'Resolved'
      ? all(db, "SELECT id, name, email, role, active, demo FROM users WHERE role = 'maintenance' AND active = 1 ORDER BY name")
      : [],
  ]);
  return { report: reportView(row), history, technicians: technicians.map(userView) };
}

async function photoType(file) {
  if (file.size > maxPhotoSize) fail(413, 'Choose a photo of 5 MB or less.');
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (hex(bytes.slice(0, 8)) === '89504e470d0a1a0a' && hex(bytes.slice(12, 16)) === '49484452') return 'image/png';
  if (hex(bytes.slice(0, 3)) === 'ffd8ff') return 'image/jpeg';
  if (hex(bytes.slice(0, 4)) === '52494646' && hex(bytes.slice(8, 12)) === '57454250') return 'image/webp';
  fail(400, 'Choose a valid JPEG, PNG, or WebP photo.');
}

async function submitReport(request, { DB: db, BUCKET: bucket }, user) {
  if (!canReport(user) && user.role !== 'admin') fail(403, 'This account cannot submit reports.');
  if (!request.headers.get('Content-Type')?.startsWith('multipart/form-data')) fail(415, 'Send the report as form data.');
  const body = await readBody(request, maxRequestSize);
  const form = await body.formData().catch(() => null);
  if (!form) fail(400, 'The report form is invalid.');
  const title = trim(form.get('title'), 'issue title', 100);
  const category = choose(form.get('category'), categories, 'category');
  const location = trim(form.get('location'), 'campus location', 160);
  const description = trim(form.get('description'), 'description', 2000);
  const photo = form.get('photo');
  if (typeof photo === 'string') fail(400, 'Choose a photo file.');
  const mime = photo && (photo.size || photo.name) ? await photoType(photo) : null;
  const id = `FAC-${hex(crypto.getRandomValues(new Uint8Array(6))).toUpperCase()}`;
  const now = new Date().toISOString();
  if (mime) await bucket.put(id, await photo.arrayBuffer());
  try {
    await db.batch([
      statement(db, `
        INSERT INTO reports (id, title, category, location, description, status, priority, reporter_id,
          created_at, updated_at, photo_type)
        VALUES (?, ?, ?, ?, ?, 'Submitted', 'Normal', ?, ?, ?, ?)
      `, id, title, category, location, description, user.id, now, now, mime),
      statement(db, 'INSERT INTO history VALUES (?, ?, ?, ?, ?, ?, 0)',
        crypto.randomUUID(), id, user.id, user.name, 'Submitted the report.', now),
    ]);
  } catch (error) {
    if (mime) {
      const committed = await statement(db, 'SELECT id FROM reports WHERE id = ?', id).first();
      if (!committed) await bucket.delete(id);
    }
    throw error;
  }
  return json({ report: reportView(await getReport(db, id, user)) }, 201);
}

async function updateReport(request, db, row, user) {
  if (!['admin', 'maintenance'].includes(user.role)) fail(403, 'Only facilities staff can update reports.');
  if (row.status === 'Resolved') fail(409, 'Resolved reports are read-only.');
  const data = await readJson(request);
  const admin = user.role === 'admin';
  if (!admin && ('priority' in data || 'assigneeId' in data)) fail(403, 'Only administrators can set priority or assign work.');
  if ('resolution' in data && data.status !== 'Resolved') fail(400, 'Set the status to Resolved to record a resolution.');

  let status = row.status;
  let assigneeId = row.assignee_id;
  const messages = [];
  if ('assigneeId' in data && data.assigneeId !== assigneeId) {
    assigneeId = data.assigneeId;
    if (assigneeId === null) {
      status = 'Submitted';
      messages.push('Cleared the assignment and returned the report to Submitted.');
    } else {
      const technician = await statement(db,
        "SELECT name FROM users WHERE id = ? AND active = 1 AND role = 'maintenance'",
        trim(assigneeId, 'assignee', 60)).first();
      if (!technician) fail(400, 'Choose an active maintenance technician.');
      status = 'Assigned';
      messages.push(`Assigned to ${technician.name}.`);
    }
  }
  if ('status' in data && data.status !== row.status && data.status !== status) {
    const next = status === 'Assigned' ? 'In Progress' : status === 'In Progress' ? 'Resolved' : null;
    if (!next || next !== data.status) fail(400, 'Choose the next status in the report workflow.');
    status = next;
    messages.push(`Changed status to ${status}.`);
  }
  const priority = 'priority' in data ? choose(data.priority, priorities, 'priority') : row.priority;
  if (priority !== row.priority) messages.push(`Set priority to ${priority}.`);
  const resolution = status === 'Resolved' ? trim(data.resolution, 'resolution details', 2000) : null;
  if (resolution) messages.push(resolution);
  if ('note' in data && data.note !== '') messages.push(trim(data.note, 'update note', 2000));
  if (!messages.length) fail(400, 'Make a change or add an update note first.');

  const now = new Date().toISOString();
  const eventId = crypto.randomUUID();
  const [result] = await db.batch([
    statement(db, `
      UPDATE reports SET status = ?, priority = ?, assignee_id = ?, updated_at = ?, resolved_at = ?,
        resolution = ?, version = version + 1, last_change = ?
      WHERE id = ? AND version = ? AND (? IS NULL OR EXISTS (
        SELECT 1 FROM users WHERE id = ? AND role = 'maintenance' AND active = 1
      ))
    `, status, priority, assigneeId, now, resolution ? now : null, resolution,
    eventId, row.id, row.version, assigneeId, assigneeId),
    statement(db, `
      INSERT INTO history (id, report_id, actor_id, actor_name, message, created_at, sequence)
      SELECT ?, id, ?, ?, ?, ?, version FROM reports WHERE id = ? AND last_change = ?
    `, eventId, user.id, user.name, messages.join('\n'), now, row.id, eventId),
  ]);
  if (!result.meta.changes) fail(409, 'This report changed. Reload the report and try again.');
  return json(await reportDetail(db, await getReport(db, row.id, user), user));
}

function adminOnly(user) {
  if (user.role !== 'admin') fail(403, 'Only administrators can access this page.');
}

async function editUser(request, db, actingUser, id) {
  const data = await readJson(request);
  const current = id ? await statement(db, 'SELECT * FROM users WHERE id = ?', id).first() : null;
  if (id && !current) fail(404, 'Account not found.');
  if (current?.demo) fail(409, 'Demo accounts are fixed. Create another account to test account management.');
  const name = 'name' in data || !id ? trim(data.name, 'full name', 80) : current.name;
  const email = 'email' in data || !id ? emailAddress(data.email) : current.email;
  const role = 'role' in data || !id ? choose(data.role, roles, 'role') : current.role;
  if (demoAccounts.some(account => account[2] === email)) fail(409, 'That email is reserved for a demo account.');
  if ('active' in data && typeof data.active !== 'boolean') fail(400, 'Set account status to active or inactive.');
  const active = 'active' in data ? Number(data.active) : current?.active ?? 1;
  if (actingUser.id === id && (!active || role !== 'admin')) fail(400, 'Keep your own administrator account active.');
  const hash = 'password' in data || !id ? await hashPassword(validatePassword(data.password)) : current.password_hash;
  const duplicate = await statement(db, 'SELECT id FROM users WHERE email = ?', email).first();
  if (duplicate && duplicate.id !== id) fail(409, 'An account already uses that email address.');

  const targetId = id || crypto.randomUUID();
  try {
    if (id) {
      const authChanged = Number(current.password_hash !== hash || current.role !== role ||
        current.email !== email || current.active !== active);
      const result = await statement(db, `
        UPDATE users SET name = ?, email = ?, role = ?, active = ?, password_hash = ?,
          auth_version = auth_version + ?
        WHERE id = ? AND auth_version = ? AND name = ? AND (? = 1 OR NOT EXISTS (
          SELECT 1 FROM reports WHERE assignee_id = ? AND status != 'Resolved'
        ))
      `, name, email, role, active, hash, authChanged, id, current.auth_version, current.name,
      Number(role === 'maintenance' && active === 1), id).run();
      if (!result.meta.changes) {
        if (await statement(db, "SELECT id FROM reports WHERE assignee_id = ? AND status != 'Resolved'", id).first()) {
          fail(409, 'Reassign this technician’s open reports before changing their access.');
        }
        fail(409, 'This account changed. Reload it and try again.');
      }
    } else {
      await statement(db, 'INSERT INTO users (id, name, email, role, active, password_hash) VALUES (?, ?, ?, ?, ?, ?)',
        targetId, name, email, role, active, hash).run();
    }
  } catch (error) {
    if (String(error).includes('UNIQUE constraint failed: users.email')) fail(409, 'An account already uses that email address.');
    throw error;
  }
  return json({ user: userView(await statement(db, 'SELECT * FROM users WHERE id = ?', targetId).first()) }, id ? 200 : 201);
}

function exportReports(reports) {
  const cell = value => {
    let text = String(value ?? '');
    if (/^[\s]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const rows = [['Report ID', 'Title', 'Category', 'Location', 'Description', 'Status', 'Priority',
    'Reported by', 'Assigned to', 'Submitted', 'Last update', 'Resolved', 'Resolution']];
  for (const row of reports) {
    rows.push([row.id, row.title, row.category, row.location, row.description, row.status, row.priority,
      row.reporter_name, row.assignee_name, row.created_at, row.updated_at, row.resolved_at, row.resolution]);
  }
  return new Response('\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="campusfix-reports.csv"',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function handleApi(request, env) {
  try {
    const { DB: db, BUCKET: bucket } = env;
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/$/, '');
    const method = request.method;
    const origin = request.headers.get('Origin');
    if (method !== 'GET' && (
      request.headers.get('Sec-Fetch-Site') === 'cross-site' || (origin && origin !== url.origin)
    )) fail(403, 'Open CampusFix directly before submitting changes.');

    const demoEnabled = env.DEMO_MODE !== 'off';
    const { user, tokenHash } = await currentSession(request, db);
    if (path === '/api/bootstrap' && method === 'GET') {
      const activeUser = demoEnabled || !user?.demo ? user : null;
      return json({ user: userView(activeUser), categories, statuses, priorities, demoEnabled });
    }
    if (path === '/api/login' && method === 'POST') return await passwordLogin(request, env, tokenHash);
    if (path === '/api/demo' && method === 'POST' && demoEnabled) {
      const { role } = await readJson(request);
      choose(role, ['reporter', 'maintenance', 'admin'], 'demo role');
      await ensureDemo(db);
      const account = await statement(db, 'SELECT * FROM users WHERE id = ?', `demo-${role}`).first();
      return await signIn(request, db, account, tokenHash);
    }
    const expectedUser = request.headers.get('X-CampusFix-User');
    if (user && expectedUser && expectedUser !== user.id) {
      return json({ error: 'The signed-in account changed. Your workspace will reload.', code: 'session_changed' }, 409);
    }
    if (path === '/api/logout' && method === 'POST') {
      if (tokenHash) await statement(db, 'DELETE FROM sessions WHERE token_hash = ?', tokenHash).run();
      return json({ ok: true }, 200, { 'Set-Cookie': cookie(request, '', 0) });
    }
    if (!user || (!demoEnabled && user.demo)) fail(401, 'Sign in to continue.');

    if (path === '/api/reports') {
      if (method === 'GET') return json({ reports: (await listReports(db, user)).map(reportView) });
      if (method === 'POST') return await submitReport(request, env, user);
    }
    if (path === '/api/reports/export' && method === 'GET') {
      adminOnly(user);
      return exportReports(await listReports(db, user));
    }
    const reportMatch = path.match(/^\/api\/reports\/(FAC-[A-F0-9]{4,12})(\/photo)?$/);
    if (reportMatch) {
      const [, id, photo] = reportMatch;
      const row = await getReport(db, id, user);
      if (photo && method === 'GET') {
        if (!row.photo_type) fail(404, 'This report has no photo.');
        const file = await bucket.get(id);
        if (!file) fail(404, 'This report has no photo.');
        return new Response(file.body, { headers: {
          'Content-Type': row.photo_type,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        } });
      }
      if (!photo && method === 'GET') return json(await reportDetail(db, row, user));
      if (!photo && method === 'PATCH') return await updateReport(request, db, row, user);
    }
    if (path === '/api/users') {
      adminOnly(user);
      if (method === 'GET') {
        const rows = await all(db, 'SELECT id, name, email, role, active, demo FROM users ORDER BY name, email');
        return json({ users: rows.map(userView) });
      }
      if (method === 'POST') return await editUser(request, db, user);
    }
    const accountMatch = path.match(/^\/api\/users\/([a-z0-9-]{1,60})$/);
    if (accountMatch && method === 'PATCH') {
      adminOnly(user);
      return await editUser(request, db, user, accountMatch[1]);
    }
    fail(404, 'Page not found.');
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error(error.name, error.message);
    return json({ error: 'CampusFix could not complete the request. Try again.' }, 500);
  }
}
