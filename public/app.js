'use strict';

const app = document.querySelector('#app');
const toast = document.querySelector('#toast');
const announcer = document.querySelector('#announcer');

const roles = {
  reporter: 'Student',
  faculty: 'Faculty',
  staff: 'Staff',
  maintenance: 'Maintenance',
  admin: 'Administrator',
};

const icons = {
  campus: '<path d="m3 10 9-6 9 6M4 20h16M6 12v5m6-5v5m6-5v5"/>',
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  list: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 9h6m-6 4h6m-6 4h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  analytics: '<path d="M4 3v17h17M8 15v2m4-6v6m4-9v9m4-13v13"/>',
  people: '<path d="M16 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-4m-2-10a4 4 0 0 1 0 7"/><circle cx="9.5" cy="7.5" r="3.5"/>',
  logout: '<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m6-13 5 5-5 5m-7-5h12"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4m-5 4h18"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  wrench: '<path d="M14.5 7.5a5 5 0 0 0-6.4 6.4L3.5 18.5a1.4 1.4 0 0 0 2 2l4.6-4.6a5 5 0 0 0 6.4-6.4l-3 3-2-2z"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  download: '<path d="M12 4v11m-4-4 4 4 4-4M4 17v3h16v-3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  activity: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  display: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v3m-4 0h8"/>',
};

const statusTone = {
  Submitted: 'warn',
  Assigned: 'purple',
  'In Progress': 'info',
  Resolved: 'green',
};

const priorityTone = { Low: 'neutral', Normal: 'info', High: 'warn', Urgent: 'danger' };
const state = {
  ready: false,
  user: null,
  categories: [],
  statuses: [],
  priorities: [],
  demoEnabled: false,
  page: '',
  users: [],
  request: 0,
};

const timeZone = 'Asia/Manila';
const dateOnly = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone });
const dateWithTime = new Intl.DateTimeFormat('en-PH', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone,
});
let photoPreviewUrl = null;
let toastTimer = null;
let sessionRequest = 0;
const sessionNotice = `campusfix.session-change:${new URL('./', location.href).pathname}`;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function icon(name, size = '') {
  return `<svg class="icon ${size ? 'icon-sm' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] ?? ''}</svg>`;
}

function formatDate(value, detailed = false) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '—' : (detailed ? dateWithTime : dateOnly).format(date);
}

function canReport() {
  return ['reporter', 'faculty', 'staff'].includes(state.user?.role);
}

function isAdmin() {
  return state.user?.role === 'admin';
}

function reportRoute(id) {
  return `#/reports/${encodeURIComponent(id)}`;
}

function statusBadge(status) {
  return `<span class="badge ${statusTone[status] ?? 'neutral'}">${escapeHtml(status)}</span>`;
}

function priorityBadge(priority) {
  return `<span class="badge ${priorityTone[priority] ?? 'neutral'}">${escapeHtml(priority)}</span>`;
}

function option(value, label = value, selected = '') {
  return `<option value="${escapeHtml(value)}"${String(value) === String(selected) ? ' selected' : ''}>${escapeHtml(label)}</option>`;
}

function sessionTheme() {
  try {
    const theme = localStorage.getItem('campusfix.theme');
    return ['light', 'dark', 'system'].includes(theme) ? theme : 'system';
  } catch {
    return 'system';
  }
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('campusfix.theme', theme);
  } catch {
    // The current page still receives the selected theme.
  }
}

function themeControl(label = 'Theme') {
  return `<label class="theme-field">
    <span class="sr-only">${label}</span>
    ${icon('display', true)}
    <select name="theme">
      ${option('system', 'System', sessionTheme())}
      ${option('light', 'Light', sessionTheme())}
      ${option('dark', 'Dark', sessionTheme())}
    </select>
  </label>`;
}

async function api(path, { method = 'GET', body } = {}) {
  const options = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (state.user && /^(?:logout|reports|users)(?:\/|$)/.test(path)) {
    options.headers['X-CampusFix-User'] = String(state.user.id);
  }
  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(`./api/${path}`, options);
  } catch {
    throw new Error('CampusFix could not reach the server. Check your connection and try again.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error(result?.error ?? 'CampusFix could not complete the request. Try again.');
    error.status = response.status;
    error.code = result?.code;
    throw error;
  }
  return result;
}

function notify(message, error = false) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.toggle('error', error);
  toast.hidden = false;
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 5200);
}

function brand() {
  return `<span class="brand-mark">${icon('campus')}</span>
    <span><span class="brand-name">CampusFix</span><span class="brand-context">PUP Biñan Campus</span></span>`;
}

function avatar(name) {
  const initials = String(name ?? '').trim().split(/\s+/).slice(0, 2)
    .map(part => Array.from(part)[0] ?? '').join('').toUpperCase();
  return `<span class="avatar" aria-hidden="true">${escapeHtml(initials || 'U')}</span>`;
}

function renderAuth() {
  document.title = 'Sign in | CampusFix';
  app.innerHTML = `<div class="auth-layout">
    <aside class="auth-aside" aria-label="About CampusFix">
      <div class="brand">${brand()}</div>
      <div class="auth-pitch">
        <h2>Campus Facility Reporting</h2>
        <p>Report facility concerns and follow them from submission through resolution.</p>
      </div>
      <footer>Polytechnic University of the Philippines · Biñan Campus</footer>
    </aside>
    <main id="main-content" class="auth-main" tabindex="-1">
      <div class="auth-inner">
        <div class="brand auth-brand-mobile">${brand()}</div>
        <header class="auth-header">
          <h1>Sign in</h1>
          <p class="muted">Use your CampusFix account to access your workspace.</p>
        </header>
        <form data-form="login">
          <div class="form-error" role="alert" tabindex="-1" hidden></div>
          <label class="field"><span>Email address</span><input name="email" type="email" autocomplete="username" required maxlength="254" placeholder="you@example.com"></label>
          <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required maxlength="128"></label>
          <button class="btn btn-primary full-width" type="submit">Sign in</button>
        </form>
        ${state.demoEnabled ? `<section class="demo" aria-labelledby="demo-title">
          <h2 id="demo-title">Explore the demo</h2>
          <p class="small muted">Choose a role. To test the handoff, submit as Student, assign to Jamie Cruz as Admin, then update the report as Maintenance.</p>
          <div class="demo-actions">
            <button class="btn btn-outline" type="button" data-demo="reporter">Student</button>
            <button class="btn btn-outline" type="button" data-demo="maintenance">Maintenance</button>
            <button class="btn btn-outline" type="button" data-demo="admin">Admin</button>
          </div>
          <div class="form-error" id="demo-error" role="alert" tabindex="-1" hidden></div>
        </section>` : ''}
        <div class="auth-footer">
          <p class="meta">Need an account? Contact your campus administrator.</p>
          ${themeControl('Display theme')}
        </div>
      </div>
    </main>
  </div>`;
}

function navigation(current) {
  const items = [
    ['dashboard', 'Overview', 'dashboard'],
    ['reports', canReport() ? 'My reports' : isAdmin() ? 'Facility reports' : 'Assigned reports', 'list'],
  ];
  if (canReport()) items.push(['new', 'New report', 'plus']);
  if (isAdmin()) items.push(['analytics', 'Analytics', 'analytics'], ['users', 'User accounts', 'people']);
  return items.map(([page, label, glyph]) => `<a class="nav-link" href="#/${page}"${page === current ? ' aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span></a>`).join('');
}

function renderShell(page, label) {
  const user = state.user;
  const breadcrumb = page === 'dashboard' ? `<strong>Overview</strong>` : `
    <a href="#/dashboard">Overview</a><span class="breadcrumb-sep" aria-hidden="true">/</span><strong>${escapeHtml(label)}</strong>`;
  app.innerHTML = `<div class="shell">
    <aside id="sidebar" class="sidebar">
      <a class="brand" href="#/dashboard">${brand()}</a>
      <nav class="sidebar-nav" aria-label="Main navigation">
        <span class="nav-group-label">Workspace</span>
        ${navigation(page)}
      </nav>
      <div class="sidebar-footer">
        ${themeControl('Workspace theme')}
        <div class="sidebar-person">
          ${avatar(user.name)}
          <div class="person-text"><strong title="${escapeHtml(user.name)}">${escapeHtml(user.name)}</strong><span>${escapeHtml(roles[user.role] ?? user.role)}${user.demo ? ' · Demo' : ''}</span></div>
          <button class="btn icon-btn signout" type="button" data-action="logout" aria-label="Sign out" title="Sign out">${icon('logout', true)}</button>
        </div>
      </div>
    </aside>
    <button class="menu-scrim" data-action="close-menu" tabindex="-1" type="button" aria-label="Close navigation" hidden></button>
    <div class="workspace">
      <header class="topbar">
        <button class="btn btn-outline icon-btn mobile-toggle" type="button" data-action="menu" aria-label="Open navigation" aria-expanded="false" aria-controls="sidebar">${icon('menu')}</button>
        <nav class="breadcrumb" aria-label="Breadcrumb">${breadcrumb}</nav>
        <div class="topbar-tools">
          ${user.demo ? '<span class="badge neutral">Demo</span>' : ''}
          <span class="topbar-date">${icon('calendar', true)} ${formatDate(new Date())}</span>
          ${avatar(user.name)}
        </div>
      </header>
      <main id="main-content" class="content" tabindex="-1" aria-busy="true">
        <p class="muted">Loading ${escapeHtml(label.toLowerCase())}…</p>
      </main>
    </div>
  </div>`;
}

function routeFromHash() {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  const [page, encodedId] = path.split('/');
  let id = '';
  try {
    id = encodedId ? decodeURIComponent(encodedId) : '';
  } catch {
    // An invalid report link will open the report list.
  }
  const reportLabel = canReport() ? 'My reports' : isAdmin() ? 'Facility reports' : 'Assigned reports';
  if (page === 'reports') {
    const params = new URLSearchParams(query);
    const status = params.get('status');
    const category = params.get('category');
    return {
      page, id, label: id ? 'Report details' : reportLabel,
      filters: {
        search: params.get('search')?.slice(0, 150) ?? '',
        status: state.statuses.includes(status) ? status : '',
        category: state.categories.includes(category) ? category : '',
      },
    };
  }
  if (page === 'new' && canReport()) return { page, label: 'New report' };
  if (page === 'analytics' && isAdmin()) return { page, label: 'Analytics' };
  if (page === 'users' && isAdmin()) return { page, label: 'User accounts' };
  return { page: 'dashboard', label: 'Overview' };
}

function renderFailure(title, error, action) {
  return `<section class="panel empty">
    <div class="stat-icon danger">${icon('info')}</div>
    <h1>${escapeHtml(title)}</h1>
    <p class="muted">${escapeHtml(error.message)}</p>
    <button class="btn btn-outline" type="button" data-action="${action}">Try again</button>
  </section>`;
}

async function start() {
  try {
    const details = await api('bootstrap');
    Object.assign(state, details);
    state.ready = true;
    await renderRoute(false);
  } catch (error) {
    app.innerHTML = `<main id="main-content" class="initial" tabindex="-1">${renderFailure('CampusFix could not open', error, 'bootstrap')}</main>`;
  }
}

function releasePreview() {
  if (!photoPreviewUrl) return;
  URL.revokeObjectURL(photoPreviewUrl);
  photoPreviewUrl = null;
}

async function renderRoute(focus = true) {
  const request = ++state.request;
  releasePreview();
  if (!state.user) {
    renderAuth();
    return;
  }
  const route = routeFromHash();
  const oldMain = document.querySelector('.content');
  const enteringPage = focus || !oldMain;
  if (enteringPage) {
    renderShell(route.page, route.label);
  } else {
    oldMain.classList.remove('page-enter');
    oldMain.setAttribute('aria-busy', 'true');
  }
  state.page = route.page;
  const main = document.querySelector('#main-content');
  try {
    const markup = await loadPage(route);
    if (request !== state.request) return;
    main.innerHTML = markup;
    if (enteringPage) main.classList.add('page-enter');
    document.title = `${route.label} | CampusFix`;
    announcer.textContent = route.label;
  } catch (error) {
    if (request !== state.request) return;
    if ((error.status === 401 || error.code === 'session_changed') &&
      await synchronizeSession().catch(() => false)) return;
    if (request !== state.request) return;
    if (error.status === 401) {
      state.user = null;
      renderAuth();
      notify('Your session ended. Sign in to continue.', true);
      return;
    }
    main.innerHTML = renderFailure('This page could not load', error, 'retry');
  }
  main.removeAttribute('aria-busy');
  if (focus) {
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

async function loadPage(route) {
  switch (route.page) {
    case 'dashboard': {
      const { reports } = await api('reports');
      return renderDashboard(reports);
    }
    case 'reports': {
      if (route.id) return renderReport(await api(`reports/${encodeURIComponent(route.id)}`));
      const { reports } = await api('reports');
      return renderReportList(reports, route.filters);
    }
    case 'new':
      return renderNewReport();
    case 'analytics': {
      const { reports } = await api('reports');
      return renderAnalytics(reports);
    }
    case 'users': {
      const { users } = await api('users');
      state.users = users;
      return renderUsers(users);
    }
    default:
      throw new Error('Page not found.');
  }
}

function go(hash) {
  if (location.hash === hash) return renderRoute();
  location.hash = hash;
}

async function applyReportFilters(filters = {}) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();
  const hash = query ? `#/reports?${query}` : '#/reports';
  if (location.hash !== hash) history.pushState(null, '', hash);
  await renderRoute(false);
  document.querySelector('[data-form="filters"] input')?.focus();
}

function byNewest(reports) {
  const dateField = state.user.role === 'maintenance' ? 'updatedAt' : 'createdAt';
  return [...reports].sort((a, b) => new Date(b[dateField]) - new Date(a[dateField]));
}

function countStatus(reports, ...statuses) {
  return reports.filter(report => statuses.includes(report.status)).length;
}

function stat(label, value, glyph, tone = '') {
  return `<article class="stat-card">
    <span class="stat-icon ${tone}">${icon(glyph, true)}</span>
    <div><p class="stat-label">${label}</p><strong class="stat-number">${value}</strong></div>
  </article>`;
}

function heading(title, description, actions = '') {
  return `<header class="page-heading">
    <div><h1>${escapeHtml(title)}</h1><p class="muted">${escapeHtml(description)}</p></div>
    ${actions ? `<div class="actions">${actions}</div>` : ''}
  </header>`;
}

function panel(title, markup, description = '', variant = '') {
  return `<section class="panel ${variant}">
    <header class="panel-header"><div><h2>${escapeHtml(title)}</h2>${description ? `<p class="small muted">${escapeHtml(description)}</p>` : ''}</div></header>
    <div class="panel-body">${markup}</div>
  </section>`;
}

function reportButton(label = 'New report') {
  return `<a class="btn btn-primary" href="#/new">${icon('plus', true)} ${label}</a>`;
}

const pendingAssignmentLink = '#/reports?status=Submitted';

function renderDashboard(reports) {
  const maintenance = state.user.role === 'maintenance';
  const action = canReport()
    ? reportButton()
    : `<a class="btn" href="#/reports">${icon('list', true)} ${isAdmin() ? 'Review reports' : 'View assignments'}</a>`;
  const subtitle = canReport() ? 'Submit facility concerns and track your reports.'
    : isAdmin() ? 'Review campus concerns, assign work, and monitor resolutions.'
      : 'See your assignments and keep the campus updated on repairs.';
  const statusRows = state.statuses.map(status => [
    status, countStatus(reports, status), statusTone[status] ?? '',
  ]);

  return `<div class="stack">
    <section class="hero">
      <div>
        <p class="eyebrow">PUP Biñan Campus</p>
        <h1>Campus facilities</h1>
        <p>${subtitle}</p>
      </div>
      ${action}
    </section>
    <section class="stats-grid" aria-label="Report totals">
      ${stat(isAdmin() ? 'Total reports' : canReport() ? 'My reports' : 'Assigned to me', reports.length, 'list', 'purple')}
      ${isAdmin()
      ? stat(`<a class="text-link" href="${pendingAssignmentLink}" data-action="pending-assignment" aria-label="Review reports awaiting assignment">Awaiting assignment</a>`, countStatus(reports, 'Submitted'), 'clock', 'warn')
      : stat('Awaiting work', countStatus(reports, 'Submitted', 'Assigned'), 'clock', 'warn')}
      ${stat('In progress', countStatus(reports, 'In Progress'), 'wrench', 'info')}
      ${stat('Resolved', countStatus(reports, 'Resolved'), 'check')}
    </section>
    <div class="dashboard-grid">
      <section class="panel dashboard-recent">
        <header class="panel-header">
          <div><h2>${maintenance ? 'Recent assignments' : 'Recent reports'}</h2><p class="small muted">${maintenance ? 'Most recently updated' : 'Most recently submitted'}</p></div>
          <a class="btn btn-quiet" href="#/reports">View all</a>
        </header>
        ${reports.length ? renderReportTable(byNewest(reports).slice(0, 5), true) : renderEmptyReports()}
      </section>
      ${panel('Status breakdown', breakdown(statusRows, reports.length), 'Current stage of each report', 'breakdown-panel')}
    </div>
  </div>`;
}

function breakdown(rows, total) {
  if (!rows.length) return `<p class="muted">No report data yet.</p>`;
  return `<div class="breakdown">
    ${rows.map(([label, count, tone]) => `<div class="breakdown-item">
      <div class="breakdown-label"><span>${escapeHtml(label)}</span><strong>${count}</strong></div>
      <progress class="progress ${tone}" value="${count}" max="${Math.max(total, 1)}" aria-label="${escapeHtml(label)}"></progress>
    </div>`).join('')}
  </div>`;
}

function renderReportTable(reports, compact = false) {
  const maintenance = state.user.role === 'maintenance';
  return `<div class="table-wrap" role="region" aria-label="${compact ? 'Recent facility reports' : 'Facility reports'}" tabindex="0">
    <table class="table report-table">
      <thead><tr>
        <th scope="col">Report</th>
        ${compact ? '' : '<th scope="col" class="location-column">Location</th>'}
        <th scope="col">Status</th>
        ${compact ? '' : '<th scope="col" class="priority-column">Priority</th>'}
        <th scope="col" class="date-column">${maintenance ? 'Last updated' : 'Submitted'}</th>
      </tr></thead>
      <tbody>
        ${reports.map(report => `<tr>
          <td>
            <a class="row-title" href="${reportRoute(report.id)}">${escapeHtml(report.title)}</a>
            <p class="meta">${escapeHtml(report.id)} · ${escapeHtml(report.category)}${compact ? '' : `<span class="mobile-location"> · ${escapeHtml(report.location)}</span>`}</p>
            ${renderReportAction(report)}
          </td>
          ${compact ? '' : `<td class="location-column">${escapeHtml(report.location)}</td>`}
          <td>${statusBadge(report.status)}</td>
          ${compact ? '' : `<td class="priority-column">${priorityBadge(report.priority)}</td>`}
          <td class="nowrap date-column">${formatDate(maintenance ? report.updatedAt : report.createdAt)}</td>
        </tr>`).join('')}
      </tbody>
    </table>
  </div>`;
}

function renderReportAction(report) {
  if (canReport() || report.status === 'Resolved') return '';
  const assign = isAdmin() && !report.assigneeId;
  return `<a class="row-action text-link" href="${reportRoute(report.id)}" data-report-action="${assign ? 'assign' : 'update'}">${assign ? 'Assign technician' : 'Update status'}</a>`;
}

function renderEmptyReports(filtered = false) {
  const title = filtered ? 'No matching reports' : canReport() ? 'No reports yet' : isAdmin() ? 'No facility reports' : 'No assignments yet';
  const description = filtered ? 'Try a different search or clear your filters.'
    : canReport() ? 'When you submit a facility concern, it will appear here.'
      : isAdmin() ? 'Submitted facility concerns will appear here.' : 'Reports assigned to you will appear here.';
  return `<div class="empty">
    <div class="stat-icon">${icon(filtered ? 'search' : 'list')}</div>
    <h3>${title}</h3>
    <p class="small muted">${description}</p>
    ${filtered ? '<button class="btn btn-outline" type="button" data-action="reset-filters">Clear filters</button>' : canReport() ? reportButton() : ''}
  </div>`;
}

function renderReportList(reports, { search, status, category }) {
  const query = search.trim().toLowerCase();
  const filtered = byNewest(reports).filter(report => {
    const searchable = [report.id, report.title, report.location, report.category].join(' ').toLowerCase();
    return (!query || searchable.includes(query)) && (!status || report.status === status) && (!category || report.category === category);
  });
  const title = canReport() ? 'My reports' : isAdmin() ? 'Facility reports' : 'Assigned reports';
  const description = canReport() ? 'Track the concerns you have submitted.'
    : isAdmin() ? 'Assign submitted reports to a technician or update existing work.'
      : 'Open a report assigned to you to start work, add an update, or record a resolution.';
  const refresh = '<button class="btn btn-outline" type="button" data-action="refresh-reports">Refresh reports</button>';
  const action = [canReport() ? reportButton() : isAdmin() ? exportButton() : '', refresh].join('');
  return `<div class="stack">
    ${heading(title, description, action)}
    <section class="panel" aria-label="Report list">
      <form class="filter-form" data-form="filters">
        <label class="field"><span>Search reports</span><input type="search" name="search" value="${escapeHtml(search)}" placeholder="Title, report ID, or location" maxlength="150"></label>
        <label class="field"><span>Status</span><select name="status">
          ${option('', 'All statuses', status)}
          ${state.statuses.map(value => option(value, value, status)).join('')}
        </select></label>
        <label class="field"><span>Category</span><select name="category">
          ${option('', 'All categories', category)}
          ${state.categories.map(value => option(value, value, category)).join('')}
        </select></label>
        <div class="actions">
          <button class="btn btn-primary" type="submit">${icon('search', true)} Search</button>
          ${(search || status || category) ? '<button class="btn btn-quiet" type="button" data-action="reset-filters">Clear</button>' : ''}
        </div>
      </form>
      ${filtered.length ? renderReportTable(filtered) : renderEmptyReports(Boolean(search || status || category))}
      <p class="panel-footer meta" aria-live="polite">${filtered.length} ${filtered.length === 1 ? 'report' : 'reports'} shown${filtered.length === reports.length ? '' : ` of ${reports.length}`}</p>
    </section>
  </div>`;
}

function renderNewReport() {
  return `<div class="stack">
    ${heading('New facility report', 'Tell the campus maintenance team what needs attention.')}
    ${panel('Issue details', `<form class="form-grid" data-form="new-report">
      <div class="form-error wide" role="alert" tabindex="-1" hidden></div>
      <label class="field wide"><span>Report title</span><input name="title" placeholder="e.g. Broken ceiling fan in Room 204" required maxlength="100"></label>
      <label class="field"><span>Category</span><select name="category" required>
        ${option('', 'Select a category')}
        ${state.categories.map(value => option(value)).join('')}
      </select></label>
      <label class="field"><span>Campus location</span><input name="location" placeholder="Building, floor, and room" required maxlength="160"></label>
      <label class="field wide"><span>Description</span><textarea name="description" placeholder="Describe the issue and where to find it" required maxlength="2000"></textarea></label>
      <label class="field wide">
        <span>Supporting photo <span class="required">(optional)</span></span>
        <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="photo-hint">
        <span class="field-hint" id="photo-hint">One JPEG, PNG, or WebP image up to 5 MB.</span>
      </label>
      <div class="photo-preview wide" aria-live="polite"></div>
      <div class="form-actions wide">
        <button class="btn btn-primary" type="submit">Submit report</button>
        <a class="btn btn-outline" href="#/reports">Cancel</a>
      </div>
    </form>`)}
  </div>`;
}

function safePhotoUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value, location.href);
    return url.origin === location.origin && /^https?:$/.test(url.protocol) ? escapeHtml(url.href) : '';
  } catch {
    return '';
  }
}

function dataField(label, value) {
  return `<div><dt>${label}</dt><dd>${value}</dd></div>`;
}

function renderReport({ report, history, technicians }) {
  const photo = safePhotoUrl(report.photoUrl);
  const reportInfo = `<dl class="data">
      ${dataField('Category', escapeHtml(report.category))}
      ${dataField('Campus location', escapeHtml(report.location))}
      ${dataField('Reported by', escapeHtml(report.reporterName))}
      ${dataField('Assigned to', escapeHtml(report.assigneeName || 'Unassigned'))}
      ${dataField('Submitted', formatDate(report.createdAt, true))}
      ${dataField('Priority', priorityBadge(report.priority))}
    </dl>`;
  const description = `<p class="description">${escapeHtml(report.description)}</p>
    ${photo ? `<a class="report-photo" href="${photo}" target="_blank" rel="noopener" aria-label="Open supporting photo in a new tab"><img src="${photo}" alt="Supporting photo for this facility issue"></a>` : ''}`;
  const resolution = report.resolution ? `
    <p class="meta">Resolved ${formatDate(report.resolvedAt, true)}</p>
    <p class="description">${escapeHtml(report.resolution)}</p>` : '';
  const timeline = history.length ? `<ol class="timeline">${[...history]
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .map(entry => `<li>
      <span class="timeline-mark">${icon('activity', true)}</span>
      <div>
        <p class="timeline-event">${escapeHtml(entry.actorName || 'CampusFix')}</p>
        <p class="meta">${formatDate(entry.createdAt, true)}</p>
        <p class="timeline-text">${escapeHtml(entry.message)}</p>
      </div>
    </li>`).join('')}</ol>` : '<p class="small muted">Updates will appear here.</p>';
  const active = report.status !== 'Resolved';
  const progressEditable = active && (isAdmin() ||
    (state.user.role === 'maintenance' && String(report.assigneeId) === String(state.user.id)));
  const editable = (active && isAdmin()) || progressEditable;
  const awaitingAssignment = report.status === 'Submitted' && canReport();
  return `<div class="stack">
    <header>
      <a class="text-link small" href="#/reports">Back to reports</a>
      <div class="report-heading"><h1>${escapeHtml(report.title)}</h1>${statusBadge(report.status)}</div>
      <p class="meta">${escapeHtml(report.id)}</p>
      ${awaitingAssignment ? '<p class="handoff-note">A campus administrator will assign your report to a maintenance technician. You can track their updates here.</p>' : ''}
    </header>
    <div class="report-grid${editable ? '' : ' read-only'}">
      <div class="stack">
        ${panel('Report details', reportInfo)}
        ${panel('Description', description)}
        ${resolution ? panel('Resolution', resolution) : ''}
        ${panel('Activity timeline', timeline)}
      </div>
      ${editable ? `<div class="stack">
        ${active && isAdmin() ? renderAssignment(report, technicians) : ''}
        ${progressEditable ? renderProgress(report) : ''}
      </div>` : ''}
    </div>
  </div>`;
}

function renderAssignment(report, technicians) {
  const demoTechnician = technicians.find(user => user.id === 'demo-maintenance');
  const technicianHelp = demoTechnician
    ? `The Maintenance demo opens as ${escapeHtml(demoTechnician.name)}. Choose this technician to test the handoff.`
    : technicians.length ? 'The technician will see this report in Assigned reports.'
      : 'Create or activate a Maintenance account to assign this report.';
  return panel('Assignment and priority', `<form class="form-stack" data-form="assignment" data-id="${escapeHtml(report.id)}">
    <div class="form-error" role="alert" tabindex="-1" hidden></div>
    <label class="field">
      <span>Maintenance technician</span>
      <select name="assigneeId" aria-describedby="assignment-help">
        ${option('', 'Unassigned', report.assigneeId ?? '')}
        ${report.assigneeId && !technicians.some(user => String(user.id) === String(report.assigneeId))
      ? option(report.assigneeId, report.assigneeName || 'Current technician', report.assigneeId) : ''}
        ${technicians.map(user => option(user.id, user === demoTechnician ? `${user.name} (Maintenance demo)` : user.name, report.assigneeId)).join('')}
      </select>
    </label>
    <p class="field-hint" id="assignment-help">${technicianHelp}</p>
    <label class="field">
      <span>Priority</span>
      <select name="priority">${state.priorities.map(value => option(value, value, report.priority)).join('')}</select>
    </label>
    <button class="btn btn-primary" type="submit">Save assignment</button>
  </form>`);
}

function renderProgress(report) {
  const next = { Assigned: 'In Progress', 'In Progress': 'Resolved' }[report.status];
  return panel('Update progress', `<form class="form-stack" data-form="progress" data-id="${escapeHtml(report.id)}" data-status="${escapeHtml(report.status)}">
    <div class="form-error" role="alert" tabindex="-1" hidden></div>
    ${next ? `<label class="field">
      <span>Status</span>
      <select name="status">${option(report.status, report.status, report.status)}${option(next)}</select>
    </label>
    <label class="field" data-resolution hidden><span>Resolution details</span><textarea name="resolution" maxlength="2000" placeholder="Describe the work completed"></textarea></label>` : ''}
    <label class="field"><span>Progress note ${next ? '<span class="required">(optional)</span>' : ''}</span><textarea name="note" maxlength="2000" placeholder="Add a note to the activity timeline" ${next ? '' : 'required'}></textarea></label>
    <button class="btn btn-primary" type="submit">Save update</button>
  </form>`, next === 'In Progress' ? 'Set the status to In Progress when you begin work.'
    : next === 'Resolved' ? 'Set the status to Resolved when work is complete.'
      : 'Assign a technician to begin changing the status.');
}

function exportButton() {
  return `<a class="btn btn-outline" href="./api/reports/export" download="campusfix-reports.csv">${icon('download', true)} Export CSV</a>`;
}

function renderAnalytics(reports) {
  const resolved = countStatus(reports, 'Resolved');
  const rate = reports.length ? Math.round(resolved * 100 / reports.length) : 0;
  const turnaround = reports.filter(report => report.resolvedAt)
    .map(report => (new Date(report.resolvedAt) - new Date(report.createdAt)) / 3600000)
    .filter(hours => Number.isFinite(hours) && hours >= 0);
  const average = turnaround.length ? `${(turnaround.reduce((sum, hours) => sum + hours, 0) / turnaround.length).toFixed(1)} h` : '—';
  const categoryRows = state.categories.map(category => [category, reports.filter(report => report.category === category).length, ''])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const priorityRows = state.priorities.map(priority => [priority, reports.filter(report => report.priority === priority).length, priorityTone[priority] ?? '']);
  return `<div class="stack">
    ${heading('Report analytics', 'Monitor the volume and resolution of facility reports.', exportButton())}
    <section class="stats-grid" aria-label="Resolution metrics">
      ${stat('Total reports', reports.length, 'list', 'purple')}
      ${stat('Open reports', reports.length - resolved, 'wrench', 'info')}
      ${stat('Resolution rate', `${rate}%`, 'check')}
      ${stat('Avg. resolution time', average, 'clock', 'warn')}
    </section>
    <div class="analytics-grid">
      ${panel('Reports by category', breakdown(categoryRows, reports.length))}
      ${panel('Reports by priority', breakdown(priorityRows, reports.length))}
    </div>
  </div>`;
}

function renderUsers(users) {
  const createButton = `<button class="btn btn-primary" type="button" data-action="add-user">${icon('plus', true)} Add user</button>`;
  return `<div class="stack">
    ${heading('User accounts', 'Create accounts and manage access for campus users.', createButton)}
    <section class="panel" aria-label="CampusFix accounts">
      ${users.length ? `<div class="table-wrap" role="region" aria-label="Account list" tabindex="0">
        <table class="table">
          <thead><tr><th scope="col">Name and email</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
          <tbody>
            ${users.map(user => `<tr>
              <td><strong>${escapeHtml(user.name)}</strong><p class="meta account-email">${escapeHtml(user.email)}</p></td>
              <td>${escapeHtml(roles[user.role] ?? user.role)}</td>
              <td><span class="badge ${user.active ? '' : 'neutral'}">${user.active ? 'Active' : 'Inactive'}</span></td>
              <td>${user.demo ? '<span class="badge neutral">Demo</span>' : `<button class="btn btn-quiet" type="button" data-action="edit-user" data-id="${escapeHtml(user.id)}" aria-label="Edit ${escapeHtml(user.name)}">Edit</button>`}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>` : `<div class="empty"><h3>No accounts</h3><p class="muted small">Add a campus user to get started.</p></div>`}
      <p class="panel-footer meta">${users.length} ${users.length === 1 ? 'account' : 'accounts'}</p>
    </section>
    <dialog class="dialog" id="user-dialog" aria-labelledby="user-dialog-title"></dialog>
  </div>`;
}

function openUserDialog(user) {
  const dialog = document.querySelector('#user-dialog');
  const self = user && String(user.id) === String(state.user.id);
  dialog.innerHTML = `<header class="panel-header">
    <h2 id="user-dialog-title">${user ? 'Edit account' : 'Add account'}</h2>
    <button class="btn icon-btn" type="button" data-action="close-user-dialog" aria-label="Close account form">${icon('close')}</button>
  </header>
  <div class="panel-body">
    <form class="form-stack" data-form="user" data-id="${escapeHtml(user?.id)}">
      <div class="form-error" role="alert" tabindex="-1" hidden></div>
      <label class="field"><span>Full name</span><input name="name" value="${escapeHtml(user?.name)}" autocomplete="name" maxlength="80" required autofocus></label>
      <label class="field"><span>Email address</span><input name="email" value="${escapeHtml(user?.email)}" type="email" autocomplete="email" maxlength="254" required></label>
      <label class="field"><span>Role</span><select name="role"${self ? ' disabled' : ''}>
        ${Object.entries(roles).map(([key, value]) => option(key, value, user?.role ?? 'reporter')).join('')}
      </select></label>
      <label class="field"><span>${user ? 'New password (optional)' : 'Temporary password'}</span>
        <input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" ${user ? '' : 'required'}>
        <span class="field-hint">${user ? 'Use at least 12 characters, or leave blank to keep the current password.' : 'Use at least 12 characters.'}</span>
      </label>
      ${user && !self ? `<label class="toggle-field"><input name="active" type="checkbox"${user.active ? ' checked' : ''}> Account is active</label>` : ''}
      <div class="form-actions">
        <button class="btn btn-primary" type="submit">${user ? 'Save changes' : 'Create account'}</button>
        <button class="btn btn-outline" type="button" data-action="close-user-dialog">Cancel</button>
      </div>
    </form>
  </div>`;
  dialog.showModal();
}

const photoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const photoSizeLimit = 5 * 1024 * 1024;

function selectedPhoto(input) {
  const file = input.files[0];
  if (!file) return null;
  if (file.size > photoSizeLimit) throw new Error('Choose a photo of 5 MB or less.');
  if (!file.size || (file.type && !photoTypes.has(file.type))) {
    throw new Error('Choose a JPEG, PNG, or WebP photo.');
  }
  return file;
}

function showFormError(container, message) {
  if (!container) return;
  container.textContent = message;
  container.hidden = !message;
  if (message) container.focus();
}

function setMenu(open) {
  const shell = document.querySelector('.shell');
  const toggle = document.querySelector('.mobile-toggle');
  const scrim = document.querySelector('.menu-scrim');
  if (!shell || !toggle || !scrim) return;
  shell.classList.toggle('menu-open', open);
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  scrim.hidden = !open;
  document.querySelector('.workspace').inert = open;
  if (open) document.querySelector('.sidebar .nav-link').focus();
  else toggle.focus();
}

function announceSessionChange() {
  sessionRequest++;
  try {
    localStorage.setItem(sessionNotice, crypto.randomUUID());
  } catch {
    // The workspace can also check the session when it regains focus.
  }
}

async function synchronizeSession(refreshReports = false) {
  if (!state.ready || state.authPending) return false;
  const check = ++sessionRequest;
  const currentView = state.request;
  const { user } = await api('bootstrap');
  if (check !== sessionRequest || state.authPending) return false;
  const changed = state.user?.id !== user?.id || state.user?.role !== user?.role;
  if (changed) {
    state.user = user;
    state.users = [];
    history.replaceState(null, '', `${location.pathname}${location.search}${user ? '#/dashboard' : ''}`);
    await renderRoute();
    notify(user ? `This tab switched to ${user.name}.` : 'This tab was signed out.');
  } else if (refreshReports && state.user && currentView === state.request &&
    (state.page === 'dashboard' || (state.page === 'reports' && !routeFromHash().id)) &&
    !document.activeElement?.closest('form') &&
    !document.querySelector('.shell.menu-open, .content[aria-busy="true"]')) {
    await renderRoute(false);
  }
  return changed;
}

async function enterSession(user) {
  clearTimeout(toastTimer);
  toast.hidden = true;
  toast.textContent = '';
  state.user = user;
  state.users = [];
  announceSessionChange();
  if (location.hash.startsWith('#/')) {
    await renderRoute();
  } else {
    await go('#/dashboard');
  }
}

async function signout(button) {
  button.disabled = true;
  try {
    await api('logout', { method: 'POST' });
    state.user = null;
    state.users = [];
    announceSessionChange();
    history.replaceState(null, '', `${location.pathname}${location.search}`);
    await renderRoute();
    document.querySelector('#main-content').focus();
    notify('Signed out.');
  } catch (error) {
    if (error.code === 'session_changed' && await synchronizeSession().catch(() => false)) return;
    notify(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function demoSignIn(button) {
  if (state.authPending) return;
  const errorBox = document.querySelector('#demo-error');
  showFormError(errorBox, '');
  const demoButtons = document.querySelectorAll('[data-demo]');
  state.authPending = true;
  demoButtons.forEach(candidate => { candidate.disabled = true; });
  try {
    const { user } = await api('demo', { method: 'POST', body: { role: button.dataset.demo } });
    await enterSession(user);
  } catch (error) {
    showFormError(errorBox, error.message);
  } finally {
    state.authPending = false;
    demoButtons.forEach(candidate => { candidate.disabled = false; });
  }
}

function submitValue(values, name) {
  return String(values.get(name) ?? '').trim();
}

async function submitForm(form) {
  const action = form.dataset.form;
  const button = form.querySelector('[type="submit"]');
  if (!button || button.disabled || (action === 'login' && state.authPending)) return;
  const errorBox = form.querySelector('.form-error');
  showFormError(errorBox, '');
  const values = new FormData(form);
  const id = form.dataset.id;
  button.disabled = true;
  if (action === 'login') state.authPending = true;
  try {
    if (action === 'login') {
      const { user } = await api('login', {
        method: 'POST', body: {
          email: submitValue(values, 'email'),
          password: values.get('password'),
        }
      });
      await enterSession(user);
    } else if (action === 'filters') {
      await applyReportFilters({
        search: submitValue(values, 'search'),
        status: submitValue(values, 'status'),
        category: submitValue(values, 'category'),
      });
    } else if (action === 'new-report') {
      const photo = selectedPhoto(form.elements.photo);
      if (!photo) values.delete('photo');
      const { report } = await api('reports', { method: 'POST', body: values });
      notify(`Report ${report.id} submitted.`);
      await go(reportRoute(report.id));
    } else if (action === 'assignment' || action === 'progress') {
      await saveReportUpdate(action, id, form, values);
    } else if (action === 'user') {
      await saveUser(id, form, values);
    }
  } catch (error) {
    if ((error.status === 401 || error.code === 'session_changed') && action !== 'login' &&
      await synchronizeSession().catch(() => false)) return;
    if (error.status === 401 && action !== 'login') {
      state.user = null;
      await renderRoute();
      notify('Your session ended. Sign in to continue.', true);
    } else if (errorBox) {
      showFormError(errorBox, error.message);
    } else {
      notify(error.message, true);
    }
  } finally {
    if (action === 'login') state.authPending = false;
    button.disabled = false;
  }
}

async function saveReportUpdate(action, id, form, values) {
  const data = {};
  if (action === 'assignment') {
    data.assigneeId = submitValue(values, 'assigneeId') || null;
    data.priority = submitValue(values, 'priority');
  } else {
    const status = submitValue(values, 'status');
    const note = submitValue(values, 'note');
    if (status && status !== form.dataset.status) data.status = status;
    if (status === 'Resolved') data.resolution = submitValue(values, 'resolution');
    if (note) data.note = note;
    if (!Object.keys(data).length) throw new Error('Choose a new status or write a progress note.');
  }
  const { report } = await api(`reports/${encodeURIComponent(id)}`, { method: 'PATCH', body: data });
  notify(action === 'progress' ? 'Progress update saved.'
    : report.assigneeName ? `Saved. ${report.assigneeName} can see this report under Assigned reports.`
      : 'Saved. The report is waiting for assignment.');
  await renderRoute(false);
  const target = document.querySelector(`[data-form="${action}"]`) ?? document.querySelector('#main-content');
  if (target?.matches('form')) target.querySelector('select, textarea')?.focus();
  else target?.focus({ preventScroll: true });
}

async function saveUser(id, form, values) {
  const data = {
    name: submitValue(values, 'name'),
    email: submitValue(values, 'email'),
  };
  if (values.has('role')) data.role = submitValue(values, 'role');
  if (values.get('password')) data.password = values.get('password');
  if (form.elements.active) data.active = form.elements.active.checked;
  const { user } = await api(id ? `users/${encodeURIComponent(id)}` : 'users', {
    method: id ? 'PATCH' : 'POST',
    body: data,
  });
  document.querySelector('#user-dialog')?.close();
  if (String(id) === String(state.user.id)) {
    if (data.password || user.email !== state.user.email) {
      state.user = null;
      announceSessionChange();
      await renderRoute();
      notify('Account saved. Sign in with your updated credentials.');
      return;
    }
    state.user = user;
    await renderRoute();
  } else {
    await renderRoute(false);
    const button = [...document.querySelectorAll('[data-action="edit-user"]')].find(item => item.dataset.id === user.id);
    button?.focus();
  }
  notify(id ? 'Account updated.' : 'Account created.');
}

function showPhotoPreview(input) {
  releasePreview();
  const preview = input.form.querySelector('.photo-preview');
  const errorBox = input.form.querySelector('.form-error');
  preview.replaceChildren();
  showFormError(errorBox, '');
  try {
    const file = selectedPhoto(input);
    if (!file) return;
    photoPreviewUrl = URL.createObjectURL(file);
    const image = document.createElement('img');
    image.src = photoPreviewUrl;
    image.alt = 'Preview of the selected report photo';
    preview.append(image);
  } catch (error) {
    input.value = '';
    showFormError(errorBox, error.message);
  }
}

document.addEventListener('click', event => {
  const target = event.target.closest('a, button');
  if (!target) return;
  if (target.classList.contains('skip-link')) {
    event.preventDefault();
    document.querySelector('#main-content')?.focus();
    return;
  }
  if (target.closest('.sidebar') && target.matches('a') && document.querySelector('.shell.menu-open')) {
    setMenu(false);
  }
  if (target.dataset.demo) {
    demoSignIn(target);
    return;
  }
  switch (target.dataset.action) {
    case 'logout': signout(target); break;
    case 'menu': setMenu(!document.querySelector('.shell.menu-open')); break;
    case 'close-menu': setMenu(false); break;
    case 'bootstrap': start(); break;
    case 'retry': renderRoute(false); break;
    case 'refresh-reports': {
      const request = renderRoute(false);
      target.disabled = true;
      request.then(() => document.querySelector('[data-action="refresh-reports"]')?.focus());
      break;
    }
    case 'reset-filters': applyReportFilters(); break;
    case 'add-user': openUserDialog(); break;
    case 'edit-user': {
      const user = state.users.find(candidate => String(candidate.id) === target.dataset.id);
      if (user && !user.demo) openUserDialog(user);
      break;
    }
    case 'close-user-dialog': document.querySelector('#user-dialog')?.close(); break;
  }
});

document.addEventListener('change', event => {
  const field = event.target;
  if (field.name === 'theme') setTheme(field.value);
  if (field.name === 'photo' && field.form?.dataset.form === 'new-report') showPhotoPreview(field);
  if (field.name === 'status' && field.form?.dataset.form === 'progress') {
    const resolution = field.form.querySelector('[data-resolution]');
    const required = field.value === 'Resolved';
    resolution.hidden = !required;
    field.form.elements.resolution.required = required;
  }
});

document.addEventListener('submit', event => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  submitForm(form);
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.querySelector('.shell.menu-open')) setMenu(false);
});

matchMedia('(min-width: 761px)').addEventListener('change', event => {
  if (event.matches && document.querySelector('.shell.menu-open')) setMenu(false);
});

window.addEventListener('hashchange', () => renderRoute());
window.addEventListener('storage', event => {
  if (event.key === sessionNotice) synchronizeSession().catch(() => { });
});
window.addEventListener('focus', () => synchronizeSession(true).catch(() => { }));
window.addEventListener('pageshow', event => {
  if (event.persisted) synchronizeSession(true).catch(() => { });
});
document.documentElement.dataset.theme = sessionTheme();
start();
