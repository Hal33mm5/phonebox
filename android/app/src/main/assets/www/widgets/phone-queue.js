import { h, bridge, haptic, toast, t, en, pages, curPage, idle } from '../main.js';
import { W } from '../registry.js';

// ---------------------------------------------------------------- the phone's own music: its play queue (#1638)
// The Android app reads the queue that the phone's music app (Symfonium, for one) publishes on its media session, with the
// same notification access as the phone's music in Now playing (PhoneMediaMonitor.kt). Like that song, the queue stays on
// the phone: it is read through the bridge, never from the agent, and kept only in this widget (not in D.state, which
// Custom HTML widgets see). The panel asks only while the widget is really on screen.
const READ_EVERY_MS = 2000;

W['phone-queue'] = {
  needs: ['tick'],
  create(box, { o, page }) {
    box.classList.add('control-deck');
    const root = h('div', 'deck-list sq');
    box.append(h('div', 'w-title', o.title || en('Phone queue')), root);
    let destroyed = false, raw = undefined, readAt = -1e9, shownActive = null, again = 0;
    let scrollRaf = 0, pendingActive = null, pendingActiveEl = null;

    const available = () => !!(bridge && bridge.phoneQueue && bridge.phoneQueuePlay);
    const onScreen = () => !destroyed && !idle() && !document.body.classList.contains('night')
      && (!page || pages[curPage] === page) && !box.closest('.stack-item:not(.active)');

    const message = (text, ...extra) => root.replaceChildren(h('div', 'deck-empty', text, ...extra));

    // The switch is off: say where it is, with a button to it when this app has one (the overview's Phone music).
    const off = () => {
      if (!bridge?.openPhoneMedia) return message(t('pq.off'));
      const open = h('button', 'deck-button pq-open', t('panel.phoneMusic'));
      open.type = 'button';
      open.onclick = () => { haptic(); bridge.openPhoneMedia(); };
      message(t('pq.off'), h('br'), open);
    };

    const play = (item) => {
      haptic();
      let ok = false;
      try { ok = bridge.phoneQueuePlay(String(item.id)) === true; } catch (_) { ok = false; }
      if (!ok) toast(t('pq.failed'), 'err');
      // the app answers on its own time: read again soon, and once more in case the first reading came too early
      clearTimeout(again);
      readAt = -1e9;
      again = setTimeout(() => {
        if (onScreen()) {
          read();
          again = setTimeout(() => { if (onScreen()) read(); }, 1500);
        }
      }, 500);
    };

    const clearPendingScroll = () => {
      if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = 0; }
      pendingActive = null;
      pendingActiveEl = null;
    };

    const scrollToEl = (el) => {
      if (!el || !root.isConnected || root.clientHeight <= 0) return false;
      root.scrollTop = Math.max(0, el.offsetTop - root.offsetTop - 60);
      return true;
    };

    const render = (q) => {
      const items = Array.isArray(q.items) ? q.items : [];
      const cur = h('div', 'sq-now' + (q.playing ? ' playing' : ''),
        h('div', 'sq-txt', h('div', 'sq-label', q.app ? `${t('w.nowPlaying')} · ${q.app}` : t('w.nowPlaying')),
          h('div', 'sq-name', q.title || ''), q.artist ? h('div', 'sq-artist', q.artist) : null));
      if (!items.length) {
        root.replaceChildren(cur, h('div', 'deck-empty', t('pq.noQueue')));
        shownActive = null;
        clearPendingScroll();
        return;
      }
      const focusedId = root.contains(document.activeElement) ? document.activeElement.dataset?.id : null;
      let activeEl = null, focusEl = null;
      const rows = items.map((item) => {
        const active = q.active != null && String(item.id) === q.active;
        const b = h('button', 'sq-item' + (active ? ' active' : ''),
          h('div', 'sq-txt', h('div', 'sq-name', item.title || '—'), item.artist ? h('div', 'sq-artist', item.artist) : null));
        b.type = 'button';
        b.dataset.id = String(item.id);
        b.setAttribute('aria-label', (item.title || '—') + (item.artist ? ' · ' + item.artist : ''));
        if (active) { b.setAttribute('aria-current', 'true'); activeEl = b; }
        if (focusedId != null && b.dataset.id === focusedId) focusEl = b;
        b.onclick = () => play(item);
        return b;
      });
      root.replaceChildren(cur, h('div', 'sq-head', q.queueTitle || t('pq.queue')), ...rows);
      if (focusEl) { try { focusEl.focus({ preventScroll: true }); } catch (_) { focusEl.focus(); } }
      // bring the playing track into view once the list has layout, by scrolling the list itself (never the page around it)
      if (activeEl && q.active !== shownActive) {
        if (scrollToEl(activeEl)) {
          shownActive = q.active ?? null;
          clearPendingScroll();
        } else {
          pendingActive = q.active ?? null;
          pendingActiveEl = activeEl;
          if (!scrollRaf) {
            scrollRaf = requestAnimationFrame(() => {
              scrollRaf = 0;
              if (!destroyed && scrollToEl(pendingActiveEl)) {
                shownActive = pendingActive;
                pendingActive = null;
                pendingActiveEl = null;
              }
            });
          }
        }
      } else if (!activeEl) {
        shownActive = null;
        clearPendingScroll();
      }
    };

    const read = () => {
      readAt = performance.now();
      if (!available()) {
        if (raw === 'unavailable') return;
        raw = 'unavailable';
        // No bridge at all: a browser. A bridge without the queue calls: an app from before this widget.
        return message(bridge ? t('pq.updateApp') : t('pq.needsApp'));
      }
      let text;
      try { text = String(bridge.phoneQueue() ?? 'null'); } catch (_) { text = 'null'; }
      if (text === raw) return;
      // a finger on the list: keep it as it is until the next reading, so a tap lands on the track that was under it
      if (root.querySelector(':active')) return;
      raw = text;
      let q = null;
      try { q = JSON.parse(text); } catch (_) { q = null; }
      if (!q || typeof q !== 'object') { shownActive = null; clearPendingScroll(); return off(); }
      if (q.none) { shownActive = null; clearPendingScroll(); return message(t('pq.nothing')); }
      render(q);
    };

    if (onScreen()) read();
    return {
      update: () => {
        if (!onScreen()) return;
        if (pendingActiveEl && scrollToEl(pendingActiveEl)) {
          shownActive = pendingActive;
          clearPendingScroll();
        }
        if (performance.now() - readAt >= READ_EVERY_MS) read();
      },
      destroy: () => { destroyed = true; clearTimeout(again); clearPendingScroll(); },
    };
  },
};
