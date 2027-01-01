import { API, I18n, LOCALE, PANEL_HEADERS, api, h, idle, pulseShown, t, toast, clockNow, wallNow, wallShift, wallTime } from '../main.js';
import { W } from '../registry.js';
import { every } from './helpers.js';
import { createTaskLists } from './task-lists.js';

// ---------------------------------------------------------------- Task board: Trello, GitHub, Microsoft To Do, Jira, Linear or Todoist
// Microsoft boards fetch only their chosen view while visible. Dates are calendar days, not Trello timestamps.
// Other visible To Do / Todoist boards pick up a change on their next update. Hidden boards wait until shown.
let todoVersion = 0;
let todoistVersion = 0;
const VIEWS = new Map([['all', 'All tasks'], ['today', 'Due today'], ['important', 'Important'],
  ['planned', 'Planned'], ['completed', 'Completed']]);
const TODOIST_VIEWS = new Map([['inbox', 'Inbox'], ['today', 'Due today'], ['planned', 'Planned'], ['all', 'All tasks']]);

// The agent reads the open cards assigned to the user (Settings › General › Trello, docs/TRELLO.md), read-only, every five
// minutes while a widget or a rule uses them, so the widget reads /api/trello: each card's id, title, due date, whether
// it is done, its board, list and labels. Never a description, a comment, a member or a link. With "open" on, a tap asks
// the agent to open the card on the computer by its id; the agent opens only the link it read itself.

// Trello's label colours (its own names; "_dark" and "_light" share the base colour here)
const COLORS = { green: '#4bce97', yellow: '#e2b203', orange: '#fea362', red: '#f87168', purple: '#9f8fef', blue: '#579dff',
  sky: '#6cc3e0', lime: '#94c748', pink: '#e774bb', black: '#8590a2' };

export function labelColor(name) {
  return COLORS[String(name || '').replace(/_(dark|light)$/, '')] || null;
}

/** The boards a widget lists (its "boards" option), lower case; empty = every board. */
export function listedBoards(text) {
  return String(text ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/** Which group a card goes in, on the panel's clock: overdue, today, soon (the next 7 days), later or none (no due date). */
export function dueGroup(card, now = clockNow()) {
  if (card.due == null) return 'none';
  if (card.date) { // a day without a time: compared as a day, whatever the clocks do in between
    const today = wallTime(now); today.setHours(12, 0, 0, 0);
    const days = Math.round((new Date(card.date + 'T12:00').getTime() - today.getTime()) / 86_400_000);
    return days < 0 && !card.done ? 'overdue' : days <= 0 ? 'today' : days <= 6 ? 'soon' : 'later';
  }
  const due = wallTime(card.due).getTime(), end = wallTime(now); end.setHours(24, 0, 0, 0);
  if (card.due < now && !card.done) return 'overdue';
  if (due < end.getTime()) return 'today';
  end.setDate(end.getDate() + 6); // days, not hours: the clocks may change in between
  return due < end.getTime() ? 'soon' : 'later';
}

/** The cards a widget shows, in the agent's order (soonest first): its boards, done ones and undated ones only if asked. */
export function shownCards(cards, o, listed = listedBoards(o.boards)) {
  return (Array.isArray(cards) ? cards : []).filter((c) =>
    (o.showDone === true || !c.done) && (o.noDue !== false || c.due != null)
    && (!listed.length || listed.some((b) => String(c.board || '').toLowerCase().includes(b))));
}

/** The time for a card due today (also one already past today), else the day and month. */
function when(card) {
  if (card.due == null) return '';
  if (card.date) return new Date(card.date + 'T12:00').toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
  const d = wallTime(card.due);
  return d.toDateString() === wallNow().toDateString()
    ? d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
}

function svgIcon(pathD, size = 14) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', pathD);
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '1.8');
  p.setAttribute('stroke-linecap', 'round');
  p.setAttribute('stroke-linejoin', 'round');
  svg.append(p);
  return svg;
}

const CHECK_ICON = 'M3.5 8.5L6.5 11.5L12.5 4.8';
const OPEN_ICON = 'M6.5 3.5H4a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V9.5M9.5 2.5h4v4M13.3 2.7L7.5 8.5';

function todoistPriorityClass(priority) {
  return priority === 4 ? 'td-p1' : priority === 3 ? 'td-p2' : priority === 2 ? 'td-p3' : 'td-p4';
}

function todoistPriorityTag(priority) {
  return priority === 4 ? 'P1' : priority === 3 ? 'P2' : priority === 2 ? 'P3' : '';
}

function todoistRow(card, canOpen, open, askComplete, pending) {
  const group = dueGroup(card);
  const pClass = todoistPriorityClass(card.priority);
  const pTag = todoistPriorityTag(card.priority);
  const hasCheck = !!(askComplete && card.task && !card.done);
  const canOpenRow = !!(canOpen && card.task);
  const busy = hasCheck && pending.has(card.task);
  const dueText = card.done ? '✓' : when(card);

  const meta = h('span', 'td-meta',
    h('span', 'tb-where', card.list),
    pTag ? h('span', `td-prio ${pClass}`, pTag) : null);
  const main = h('span', 'tb-main',
    h('span', 'tb-name', card.star ? '★ ' + card.name : card.name),
    meta);
  const due = dueText ? h('span', 'tb-due td-due', dueText) : null;
  const openHint = canOpenRow ? h('span', 'td-open-hint', svgIcon(OPEN_ICON, 12)) : null;

  let el;
  if (hasCheck && canOpenRow) {
    // Keep complete button and open-task button as siblings so interactive controls are never nested.
    const btn = h('button', 'tb-row-btn td-content-btn', main, due, openHint);
    btn.type = 'button';
    btn.dataset.card = card.task;
    btn.onclick = () => open(card);
    el = h('div', `tb-row td-row ${pClass} tb-${group}${card.done ? ' tb-done' : ''}${busy ? ' td-completing' : ''}`, btn);
  } else if (canOpenRow) {
    el = h('button', `tb-row td-row ${pClass} tb-${group}${card.done ? ' tb-done' : ''}`, main, due, openHint);
    el.type = 'button';
    el.dataset.card = card.task;
    el.onclick = () => open(card);
  } else {
    el = h('div', `tb-row td-row ${pClass} tb-${group}${card.done ? ' tb-done' : ''}${busy ? ' td-completing' : ''}`, main, due);
  }

  if (hasCheck) {
    const tick = h('button', `tb-check td-done-btn ${pClass}`, h('span', 'td-ring', svgIcon(CHECK_ICON, 13)));
    tick.type = 'button';
    tick.setAttribute('role', 'checkbox');
    tick.setAttribute('aria-checked', busy ? 'true' : 'false');
    tick.dataset.task = card.task;
    tick.setAttribute('aria-label', t('todo.complete') + ' · ' + card.name);
    tick.disabled = busy;
    tick.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      askComplete(card, el, tick);
    };
    el.prepend(tick);
  }
  return el;
}

function row(card, canOpen, open, complete, pending) {
  const group = dueGroup(card);
  const labels = h('span', 'tb-labels', ...(card.labels || []).slice(0, 4).map((l) => {
    const dot = h('span', 'tb-label');
    const c = labelColor(l.color);
    if (c) dot.style.background = c;
    if (l.name) dot.title = l.name;
    return dot;
  }));
  const el = h(canOpen ? 'button' : 'div', `tb-row tb-${group}${card.done ? ' tb-done' : ''}`,
    labels,
    h('span', 'tb-main', h('span', 'tb-name', card.star ? '★ ' + card.name : card.name), h('span', 'tb-where', card.board ? `${card.board} · ${card.list}` : card.list)),
    h('span', 'tb-due', card.done ? '✓' : when(card)));
  if (complete && card.task && !card.done) {
    const tick = h('input', 'tb-check');
    tick.type = 'checkbox';
    tick.dataset.task = card.task;
    tick.setAttribute('aria-label', t('todo.complete') + ' · ' + card.name);
    tick.disabled = pending.has(card.task);
    tick.onclick = (event) => {
      event.preventDefault();
      tick.disabled = true;
      complete(card.task);
    };
    el.prepend(tick);
  }
  if (card.id) el.dataset.card = card.id;
  if (canOpen) { el.type = 'button'; el.onclick = () => open(card); }
  return el;
}

/** A Jira or Linear issue as a card: its due date is a day without a time, as in To Do. */
const issueCard = (i) => ({ id: i.key, name: i.summary, date: i.due, list: [i.key, i.status, i.priority].filter(Boolean).join(' · ') });

W.trello = {
  needs: ['tick'],
  create(box, { o, w, page }) {
    if (o.source === 'github') return createTaskLists(box, { o, w, page });
    const todo = o.source === 'todo';
    const todoist = o.source === 'todoist';
    const issues = o.source === 'jira' || o.source === 'linear'; // docs/JIRA.md, docs/LINEAR.md: the same answers under their own names
    if (todoist) box.classList.add('td');
    const mine = '?widget=' + encodeURIComponent(page.id + '/' + w.id);
    const path = todo ? '/todo' + mine : todoist ? '/todoist' + mine : issues ? `/${o.source}` + mine : '/trello';
    const listed = listedBoards(o.boards);
    let data = null, failed = false, lastKey = '', busy = false;
    const heading = todo ? I18n.tc(VIEWS.get(o.view) || 'All tasks')
      : todoist ? I18n.tc(TODOIST_VIEWS.get(o.todoistView) || 'Inbox')
      : t('w.trello.title');
    const title = h('div', 'w-title', todo || todoist ? h('span', 'tb-heading', heading) : heading, h('span', 'w-sub', ''));
    const body = h('div', 'tb-body');
    box.append(title, body);
    const pending = new Set();
    let revision = 0, seenVersion = todo ? todoVersion : todoistVersion;
    const load = async (force = false) => {
      const current = ++revision;
      try {
        const result = await api(force ? path + '&refresh=true' : path, 'GET', todo || todoist ? 20000 : 8000);
        if (current === revision) { data = result; failed = false; }
      } catch {
        if (current === revision) failed = true;
        return false;
      }
    };
    const complete = async (task) => {
      if (pending.has(task)) return;
      pending.add(task);
      try {
        if (todoist) {
          const list = data?.list || '';
          await api('/todoist/complete' + mine + '&task=' + encodeURIComponent(task) + '&list=' + encodeURIComponent(list), 'POST', 20000);
        } else {
          await api('/todo/complete' + mine + '&task=' + encodeURIComponent(task), 'POST', 20000);
        }
      } catch {
        toast(t('sess.failed'), 'err');
      } finally {
        pending.delete(task);
        // Refresh even after a lost reply. Never repeat a write automatically.
        if (todoist) todoistVersion++;
        else todoVersion++;
        if (visible()) readTasks();
      }
    };
    const open = async (card = null) => {
      if (busy) return;
      busy = true;
      if (todoist) {
        const list = data?.list || '';
        const q = card?.task ? '&task=' + encodeURIComponent(card.task) + '&list=' + encodeURIComponent(list) : '';
        try { await api('/todoist/open' + mine + q, 'POST', 8000); toast(t('w.trello.opening'), 'ok'); }
        catch (e) {
          toast(t(e.status ? 'w.todoist.openFailed' : 'panel.pcNoAnswer'), 'err');
          if (e.status && card && !stopped) await readTasks();
        }
        finally { busy = false; }
        return;
      }
      if (issues) {
        // only the key and the list it is on go back: the agent makes the address itself, for an issue of its own list
        const list = data?.list || '';
        try { await api(`/${o.source}/open` + mine + '&key=' + encodeURIComponent(card.id) + '&list=' + encodeURIComponent(list), 'POST', 8000); toast(t('w.trello.opening'), 'ok'); }
        catch (e) {
          toast(t(e.status ? 'w.jira.openFailed' : 'panel.pcNoAnswer'), 'err');
          if (e.status) { await load(); render(); } // the list may be another site's or account's by now
        }
        finally { busy = false; }
        return;
      }
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 8000);
      try {
        const r = await fetch(`${API}/trello/open?id=${encodeURIComponent(card.id)}&page=${encodeURIComponent(page?.id || '')}&widget=${encodeURIComponent(w?.id || '')}`, { method: 'POST', cache: 'no-store', headers: PANEL_HEADERS, signal: ctl.signal });
        const j = await r.json().catch(() => ({}));
        if (r.ok) toast(t('w.trello.opening'), 'ok');
        else toast(j.error || t('w.trello.openFailed'), 'err');
      } catch (_) { toast(t('panel.pcNoAnswer'), 'err'); }
      finally { clearTimeout(timer); busy = false; }
    };
    let closeDialog = null;
    const askComplete = (card, rowEl, tickEl) => {
      if (pending.has(card.task)) return;
      if (closeDialog) closeDialog(false);
      const backdrop = h('div', 'td-modal-backdrop');
      const dialog = h('div', 'td-modal');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      const headingEl = h('h2', 'td-modal-title', t('w.todoist.confirmComplete'));
      const headingId = 'td-confirm-' + Math.random().toString(36).slice(2, 8);
      headingEl.id = headingId;
      dialog.setAttribute('aria-labelledby', headingId);

      const subParts = [card.list, when(card)].filter(Boolean);
      const taskNameEl = h('div', 'td-modal-name', card.name);
      taskNameEl.id = headingId + '-task';
      const taskPreview = h('div', 'td-modal-task',
        taskNameEl,
        subParts.length ? h('div', 'td-modal-sub', subParts.join(' · ')) : null);
      taskPreview.tabIndex = 0;
      taskPreview.setAttribute('role', 'region');
      taskPreview.setAttribute('aria-labelledby', taskNameEl.id);

      const cancelBtn = h('button', 'td-modal-btn td-btn-cancel', t('s.cancel'));
      cancelBtn.type = 'button';
      const confirmBtn = h('button', 'td-modal-btn td-btn-primary', t('todo.complete'));
      confirmBtn.type = 'button';

      const dismiss = (restoreFocus = true) => {
        backdrop.remove();
        document.removeEventListener('keydown', onKey, true);
        if (closeDialog === dismiss) closeDialog = null;
        if (restoreFocus && tickEl?.isConnected) tickEl.focus({ preventScroll: true });
      };
      const focusables = [taskPreview, cancelBtn, confirmBtn];
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          e.stopPropagation();
          dismiss(true);
          return;
        }
        if (e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          const idx = focusables.indexOf(document.activeElement);
          const next = e.shiftKey
            ? (idx <= 0 ? focusables[focusables.length - 1] : focusables[idx - 1])
            : (idx < 0 || idx >= focusables.length - 1 ? focusables[0] : focusables[idx + 1]);
          next.focus({ preventScroll: true });
        }
      };
      cancelBtn.onclick = () => dismiss(true);
      backdrop.onclick = (e) => { if (e.target === backdrop) dismiss(true); };
      confirmBtn.onclick = () => {
        dismiss(false);
        tickEl.disabled = true;
        tickEl.setAttribute('aria-checked', 'true');
        rowEl.classList.add('td-completing');
        complete(card.task);
      };

      dialog.append(
        h('div', 'td-modal-head', h('span', 'td-modal-ico', svgIcon(CHECK_ICON, 16)), headingEl),
        taskPreview,
        h('div', 'td-modal-actions', cancelBtn, confirmBtn));
      backdrop.append(dialog);
      document.body.append(backdrop);
      document.addEventListener('keydown', onKey, true);
      closeDialog = dismiss;
      confirmBtn.focus({ preventScroll: true });
    };

    let openAppBtn = null;
    if (todoist) {
      openAppBtn = h('button', 'sl-refresh tb-open-app td-open-btn', svgIcon(OPEN_ICON, 13));
      openAppBtn.type = 'button';
      openAppBtn.hidden = true;
      openAppBtn.title = t('w.todoist.openApp');
      openAppBtn.setAttribute('aria-label', openAppBtn.title);
      openAppBtn.onclick = () => open(null);
    }
    const render = () => {
      // the minute in the key, so "today" becomes "overdue" without a new answer, and the time zone, known only after the first state
      const key = JSON.stringify([data, failed, Math.floor(Date.now() / 60_000), wallShift()]);
      if (key === lastKey) return;
      lastKey = key;
      const sub = title.querySelector('.w-sub');
      if (openAppBtn) openAppBtn.hidden = !(data?.enabled && data?.canOpen);
      const empty = (text, clear = false) => {
        sub.textContent = '';
        box.classList.remove('tb-alert');
        body.replaceChildren(todoist && clear
          ? h('div', 'empty td-empty', h('span', 'td-empty-ico', svgIcon(CHECK_ICON, 18)), h('span', null, text))
          : h('div', 'empty', text));
      };
      // a failed refresh never leaves the last cards up as if they were current
      if (failed || !data) { empty(t(failed ? 'w.unavailable' : 'w.loading')); return; }
      if (!data.enabled) {
        empty(todo ? t('s.idx.nav') + ' → Microsoft To Do → ' + t('todo.connect')
          : todoist ? t('w.todoist.turnOn')
          : t(issues ? `w.${o.source}.turnOn` : 'w.trello.turnOn'));
        return;
      }
      let s = data.snapshot || {};
      // the agent names what is wrong, the panel says it in its own language
      if (issues || todoist) {
        const src = todoist ? 'todoist' : o.source;
        const err = s.errorKind ? t(`w.${src}.` + (['setup', 'refused'].includes(s.errorKind) ? s.errorKind : 'failed')) : null;
        s = issues ? { ...s, cards: (s.issues || []).map(issueCard), error: err } : { ...s, error: err };
      }
      if (!s.connected && !(s.cards || []).length) { empty(s.error || t('w.loading')); return; }
      // a To Do, Todoist, Jira or Linear due date has no time: dueGroup compares its day with the one the panel shows
      const shown = todo || todoist || issues ? (s.cards || []).map(c => ({ ...c, due: c.date ? new Date(c.date + 'T12:00').getTime() : null }))
        : shownCards(s.cards, o, listed);
      const overdue = shown.filter((c) => dueGroup(c) === 'overdue').length;
      sub.textContent = overdue ? t('w.trello.overdue', { n: overdue }) : shown.length ? String(shown.length) : '';
      box.classList.toggle('tb-alert', overdue > 0);
      box.title = s.connected ? '' : s.error || '';
      if (!shown.length) { empty(t(todo || todoist || issues ? 'todo.empty' : 'w.trello.none'), true); return; }
      // this widget's own option: the agent checks it again for the widget that asks
      const canOpen = !todo && (todoist ? !!data.canOpen : (issues || o.open === true) && !!data.canOpen);
      const canComplete = todo || (todoist && !!data.canComplete);
      // the list is drawn again each minute (today becomes overdue): keep where it was scrolled to and the focused card
      // (only on the same list: another account's can have an issue with the same key)
      const last = body.querySelector('.tb-list'), from = data.list || '';
      const before = last?.dataset.list === from ? last : null;
      const top = before?.scrollTop || 0;
      const focused = before?.contains(document.activeElement) ? document.activeElement.dataset.card : null;
      const tasks = (el) => [...el.querySelectorAll('.tb-check')];
      const ticked = before ? tasks(before).indexOf(document.activeElement) : -1;
      const drawRow = todoist ? todoistRow : row;
      const onTick = canComplete ? (todoist ? askComplete : complete) : null;
      const list = h('div', todoist ? 'tb-list td-list' : 'tb-list', ...shown.map((c) => drawRow(c, canOpen, open, onTick, pending)));
      list.dataset.list = from;
      body.replaceChildren(list);
      list.scrollTop = top;
      if (ticked >= 0) { // the same task's checkbox, or the one that took its place
        const now = tasks(list), task = tasks(last)[ticked].dataset.task;
        (now.find((c) => c.dataset.task === task) || now[Math.min(ticked, now.length - 1)])?.focus({ preventScroll: true });
      }
      if (focused) list.querySelector(`[data-card="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true }); // not scrolled back to it
    };
    if (!todo && !todoist) {
      const tick = every(60_000, async () => { const ok = await load(); render(); return ok; }, 15_000);
      return { update: () => { tick(); render(); } };
    }

    const button = h('button', todoist ? 'sl-refresh tb-refresh td-icon-btn' : 'sl-refresh tb-refresh', h('span', null, '↻'));
    button.type = 'button';
    button.title = t('w.slack.refresh');
    button.setAttribute('aria-label', button.title);
    title.classList.add('tb-title');
    if (todoist) {
      title.classList.add('td-title');
      const actions = h('span', 'td-actions', openAppBtn, button);
      title.append(actions);
    } else {
      title.append(button);
    }
    let nextRead = 0, stopped = false;
    const visible = () => !stopped && !idle() && pulseShown(box);
    const readTasks = async (force = false) => {
      seenVersion = todo ? todoVersion : todoistVersion;
      nextRead = Infinity;
      button.disabled = true;
      button.classList.add('busy');
      const work = load(force);
      const current = revision;
      await work;
      if (stopped || current !== revision) return;
      button.disabled = false;
      button.classList.remove('busy');
      // A shared cache may already be nearly a minute old. Schedule from its remaining lifetime.
      const stillLoading = todoist && data?.enabled && !data?.snapshot?.connected && !data?.snapshot?.errorKind;
      nextRead = Date.now() + (failed ? 15_000 : stillLoading ? 5_000 : Math.min(60_000, data?.refreshInMs || 60_000));
      lastKey = '';
      render();
    };
    const refresh = () => { if (visible() && !button.disabled) readTasks(true); };
    button.onclick = refresh;
    window.addEventListener('phonebox-refresh', refresh);
    return {
      update: () => {
        if (!visible()) return;
        const currentVersion = todo ? todoVersion : todoistVersion;
        if (currentVersion !== seenVersion || Date.now() >= nextRead) readTasks();
        render();
      },
      destroy: () => {
        stopped = true;
        revision++;
        if (closeDialog) closeDialog(false);
        window.removeEventListener('phonebox-refresh', refresh);
      }
    };
  },
};
