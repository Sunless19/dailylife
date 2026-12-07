import * as store from './store.js';
import * as notify from './notify.js';
import * as lock from './lock.js';
import {
  todayStr, toDateStr, addDays, addMonths, parseDate, dueLabel, distanceLabel, plannedGroup,
  recurrenceLabel, formatReminder, isoToLocalInput, localInputToIso, daysBetween,
} from './dates.js';

// ---------- icons ----------

const P = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  star: '<path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>',
  all: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  done: '<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="M22 4L12 14l-3-3"/>',
  list: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
  repeat: '<path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-1.9"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
};
const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name]}</svg>`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- view state ----------

const VIEWS = {
  myday: { title: 'My Day', icon: 'sun', color: 'var(--c-myday)' },
  important: { title: 'Important', icon: 'star', color: 'var(--c-important)' },
  planned: { title: 'Planned', icon: 'calendar', color: 'var(--c-planned)' },
  all: { title: 'All', icon: 'all', color: 'var(--c-all)' },
  completed: { title: 'Completed', icon: 'done', color: 'var(--c-completed)' },
  inbox: { title: 'Tasks', icon: 'inbox', color: 'var(--c-list)' },
};
const PRIORITY = ['None', 'Low', 'Medium', 'High'];
const SORTS = { smart: 'Smart', due: 'Due date', priority: 'Priority', created: 'Newest', title: 'A–Z' };

const ui = {
  view: JSON.parse(localStorage.getItem('dailylife.view') || '{"type":"myday"}'),
  selected: null,
  query: '',
  showDone: JSON.parse(localStorage.getItem('dailylife.showDone') || '{}'),
  sort: JSON.parse(localStorage.getItem('dailylife.sort') || '{}'),
};

const $ = (sel) => document.querySelector(sel);
const viewKey = () => (ui.view.type === 'list' ? `list:${ui.view.id}` : ui.view.type);

function viewMeta() {
  if (ui.query) return { title: `Search: “${ui.query}”`, icon: 'search', color: 'var(--c-all)' };
  if (ui.view.type === 'list') {
    const l = store.getList(ui.view.id);
    return { title: l ? l.name : 'List', emoji: l?.emoji, icon: 'list', color: 'var(--c-list)' };
  }
  return VIEWS[ui.view.type] || VIEWS.myday;
}

function setView(v) {
  ui.view = v;
  ui.query = '';
  $('#search').value = '';
  localStorage.setItem('dailylife.view', JSON.stringify(v));
  document.body.classList.remove('drawer-open');
  renderAll(true);
}

// ---------- filtering & sorting ----------

const today = () => todayStr();

function inView(t, type = ui.view.type, id = ui.view.id) {
  switch (type) {
    case 'myday': return t.my_day === today();
    case 'important': return t.important;
    case 'planned': return Boolean(t.due_date);
    case 'all': return true;
    case 'completed': return Boolean(t.completed_at);
    case 'inbox': return !t.list_id || !store.getList(t.list_id);
    case 'list': return t.list_id === id;
    default: return true;
  }
}

// ---------- time estimates (minutes) ----------

function fmtDur(min) {
  if (!min) return '';
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// Accepts "45", "45m", "1.5h", "1h30", "1h 30m", "2 hours".
function parseDur(raw) {
  const s = String(raw).trim().toLowerCase().replace(',', '.');
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  const m = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m?(?:in(?:utes?)?)?)?$/);
  if (!m || (!m[1] && !m[2])) return NaN;
  return Math.round((Number(m[1] || 0) * 60) + Number(m[2] || 0));
}

const ESTIMATES = [5, 15, 30, 45, 60, 120, 240, 480];

function matchesQuery(t, q) {
  q = q.toLowerCase();
  return t.title.toLowerCase().includes(q) || t.notes.toLowerCase().includes(q)
    || t.steps.some((s) => s.title.toLowerCase().includes(q));
}

function sortTasks(arr, mode) {
  const due = (t) => t.due_date || '9999-12-31';
  const cmp = {
    smart: (a, b) => (b.important - a.important) || (b.priority - a.priority) || due(a).localeCompare(due(b)) || b.created_at.localeCompare(a.created_at),
    due: (a, b) => due(a).localeCompare(due(b)) || (b.priority - a.priority),
    priority: (a, b) => (b.priority - a.priority) || due(a).localeCompare(due(b)),
    created: (a, b) => b.created_at.localeCompare(a.created_at),
    title: (a, b) => a.title.localeCompare(b.title),
  }[mode] || (() => 0);
  return arr.sort(cmp);
}

const countOpen = (type, id) => store.tasks().filter((t) => !t.completed_at && inView(t, type, id)).length;

// The UI reads tasks through the lock layer (decrypted while unlocked on this device)
// and writes through it (edits to a locked task are re-encrypted before saving).
const getTask = (id) => lock.view(store.getTask(id));
const updateTask = (id, patch) => lock.update(id, patch);
const sealed = (t) => lock.isLocked(t) && !lock.isOpen(t.id);

// ---------- rendering ----------

// Skip re-rendering a container while the user is typing in it.
function safeSet(el, html, force = false) {
  const a = document.activeElement;
  if (!force && a && el.contains(a) && a.matches('input, textarea, select')) return;
  el.innerHTML = html;
}

function navItem(type, label, ic, color, id = null, emoji = '') {
  const active = !ui.query && ui.view.type === type && (id === null || ui.view.id === id);
  const n = countOpen(type, id);
  const glyph = emoji ? `<span class="emoji">${esc(emoji)}</span>` : icon(ic);
  return `<button class="nav-item ${active ? 'active' : ''}" data-action="nav" data-view="${type}" ${id ? `data-id="${id}"` : ''} style="--accent:${color}">
    ${glyph}<span class="nav-label">${esc(label)}</span>${n ? `<span class="count">${n}</span>` : ''}</button>`;
}

function renderSidebar() {
  safeSet($('#nav'), ['myday', 'important', 'planned', 'all', 'completed', 'inbox']
    .map((k) => navItem(k, VIEWS[k].title, VIEWS[k].icon, VIEWS[k].color)).join(''));
  safeSet($('#lists-nav'), store.lists()
    .map((l) => navItem('list', l.name, 'list', 'var(--c-list)', l.id, l.emoji)).join(''));

  const { status, error } = store.getStatus();
  const user = store.getUser();
  const label = {
    local: 'Local only — sync not set up',
    'signed-out': 'Not signed in',
    syncing: 'Syncing…',
    synced: 'Synced',
    offline: 'Offline — saved here, will sync',
    error: 'Sync error',
  }[status];
  let html = `<div class="sync"><span class="dot ${status}"></span><div class="sync-text"><div>${label}</div>
    ${user ? `<div class="muted small">${esc(user.email)}</div>` : ''}
    ${status === 'error' ? `<div class="muted small" title="${esc(error)}">${esc(error.slice(0, 60))}</div>` : ''}</div></div>`;
  if (store.isConfigured() && !user) html += `<button class="btn primary block" data-action="open-auth">Sign in to sync</button>`;
  if (user) html += `<button class="btn ghost block small" data-action="sign-out">Sign out</button>`;
  if (notify.permission() === 'default') html += `<button class="btn block small" data-action="enable-notify">${icon('bell')} Enable reminders</button>`;
  if (notify.permission() === 'denied') html += `<div class="muted small">Notifications are blocked in this browser's settings.</div>`;
  const push = notify.pushStatus();
  const pushText = {
    on: `${icon('bell')} Reminders arrive even when the app is closed`,
    desktop: `${icon('bell')} Reminders pop up while DailyLife runs. Closing the window keeps it in the tray`,
    native: `${icon('bell')} Reminders arrive even when the app is closed`,
    'needs-signin': 'Sign in to get reminders when the app is closed',
    unsupported: 'Install the app (Add to Home Screen) to get reminders when it is closed',
    error: `Closed-app reminders failed to set up: ${esc((push.error || '').slice(0, 80))}`,
  }[push.state];
  if (pushText) html += `<div class="muted small push-note ${push.state}">${pushText}</div>`;
  safeSet($('#account'), html);
}

function renderHead() {
  const m = viewMeta();
  document.documentElement.style.setProperty('--accent', m.color);
  const sub = ui.view.type === 'myday' && !ui.query
    ? new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())
    : '';
  const est = ui.query || ui.view.type === 'completed' ? 0 : store.tasks()
    .filter((t) => !t.completed_at && inView(t))
    .reduce((n, t) => n + (t.estimate_min || 0), 0);
  const subLine = [sub, est ? `${icon('clock')} About ${fmtDur(est)} of work` : ''].filter(Boolean).join(' · ');
  const isList = ui.view.type === 'list' && !ui.query;
  const sortable = !ui.query && !['planned', 'completed'].includes(ui.view.type);
  const sort = ui.sort[viewKey()] || 'smart';
  safeSet($('#main-head'), `
    <button class="icon-btn only-mobile" data-action="menu" aria-label="Menu">${icon('menu')}</button>
    <div class="head-title">
      <h1>${m.emoji ? `<span class="emoji">${esc(m.emoji)}</span>` : icon(m.icon)} ${esc(m.title)}</h1>
      ${subLine ? `<div class="muted head-sub">${subLine}</div>` : ''}
    </div>
    <div class="head-actions">
      ${sortable ? `<label class="sort">${icon('chevron')}<select data-field="sort" aria-label="Sort">
        ${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${v}</option>`).join('')}
      </select></label>` : ''}
      ${isList ? `<button class="icon-btn" data-action="rename-list" title="Rename list">${icon('edit')}</button>
        <button class="icon-btn" data-action="delete-list" title="Delete list">${icon('trash')}</button>` : ''}
    </div>`);
  $('#add-bar').hidden = ui.view.type === 'completed' || Boolean(ui.query);
}

function taskRow(t) {
  t = lock.view(t);
  const meta = [];
  const t0 = today();
  if (t.my_day === t0 && ui.view.type !== 'myday') meta.push(`<span>${icon('sun')} My Day</span>`);
  if (ui.view.type !== 'list' && t.list_id) {
    const l = store.getList(t.list_id);
    if (l) meta.push(`<span>${l.emoji ? esc(l.emoji) + ' ' : ''}${esc(l.name)}</span>`);
  }
  if (t.steps.length) meta.push(`<span>${t.steps.filter((s) => s.done).length} of ${t.steps.length}</span>`);
  if (t.due_date) {
    const diff = daysBetween(t0, t.due_date);
    const cls = t.completed_at ? '' : diff < 0 ? 'overdue' : diff === 0 ? 'due-today' : '';
    const far = !t.completed_at && diff >= 14 ? ` <span class="far">· ${distanceLabel(t.due_date)}</span>` : '';
    meta.push(`<span class="${cls}">${icon('calendar')} ${dueLabel(t.due_date)}${far}</span>`);
  }
  if (t.estimate_min) meta.push(`<span title="Time needed">${icon('clock')} ${fmtDur(t.estimate_min)}</span>`);
  if (t.recurrence) meta.push(`<span title="${recurrenceLabel(t.recurrence)}">${icon('repeat')}</span>`);
  if (t.reminder_at && !t.completed_at) meta.push(`<span title="${formatReminder(t.reminder_at)}">${icon('bell')}</span>`);
  if (t.notes) meta.push(`<span title="Has notes">${icon('note')}</span>`);
  if (t.links.length) meta.push(`<span title="Has links">${icon('link')}</span>`);
  if (t.priority) meta.push(`<span class="prio-chip p${t.priority}">${icon('flag')} ${PRIORITY[t.priority]}</span>`);

  return `<li class="task p${t.priority} ${t.completed_at ? 'done' : ''} ${ui.selected === t.id ? 'selected' : ''}" data-id="${t.id}">
    <button class="check" data-action="toggle" aria-label="${t.completed_at ? 'Mark not done' : 'Mark done'}">${icon('check')}</button>
    <div class="task-body" data-action="open">
      <div class="task-title">${sealed(t) ? `<span class="locked-title">${icon('lock')} Locked task</span>` : `${lock.isLocked(t) ? icon('unlock', 'title-lock') : ''}${esc(t.title)}`}</div>
      ${meta.length ? `<div class="task-meta">${meta.join('<i>•</i>')}</div>` : ''}
    </div>
    <button class="star ${t.important ? 'on' : ''}" data-action="star" aria-label="Important">${icon('star')}</button>
  </li>`;
}

function section(title, items, key = null, collapsed = false, extraCls = '') {
  if (!items.length) return '';
  const head = key
    ? `<button class="section-head" data-action="toggle-section" data-key="${key}">${icon('chevron', collapsed ? 'rot' : '')} ${esc(title)} <span class="count">${items.length}</span></button>`
    : `<div class="section-head static">${esc(title)} <span class="count">${items.length}</span></div>`;
  return `<section class="group ${extraCls}">${head}${collapsed ? '' : `<ul class="tasks">${items.map(taskRow).join('')}</ul>`}</section>`;
}

function emptyState() {
  const msg = {
    myday: ['Focus on your day', 'Add tasks here, or pull in what is due from the suggestions.'],
    important: ['Nothing marked important', 'Tap the star on a task to see it here.'],
    planned: ['Nothing planned', 'Tasks with a due date show up here, grouped by week and month.'],
    completed: ['No completed tasks yet', ''],
  }[ui.view.type] || ['No tasks here', 'Add one above.'];
  return `<div class="empty">${icon(viewMeta().icon)}<h2>${msg[0]}</h2><p>${msg[1]}</p></div>`;
}

function renderTasks() {
  const all = store.tasks();
  let html = '';

  if (ui.query) {
    const hits = sortTasks(all.filter((t) => matchesQuery(t, ui.query)), 'smart');
    html = section('Open', hits.filter((t) => !t.completed_at)) + section('Completed', hits.filter((t) => t.completed_at));
    $('#task-area').innerHTML = html || `<div class="empty">${icon('search')}<h2>No matches</h2></div>`;
    return;
  }

  const type = ui.view.type;
  const items = all.filter((t) => inView(t));

  if (type === 'planned') {
    const groups = new Map();
    for (const t of items.filter((t) => !t.completed_at).sort((a, b) => a.due_date.localeCompare(b.due_date) || b.priority - a.priority)) {
      const g = plannedGroup(t.due_date);
      if (!groups.has(g.key)) groups.set(g.key, { label: g.label, items: [] });
      groups.get(g.key).items.push(t);
    }
    html = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([k, g]) => section(g.label, g.items, null, false, k === '0' ? 'overdue-group' : '')).join('');
  } else if (type === 'completed') {
    html = section('Completed', items.sort((a, b) => b.completed_at.localeCompare(a.completed_at)));
  } else {
    const sort = ui.sort[viewKey()] || 'smart';
    const open = sortTasks(items.filter((t) => !t.completed_at), sort);
    const done = items.filter((t) => t.completed_at).sort((a, b) => b.completed_at.localeCompare(a.completed_at));
    html = open.length ? `<ul class="tasks">${open.map(taskRow).join('')}</ul>` : '';
    const key = viewKey();
    html += section('Completed', done, key, !ui.showDone[key]);

    if (type === 'myday') {
      const t0 = today();
      const sugg = all.filter((t) => !t.completed_at && t.my_day !== t0 && t.due_date && t.due_date <= t0)
        .sort((a, b) => a.due_date.localeCompare(b.due_date));
      if (sugg.length) {
        html += `<section class="group suggestions"><div class="section-head static">${icon('sun')} Due today or overdue — add to My Day?</div>
          <ul class="tasks">${sugg.map((t) => taskRow(t).replace('</li>', `<button class="icon-btn add-sugg" data-action="sugg-add" title="Add to My Day">${icon('plus')}</button></li>`)).join('')}</ul></section>`;
      }
    }
  }
  $('#task-area').innerHTML = html || emptyState();
}

function chip(action, value, label, active = false) {
  return `<button class="chip ${active ? 'on' : ''}" data-action="${action}" data-value="${value}">${label}</button>`;
}

function renderDetail(force = false) {
  const el = $('#detail');
  const t = ui.selected && getTask(ui.selected);
  if (!t) {
    el.hidden = true;
    document.body.classList.remove('detail-open');
    return;
  }
  el.hidden = false;
  document.body.classList.add('detail-open');
  if (sealed(t)) { renderLocked(el, t, force); return; }
  const t0 = today();
  const inMyDay = t.my_day === t0;
  const rec = t.recurrence || { freq: '', interval: 1 };
  const perm = notify.permission();
  const notifyNote = !t.reminder_at || perm === 'granted' ? ''
    : perm === 'default'
      ? `<div class="hint warn">Reminders need notifications enabled. <button class="link-btn" data-action="enable-notify">Enable</button></div>`
      : `<div class="hint warn">Notifications are blocked or unsupported here, so this reminder won't pop up.</div>`;

  const reminderChips = t.due_date
    ? chip('rem-quick', 'due9', 'Due date 9:00') + chip('rem-quick', 'd1', '1 day before') + chip('rem-quick', 'w1', '1 week before') + chip('rem-quick', 'm1', '1 month before')
    : chip('rem-quick', 'tom9', 'Tomorrow 9:00') + chip('rem-quick', 'mon9', 'Next Monday 9:00');

  safeSet(el, `
    <div class="detail-head">
      <button class="icon-btn" data-action="close-detail" aria-label="Close">${icon('back', 'only-mobile-ic')}${icon('x', 'only-desktop-ic')}</button>
      <span class="muted small">${t.completed_at ? 'Completed' : ''}</span>
      ${lock.isLocked(t)
        ? `<button class="btn small ghost" data-action="remove-lock" title="Store this task without a password">${icon('unlock')} Remove lock</button>
           <button class="btn small" data-action="relock" title="Lock it again now">${icon('lock')} Lock</button>`
        : `<button class="icon-btn" data-action="lock-task" title="Lock with a password">${icon('lock')}</button>
           <button class="icon-btn" data-action="delete-task" title="Delete task">${icon('trash')}</button>`}
    </div>
    ${lock.isLocked(t) ? `<div class="lock-banner">${icon('unlock')} Unlocked on this device until you close it. Changes are saved encrypted.</div>` : ''}
    <div class="detail-scroll">
      <div class="card title-card ${t.completed_at ? 'done' : ''}">
        <div class="title-row">
          <button class="check big" data-action="toggle" data-id="${t.id}" aria-label="Toggle done">${icon('check')}</button>
          <textarea class="title-input" data-field="title" rows="1">${esc(t.title)}</textarea>
          <button class="star ${t.important ? 'on' : ''}" data-action="star" data-id="${t.id}" aria-label="Important">${icon('star')}</button>
        </div>
        <ul class="steps">
          ${t.steps.map((s) => `<li class="${s.done ? 'done' : ''}">
            <button class="check small" data-action="step-toggle" data-step="${s.id}">${icon('check')}</button>
            <input data-field="step-title" data-step="${s.id}" value="${esc(s.title)}">
            <button class="icon-btn tiny" data-action="step-delete" data-step="${s.id}" aria-label="Remove step">${icon('x')}</button></li>`).join('')}
        </ul>
        <div class="add-step">${icon('plus')}<input data-field="step-new" placeholder="${t.steps.length ? 'Next step' : 'Add step'}"></div>
      </div>

      <button class="card row-btn ${inMyDay ? 'on' : ''}" data-action="${inMyDay ? 'myday-remove' : 'myday-add'}">
        ${icon('sun')} <span>${inMyDay ? 'Added to My Day' : 'Add to My Day'}</span>${inMyDay ? icon('x', 'end') : ''}
      </button>

      <div class="card">
        <div class="field-label">${icon('flag')} Priority</div>
        <div class="seg">${PRIORITY.map((p, i) => `<button class="seg-btn p${i} ${t.priority === i ? 'on' : ''}" data-action="set-priority" data-value="${i}">${p}</button>`).join('')}</div>
      </div>

      <div class="card">
        <div class="field-label">${icon('clock')} Time needed ${t.estimate_min ? `<span class="muted">· ${fmtDur(t.estimate_min)}</span>` : ''}</div>
        <div class="chips">${ESTIMATES.map((m) => chip('set-estimate', m, fmtDur(m), t.estimate_min === m)).join('')}</div>
        <div class="field-row"><input data-field="estimate" placeholder="Other: 20m, 1.5h, 3h 15m" value="${t.estimate_min && !ESTIMATES.includes(t.estimate_min) ? fmtDur(t.estimate_min) : ''}">
          ${t.estimate_min ? `<button class="icon-btn tiny" data-action="estimate-clear" aria-label="Clear time needed">${icon('x')}</button>` : ''}</div>
      </div>

      <div class="card">
        <div class="field-label">${icon('calendar')} Due ${t.due_date ? `<span class="muted">· ${dueLabel(t.due_date)} ${distanceLabel(t.due_date) ? '· ' + distanceLabel(t.due_date) : ''}</span>` : ''}</div>
        <div class="field-row"><input type="date" data-field="due" value="${t.due_date || ''}">
          ${t.due_date ? `<button class="icon-btn tiny" data-action="due-clear" aria-label="Clear due date">${icon('x')}</button>` : ''}</div>
        <div class="chips">${chip('due-quick', 'today', 'Today', t.due_date === t0)}${chip('due-quick', 'tomorrow', 'Tomorrow')}${chip('due-quick', 'nextweek', 'Next week')}${chip('due-quick', 'nextmonth', 'Next month')}${chip('due-quick', 'in3m', 'In 3 months')}${chip('due-quick', 'nextyear', 'Next year')}</div>
      </div>

      <div class="card">
        <div class="field-label">${icon('bell')} Reminder ${t.reminder_at ? `<span class="muted">· ${formatReminder(t.reminder_at)}</span>` : ''}</div>
        <div class="field-row"><input type="datetime-local" data-field="reminder" value="${isoToLocalInput(t.reminder_at)}">
          ${t.reminder_at ? `<button class="icon-btn tiny" data-action="rem-clear" aria-label="Clear reminder">${icon('x')}</button>` : ''}</div>
        <div class="chips">${reminderChips}</div>
        ${notifyNote}
      </div>

      <div class="card">
        <div class="field-label">${icon('repeat')} Repeat ${t.recurrence ? `<span class="muted">· ${recurrenceLabel(t.recurrence)}</span>` : ''}</div>
        <div class="field-row">
          <select data-field="repeat-freq">
            ${[['', 'Never'], ['daily', 'Daily'], ['weekdays', 'Weekdays'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly']]
              .map(([v, l]) => `<option value="${v}" ${rec.freq === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          ${t.recurrence && t.recurrence.freq !== 'weekdays' ? `<label class="inline">every <input type="number" min="1" max="99" data-field="repeat-interval" value="${rec.interval || 1}"></label>` : ''}
        </div>
        ${t.recurrence ? `<div class="hint">Completing it creates the next one${t.due_date ? '' : ' (counted from the day you complete it)'}.</div>` : ''}
      </div>

      <div class="card">
        <div class="field-label">${icon('list')} List</div>
        <select data-field="list">
          <option value="">Tasks</option>
          ${store.lists().map((l) => `<option value="${l.id}" ${t.list_id === l.id ? 'selected' : ''}>${l.emoji ? esc(l.emoji) + ' ' : ''}${esc(l.name)}</option>`).join('')}
        </select>
      </div>

      <div class="card">
        <div class="field-label">${icon('link')} Links</div>
        <ul class="links">${t.links.map((l, i) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label || l.url)}</a>
          <button class="icon-btn tiny" data-action="link-delete" data-index="${i}" aria-label="Remove link">${icon('x')}</button></li>`).join('')}</ul>
        <div class="add-step">${icon('plus')}<input data-field="link-new" placeholder="Paste a link and press Enter" inputmode="url"></div>
      </div>

      <div class="card">
        <div class="field-label">${icon('note')} Notes</div>
        <textarea class="notes" data-field="notes" rows="5" placeholder="Add notes">${esc(t.notes)}</textarea>
      </div>

      <div class="muted small center">Created ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(t.created_at))}</div>
    </div>`, force);
  autosize(el.querySelector('.title-input'));
}

function renderLocked(el, t, force) {
  const bits = [];
  if (t.due_date) bits.push(`${icon('calendar')} ${dueLabel(t.due_date)}`);
  if (t.reminder_at && !t.completed_at) bits.push(`${icon('bell')} ${formatReminder(t.reminder_at)}`);
  safeSet(el, `
    <div class="detail-head">
      <button class="icon-btn" data-action="close-detail" aria-label="Close">${icon('back', 'only-mobile-ic')}${icon('x', 'only-desktop-ic')}</button>
      <span class="muted small">${t.completed_at ? 'Completed' : ''}</span>
      <span></span>
    </div>
    <div class="detail-scroll">
      <form class="card lock-card" id="unlock-form" autocomplete="off">
        <div class="lock-glyph">${icon('lock')}</div>
        <h2>This task is locked</h2>
        <p class="muted small">Its title, notes, steps and links are encrypted. Enter the password to open it.</p>
        <input type="password" id="unlock-password" placeholder="Password" autocomplete="off" required>
        <div class="error" id="unlock-error" role="alert"></div>
        <button type="submit" class="btn primary block">${icon('unlock')} Unlock</button>
      </form>
      ${bits.length ? `<div class="muted small center lock-meta">${bits.join(' · ')}</div>` : ''}
    </div>`, force);
  if (force) setTimeout(() => el.querySelector('#unlock-password')?.focus(), 50);
}

function autosize(ta) {
  if (!ta) return;
  ta.style.height = 'auto';
  ta.style.height = ta.scrollHeight + 'px';
}

function renderAll(viewChanged = false) {
  renderSidebar();
  renderHead();
  renderTasks();
  renderDetail();
  if (viewChanged) $('#task-area').scrollTop = 0;
}

// ---------- actions ----------

function openTask(id) {
  if (ui.selected && ui.selected !== id) lock.relock(ui.selected);
  ui.selected = id;
  renderTasks();
  renderDetail(true);
}

function closeDetail() {
  if (ui.selected) lock.relock(ui.selected);
  ui.selected = null;
  renderTasks();
  renderDetail();
}

function nextWeekday(day) { // 1 = Monday
  const d = new Date();
  d.setDate(d.getDate() + (((day - d.getDay() + 7) % 7) || 7));
  return d;
}

function quickDue(v) {
  const t0 = today();
  return {
    today: t0, tomorrow: addDays(t0, 1), nextweek: todayStrOf(nextWeekday(1)),
    nextmonth: addMonths(t0, 1), in3m: addMonths(t0, 3), nextyear: addMonths(t0, 12),
  }[v];
}
const todayStrOf = toDateStr;

function quickReminder(v, t) {
  const at9 = (dateStr) => { const d = parseDate(dateStr); d.setHours(9, 0, 0, 0); return d; };
  let d;
  if (v === 'due9') d = at9(t.due_date);
  if (v === 'd1') d = at9(addDays(t.due_date, -1));
  if (v === 'w1') d = at9(addDays(t.due_date, -7));
  if (v === 'm1') d = at9(addMonths(t.due_date, -1));
  if (v === 'tom9') d = at9(addDays(today(), 1));
  if (v === 'mon9') d = at9(todayStrOf(nextWeekday(1)));
  return d.toISOString();
}

async function askNotify() {
  await notify.requestPermission();
  renderSidebar();
  renderDetail(true);
}

function addTask(title) {
  title = title.trim();
  if (!title) return;
  const f = { title };
  const v = ui.view;
  if (v.type === 'myday') f.my_day = today();
  if (v.type === 'important') f.important = true;
  if (v.type === 'planned') f.due_date = today();
  if (v.type === 'list') f.list_id = v.id;
  store.createTask(f);
}

function normalizeUrl(raw) {
  let s = raw.trim();
  if (!s) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : null;
  } catch { return null; }
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const row = el.closest('[data-id]');
  const id = el.dataset.id || row?.dataset.id || ui.selected;
  const t = id && getTask(id);
  const sel = ui.selected && getTask(ui.selected);

  switch (action) {
    case 'nav': setView(el.dataset.view === 'list' ? { type: 'list', id: el.dataset.id } : { type: el.dataset.view }); break;
    case 'menu': document.body.classList.add('drawer-open'); break;
    case 'scrim': document.body.classList.remove('drawer-open'); break;
    case 'toggle':
      if (sealed(store.getTask(id))) openTask(id); // locked: needs the password first
      else store.toggleComplete(id);
      break;
    case 'star': updateTask(id, { important: !t.important }); break;
    case 'lock-task': openLockDialog(); break;
    case 'relock': lock.relock(sel.id); renderTasks(); renderDetail(true); break;
    case 'remove-lock':
      if (confirm('Remove the lock? The task will be stored without a password again.')) {
        lock.removeLock(sel.id).then(() => { renderTasks(); renderDetail(true); });
      }
      break;
    case 'open': openTask(id); break;
    case 'sugg-add': updateTask(id, { my_day: today() }); break;
    case 'close-detail': closeDetail(); break;
    case 'toggle-section': {
      const k = el.dataset.key;
      ui.showDone[k] = !ui.showDone[k];
      localStorage.setItem('dailylife.showDone', JSON.stringify(ui.showDone));
      renderTasks();
      break;
    }
    case 'delete-task':
      if (lock.isLocked(sel)) { alert('This task is locked. Unlock it and remove the lock before deleting it.'); break; }
      if (confirm(`Delete “${sel.title}”?`)) { store.deleteTask(sel.id); closeDetail(); }
      break;
    case 'myday-add': updateTask(sel.id, { my_day: today() }); break;
    case 'myday-remove': updateTask(sel.id, { my_day: null }); break;
    case 'set-priority': updateTask(sel.id, { priority: Number(el.dataset.value) }); break;
    case 'set-estimate': {
      const m = Number(el.dataset.value);
      updateTask(sel.id, { estimate_min: sel.estimate_min === m ? null : m });
      break;
    }
    case 'estimate-clear': updateTask(sel.id, { estimate_min: null }); break;
    case 'due-quick': updateTask(sel.id, { due_date: quickDue(el.dataset.value) }); break;
    case 'due-clear': updateTask(sel.id, { due_date: null }); break;
    case 'rem-quick': updateTask(sel.id, { reminder_at: quickReminder(el.dataset.value, sel) }); break;
    case 'rem-clear': updateTask(sel.id, { reminder_at: null }); break;
    case 'step-toggle':
      updateTask(sel.id, { steps: sel.steps.map((s) => (s.id === el.dataset.step ? { ...s, done: !s.done } : s)) });
      break;
    case 'step-delete': updateTask(sel.id, { steps: sel.steps.filter((s) => s.id !== el.dataset.step) }); break;
    case 'link-delete': updateTask(sel.id, { links: sel.links.filter((_, i) => i !== Number(el.dataset.index)) }); break;
    case 'rename-list': {
      const l = store.getList(ui.view.id);
      const name = prompt('Rename list', l.name);
      if (name && name.trim()) store.updateList(l.id, { name: name.trim() });
      break;
    }
    case 'delete-list': {
      const l = store.getList(ui.view.id);
      const n = store.tasks().filter((x) => x.list_id === l.id && !x.locked).length;
      const nl = store.tasks().filter((x) => x.list_id === l.id && x.locked).length;
      const keep = nl ? ` ${nl} locked task${nl === 1 ? '' : 's'} will move to Tasks.` : '';
      if (confirm(`Delete list “${l.name}”${n ? ` and its ${n} task${n === 1 ? '' : 's'}` : ''}?${keep}`)) {
        store.deleteList(l.id);
        setView({ type: 'myday' });
      }
      break;
    }
    case 'open-auth': openAuth(); break;
    case 'sign-out': if (confirm('Sign out? Your tasks stay in the cloud and come back when you sign in.')) store.signOut(); break;
    case 'enable-notify': askNotify(); break;
  }
});

document.addEventListener('change', (e) => {
  const f = e.target.dataset.field;
  if (!f) return;
  const v = e.target.value;
  const sel = ui.selected && getTask(ui.selected);
  switch (f) {
    case 'sort':
      ui.sort[viewKey()] = v;
      localStorage.setItem('dailylife.sort', JSON.stringify(ui.sort));
      renderTasks();
      break;
    case 'title': if (v.trim()) updateTask(sel.id, { title: v.trim().replace(/\s*\n\s*/g, ' ') }); break;
    case 'notes': updateTask(sel.id, { notes: v }); break;
    case 'estimate': {
      const m = parseDur(v);
      if (m === null) updateTask(sel.id, { estimate_min: null });
      else if (Number.isFinite(m) && m > 0 && m <= 100000) updateTask(sel.id, { estimate_min: m });
      else { e.target.classList.add('invalid'); setTimeout(() => e.target.classList.remove('invalid'), 800); }
      break;
    }
    case 'due': updateTask(sel.id, { due_date: v || null }); break;
    case 'reminder': updateTask(sel.id, { reminder_at: localInputToIso(v) }); break;
    case 'repeat-freq':
      updateTask(sel.id, { recurrence: v ? { freq: v, interval: sel.recurrence?.interval || 1 } : null });
      renderDetail(true);
      break;
    case 'repeat-interval':
      updateTask(sel.id, { recurrence: { ...sel.recurrence, interval: Math.max(1, Number(v) || 1) } });
      break;
    case 'list': updateTask(sel.id, { list_id: v || null }); break;
    case 'step-title':
      updateTask(sel.id, { steps: sel.steps.map((s) => (s.id === e.target.dataset.step ? { ...s, title: v } : s)) });
      break;
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'search') {
    ui.query = e.target.value.trim();
    renderHead();
    renderTasks();
    renderSidebar();
  }
  if (e.target.classList.contains('title-input')) autosize(e.target);
});

document.addEventListener('keydown', (e) => {
  const tgt = e.target;
  const f = tgt.dataset?.field;
  const sel = ui.selected && getTask(ui.selected);

  if (e.key === 'Enter' && tgt.id === 'add-input') {
    addTask(tgt.value);
    tgt.value = '';
    return;
  }
  if (e.key === 'Enter' && tgt.id === 'new-list') {
    const name = tgt.value.trim();
    if (name) {
      // A leading emoji becomes the list icon: "🏠 Home" -> emoji 🏠, name Home.
      const m = name.match(/^(\p{Extended_Pictographic}️?)\s*(.+)$/u);
      const l = m ? store.createList(m[2], m[1]) : store.createList(name);
      tgt.value = '';
      tgt.blur();
      setView({ type: 'list', id: l.id });
    }
    return;
  }
  if (e.key === 'Enter' && f === 'step-new' && tgt.value.trim()) {
    updateTask(sel.id, { steps: [...sel.steps, { id: crypto.randomUUID(), title: tgt.value.trim(), done: false }] });
    renderDetail(true);
    $('#detail [data-field="step-new"]').focus();
    return;
  }
  if (e.key === 'Enter' && f === 'link-new') {
    const url = normalizeUrl(tgt.value);
    if (url) {
      let label = url;
      try { const u = new URL(url); label = u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname : ''); } catch {}
      updateTask(sel.id, { links: [...sel.links, { url, label }] });
      renderDetail(true);
      $('#detail [data-field="link-new"]').focus();
    } else {
      tgt.classList.add('invalid');
      setTimeout(() => tgt.classList.remove('invalid'), 800);
    }
    return;
  }
  if (e.key === 'Enter' && (f === 'title') && !e.shiftKey) { e.preventDefault(); tgt.blur(); return; }
  if (e.key === 'Enter' && (f === 'step-title' || f === 'estimate')) { tgt.blur(); return; }

  const typing = tgt.matches?.('input, textarea, select');
  if (e.key === 'Escape') {
    if (typing) tgt.blur();
    else if (ui.selected) closeDetail();
    else document.body.classList.remove('drawer-open');
  }
  if (!typing && (e.key === 'n' || e.key === '/')) {
    e.preventDefault();
    (e.key === '/' ? $('#search') : $('#add-input')).focus();
  }
});

// ---------- notes preview on hover ----------
// Hovering a task that has notes shows them in a small card, without opening the task.

const notePop = document.createElement('div');
notePop.id = 'note-pop';
notePop.hidden = true;
document.body.append(notePop);
let popTimer = null;
let popFor = null;

function hideNotePop() {
  clearTimeout(popTimer);
  popFor = null;
  notePop.hidden = true;
}

function showNotePop(row) {
  const t = getTask(row.dataset.id);
  if (!t || !t.notes || sealed(t)) return;
  notePop.innerHTML = `<div class="note-pop-title">${icon('note')} ${esc(t.title)}</div><div class="note-pop-body"></div>`;
  notePop.querySelector('.note-pop-body').textContent = t.notes.length > 1200 ? t.notes.slice(0, 1200) + '…' : t.notes;
  notePop.hidden = false;
  const r = row.querySelector('.task-body').getBoundingClientRect();
  const w = Math.min(420, window.innerWidth - 24);
  const left = Math.max(12, Math.min(r.left, window.innerWidth - w - 12));
  const h = notePop.offsetHeight;
  const below = r.bottom + 6;
  const top = below + h > window.innerHeight - 12 ? Math.max(12, r.top - h - 6) : below;
  Object.assign(notePop.style, { left: `${left}px`, top: `${top}px`, width: `${w}px` });
}

if (matchMedia('(hover: hover)').matches) {
  document.addEventListener('mouseover', (e) => {
    const row = e.target.closest?.('#task-area .task');
    if (!row) { if (popFor) hideNotePop(); return; }
    if (row.dataset.id === popFor) return;
    hideNotePop();
    popFor = row.dataset.id;
    popTimer = setTimeout(() => showNotePop(row), 350);
  });
  document.addEventListener('mousedown', hideNotePop);
  document.addEventListener('scroll', hideNotePop, true);
  window.addEventListener('blur', hideNotePop);
}

// ---------- lock dialogs ----------

function openLockDialog() {
  const d = $('#lock-dialog');
  $('#lock-error').textContent = '';
  $('#lock-form').reset();
  d.showModal();
}

$('#lock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pw = $('#lock-password').value;
  const err = $('#lock-error');
  if (pw.length < 4) { err.textContent = 'Use at least 4 characters.'; return; }
  if (pw !== $('#lock-password2').value) { err.textContent = 'The passwords don\'t match.'; return; }
  const btn = e.submitter;
  btn.disabled = true;
  try {
    await lock.lock(ui.selected, pw);
    $('#lock-dialog').close();
    $('#lock-form').reset(); // don't leave the password sitting in the page
    renderTasks();
    renderDetail(true);
  } catch (ex) {
    err.textContent = ex.message || String(ex);
  } finally {
    btn.disabled = false;
  }
});
$('#lock-cancel').addEventListener('click', () => { $('#lock-form').reset(); $('#lock-dialog').close(); });

document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'unlock-form') return;
  e.preventDefault();
  const input = $('#unlock-password');
  const btn = e.target.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    await lock.unlock(ui.selected, input.value);
    renderTasks();
    renderDetail(true);
  } catch (ex) {
    $('#unlock-error').textContent = ex.message || String(ex);
    input.select();
    btn.disabled = false;
  }
});

// ---------- auth dialog ----------

function openAuth() {
  const d = $('#auth');
  $('#auth-error').textContent = '';
  d.showModal();
}

$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mode = e.submitter?.value || 'signin';
  const email = $('#auth-email').value.trim();
  const password = $('#auth-password').value;
  const err = $('#auth-error');
  err.textContent = '';
  e.submitter.disabled = true;
  try {
    if (mode === 'signup') {
      const r = await store.signUp(email, password);
      if (r.needsConfirmation) { err.textContent = 'Check your email to confirm the account, then sign in here.'; return; }
    } else {
      await store.signIn(email, password);
    }
    $('#auth').close();
  } catch (ex) {
    err.textContent = ex.message || String(ex);
  } finally {
    e.submitter.disabled = false;
  }
});
$('#auth-cancel').addEventListener('click', () => $('#auth').close());

// ---------- boot ----------

// Opening the app from a reminder notification jumps to that task.
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type === 'open-task' && getTask(e.data.taskId)) openTask(e.data.taskId);
});

// Re-render at midnight-ish so "Today", My Day and Overdue roll over.
let lastDay = today();
setInterval(() => { if (today() !== lastDay) { lastDay = today(); renderAll(); } }, 60000);

// Android app: the back button closes the open panel first, then leaves the app.
if (notify.isNative && window.Capacitor) {
  const capApp = window.Capacitor.registerPlugin ? window.Capacitor.registerPlugin('App') : window.Capacitor.Plugins?.App;
  capApp?.addListener('backButton', () => {
    if (document.body.classList.contains('detail-open')) closeDetail();
    else if (document.body.classList.contains('drawer-open')) document.body.classList.remove('drawer-open');
    else capApp.minimizeApp();
  });
}
notify.setOnOpenTask((id) => { if (getTask(id)) openTask(id); });

store.subscribe(() => renderAll());
notify.setOnChange(() => renderSidebar());

(async function boot() {
  await store.init();
  if (ui.view.type === 'list' && !store.getList(ui.view.id)) ui.view = { type: 'myday' };
  renderAll(true);
  notify.start();
  const qs = new URLSearchParams(location.search).get('task');
  if (qs && getTask(qs)) openTask(qs);
  if ('serviceWorker' in navigator && !notify.isNative) navigator.serviceWorker.register('sw.js').catch(console.error);
})();
