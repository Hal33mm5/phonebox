import { LOCALE, api, curPage, h, haptic, idle, pages, t, toast, tp } from '../main.js';
import { W } from '../registry.js';
import { every } from './helpers.js';

// ---------------------------------------------------------------- lights (Elgato, Philips Hue, OpenRGB)
// The agent asks the lights in Settings › Connections › Lights only while a Lights widget shows them. This reads /api/lights:
// ids, names and how each light is set, never an address. With the widget's control option on (off by default) a change goes
// back as the light's id and one value, and the agent checks the asking widget again.

const RANGES = { brightness: [1, 100, 1], temperature: [2900, 7000, 50] };
const show = { brightness: (v) => (v / 100).toLocaleString(LOCALE, { style: 'percent' }), temperature: (v) => v.toLocaleString(LOCALE, { useGrouping: false }) + ' K' };
// the agent's LightColors: it gets the name only, and these are how the names look on a screen
const COLORS = { red: '#ff3b30', orange: '#ff8a1f', yellow: '#ffd21f', green: '#34d058', cyan: '#2fd6e6', blue: '#3478ff', purple: '#9b51ff', white: '#ffffff' };
const WHOLE = ['hue:', 'rgb:']; // the row that stands for a Hue bridge's lights, or OpenRGB's, while they are not listed
const ERR = (kind) => 'w.lights.err.' + (['network', 'notLocal', 'notLight', 'hue', 'hueAgain', 'hueOther', 'openRgb', 'openRgbOther'].includes(kind) ? kind : 'network');

W.lights = {
  needs: ['tick'],
  create(box, { o, page, w }) {
    const control = o.control === true, want = String(o.light || '').trim().toLowerCase();
    const body = h('div', 'lt-body', h('div', 'empty', t('w.loading')));
    box.append(body);
    const rows = new Map(); // light id → its row, updated in place so a poll never ends a drag
    const sent = new Map(); // light id → its changes without an answer yet: they hold that light only
    const busy = (id) => sent.get(id) > 0;
    let shown = '', offered = '';
    // the profiles saved in OpenRGB: the agent sends them only to a phone with a widget that may load them
    const profiles = h('div', 'lt-profiles');
    profiles.setAttribute('role', 'group');
    profiles.setAttribute('aria-label', t('w.lights.profiles'));

    const change = async (key, path, query) => {
      haptic();
      sent.set(key, (sent.get(key) || 0) + 1);
      try {
        await api(`/lights/${path}?${new URLSearchParams({ widget: `${page.id}/${w.id}`, ...query })}`, 'POST', 10000); // a light that is off the network takes the agent a few seconds
      } catch (e) {
        toast(e.status === 429 ? tp('Too many taps. Try again in a moment.') : t(e.status ? 'w.lights.refused' : 'panel.pcNoAnswer'), 'err');
      } finally { sent.set(key, sent.get(key) - 1); }
      await load(); // what the light made of it, or its old state after a refusal
    };
    const send = (light, field, value, target = rows.get(light)?.target) =>
      change(light, `set/${encodeURIComponent(light)}`, { [field]: String(value), target: target || '' });
    const offer = (list) => {
      const key = JSON.stringify(list);
      if (key === offered) return;
      offered = key;
      if (list.length) body.append(profiles); else profiles.remove();
      profiles.replaceChildren(...list.map((p) => {
        const b = h('button', 'lt-profile', p.name);
        b.addEventListener('click', () => { if (!busy('profile')) change('profile', `profile/${encodeURIComponent(p.id)}`, {}); });
        return b;
      }));
    };

    const slider = (light, field) => {
      const input = h('input', 'lt-range ' + field), value = h('span', 'lt-value'), [min, max, step] = RANGES[field];
      Object.assign(input, { type: 'range', min, max, step });
      input.setAttribute('aria-label', t('w.lights.' + field));
      const s = { el: h('div', 'lt-slider', input, value), held: false, from: undefined };
      let finger;
      const label = () => { value.textContent = show[field](+input.value); input.setAttribute('aria-valuetext', value.textContent); };
      // window: a finger or mouse let go beside the slider ends the drag too
      const ends = ['pointerup', 'pointercancel'], end = (e) => {
        if (e.pointerId !== finger) return;
        s.held = false;
        for (const type of ends) removeEventListener(type, end, true);
      };
      // a drag is for the light it began on
      input.addEventListener('pointerdown', (e) => {
        if (s.held) return; // a second finger
        s.held = true; s.from = rows.get(light)?.target; finger = e.pointerId;
        for (const type of ends) addEventListener(type, end, true);
      });
      input.addEventListener('keydown', () => { if (!s.held) s.from = undefined; });
      input.addEventListener('input', label);
      input.addEventListener('change', () => { send(light, field, +input.value, s.from); if (!s.held) s.from = undefined; });
      s.set = (v, low = min, high = max) => {
        s.el.hidden = v == null;
        if (v == null || s.held) return;
        Object.assign(input, { min: low, max: high }); // before the value: a Hue light has its own range
        input.value = v;
        label();
      };
      return s;
    };
    const palette = (light) => {
      const el = h('div', 'lt-colors'), dots = Object.entries(COLORS).map(([name, look]) => {
        const b = h('button', 'lt-color');
        b.style.setProperty('--lt-color', look);
        b.setAttribute('aria-label', t('w.lights.color.' + name));
        b.addEventListener('click', () => { if (!busy(light)) send(light, 'color', name); });
        return [name, b];
      });
      el.setAttribute('role', 'group');
      el.setAttribute('aria-label', t('w.lights.colors'));
      el.append(...dots.map(([, b]) => b));
      return { el, set: (offered, now) => { el.hidden = !offered; for (const [name, b] of dots) b.setAttribute('aria-pressed', String(name === now)); } };
    };
    const build = (id) => {
      const name = h('b', 'lt-name'), state = h('span', 'lt-state');
      const head = h(control ? 'button' : 'div', 'lt-head', control ? null : h('span', 'lt-bulb'), h('span', 'lt-text', name, state), control ? h('span', 'lt-switch') : null);
      const r = { el: h('div', 'lt-row', head), head, name, state, on: null, sliders: control ? { brightness: slider(id, 'brightness'), temperature: slider(id, 'temperature') } : {} };
      r.el.append(...Object.values(r.sliders).map((s) => s.el));
      if (control) { r.palette = palette(id); r.el.append(r.palette.el); }
      if (control) head.addEventListener('click', () => { if (r.on != null && !busy(id)) send(id, 'on', !r.on); });
      return r;
    };
    const draw = (l) => {
      const r = rows.get(l.id), ok = l.state === 'connected';
      r.target = l.target; // goes back with a change: the agent refuses it once this is another light
      r.on = ok ? l.on : null;
      r.name.textContent = l.name;
      r.state.textContent = l.state === 'error' ? t(ERR(l.errorKind)) : !ok ? t('panel.connecting')
        : [t(l.on ? 'w.lights.on' : 'w.lights.off'), ...(control ? [] : ['brightness', 'temperature'].map((f) => (l[f] == null ? null : show[f](l[f])))), control && l.locked ? t('w.lights.locked.' + (l.locked === 'noOff' ? 'noOff' : l.colors ? 'noOnColor' : 'noOn')) : null].filter(Boolean).join(' · ');
      r.el.classList.toggle('on', r.on === true);
      r.el.classList.toggle('error', l.state === 'error');
      r.el.classList.toggle('locked', control && !!l.locked);
      if (control) { r.head.disabled = !ok || !!l.locked; r.head.setAttribute('aria-pressed', String(r.on === true)); }
      if (control) r.palette.set(ok && l.colors === true, r.on ? l.color : null);
      for (const [field, s] of Object.entries(r.sliders)) s.set(ok ? l[field] : null, ...(field === 'temperature' ? [l.minTemperature ?? undefined, l.maxTemperature ?? undefined] : []));
    };
    const say = (key) => { shown = ''; rows.clear(); body.replaceChildren(h('div', 'empty', t(key))); };
    const render = (a) => {
      if (!a) return say('w.unavailable');
      if (!a.enabled) return say('w.lights.turnOn');
      // configured, but none for this phone: a widget not saved yet, or a name no light has
      if (!a.lights.length) return say(!a.configured ? 'w.lights.none' : want ? 'w.lights.notFound' : 'w.loading');
      let list = a.lights.filter((l) => !want || l.name.toLowerCase() === want);
      if (!list.length) list = a.lights.filter((l) => WHOLE.includes(l.id)); // the light may be one of theirs
      const key = JSON.stringify(list.map((l) => l.id));
      if (!list.length) return say('w.lights.notFound');
      const fresh = key !== shown;
      if (fresh) {
        shown = key;
        rows.clear();
        for (const l of list) rows.set(l.id, build(l.id));
        body.replaceChildren(...[...rows.values()].map((r) => r.el));
        offered = '';
      }
      offer(control && !want && a.profiles || []);
      for (const l of list) if (fresh || !busy(l.id)) draw(l);
    };

    let asked = 0;
    const load = async () => {
      const mine = ++asked, a = await api('/lights').catch(() => null);
      if (mine === asked) render(a); // an answer from before a newer one is not shown
    };
    // ticks also reach the neighbouring pages and the Smart Stack cards that aren't showing
    const visible = () => box.isConnected && !idle() && pages[curPage] === page && !box.closest('.stack-item:not(.active)');
    const tick = every(3000, load);
    return { update: () => { if (visible()) tick(); } };
  },
};
