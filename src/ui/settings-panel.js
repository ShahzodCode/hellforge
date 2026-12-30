// Settings drawer: slides in from the left over the title / pause screen. Rows are generated
// from SCHEMA in core/settings.js; every change is applied and saved immediately.
import { settings, SCHEMA, ACTIONS, PRESETS, keyName } from '../core/settings.js';
import { needsReload } from '../core/quality.js';

const h = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
};

const PRESET_INFO = {
  microwave: { label: 'MICROWAVE', bars: 1, text: 'For PCs with no graphics card, or a very old one. Half resolution, tiny textures, baked lighting, simple models and few effects.' },
  low: { label: 'LOW', bars: 2, text: '75% resolution, simple lighting, smaller textures, soft contact shadows. For older laptops and basic graphics chips.' },
  medium: { label: 'MEDIUM', bars: 3, text: 'Balanced: 85% resolution, full materials and reflections, real shadows, lighter effects.' },
  high: { label: 'HIGH', bars: 4, text: 'Full resolution, sharper soft shadows, lantern light, dense effects and sparks. For a real graphics card.' },
  custom: { label: 'CUSTOM', bars: 0, text: 'Individual options below have been changed from a preset.' },
};

export class SettingsPanel {
  constructor(root) {
    this.root = root;
    this.tab = SCHEMA[0].tab;
    this.listening = null;   // { action, button } while waiting for a key
    this.refreshers = [];    // functions that re-sync controls from settings
    this.onClose = null;
    this.build();
    settings.on(() => this.refresh());

    // Key capture runs before the game's own listeners and swallows the event
    addEventListener('keydown', (e) => {
      if (!this.isOpen()) return;
      if (this.listening) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.code === 'Escape') this.stopListening();
        else this.finishBind(e.code);
      } else if (e.code === 'Escape') { e.preventDefault(); this.close(); }
    }, true);
    addEventListener('mousedown', (e) => {
      if (!this.listening) return;
      e.preventDefault(); e.stopImmediatePropagation();
      this.finishBind(`Mouse${e.button}`);
    }, true);
  }

  isOpen() { return this.root.classList.contains('open'); }
  open() { this.root.classList.add('open'); this.root.setAttribute('aria-hidden', 'false'); this.refresh(); }
  close() {
    this.stopListening();
    this.root.classList.remove('open');
    this.root.setAttribute('aria-hidden', 'true');
    if (this.onClose) this.onClose();
  }

  build() {
    const r = this.root;
    r.innerHTML = '';
    const head = h('header', 'set-head');
    head.append(h('h2', null, 'SETTINGS'), h('span', 'set-hint', 'ESC TO CLOSE'));
    const tabs = h('nav', 'set-tabs');
    this.body = h('div', 'set-body');
    this.tabButtons = {};
    for (const t of SCHEMA) {
      const b = h('button', 'set-tab', t.title);
      b.type = 'button';
      b.addEventListener('click', () => { this.tab = t.tab; this.renderTab(); });
      this.tabButtons[t.tab] = b;
      tabs.append(b);
    }
    const foot = h('footer', 'set-foot');
    const reset = h('button', 'set-btn ghost', 'RESET TAB');
    reset.type = 'button';
    reset.addEventListener('click', () => { settings.resetTab(this.tab); this.renderTab(); });
    const back = h('button', 'set-btn', 'BACK');
    back.type = 'button';
    back.addEventListener('click', () => this.close());
    foot.append(reset, back);
    r.append(head, tabs, this.body, foot);
    this.renderTab();
  }

  renderTab() {
    this.stopListening();
    this.refreshers = [];
    for (const k in this.tabButtons) this.tabButtons[k].classList.toggle('on', k === this.tab);
    const tab = SCHEMA.find((t) => t.tab === this.tab);
    this.body.innerHTML = '';
    for (const sec of tab.sections) {
      const box = h('section', 'set-sec');
      box.append(h('h3', null, sec.title));
      for (const item of sec.items) box.append(this.control(item));
      this.body.append(box);
    }
    this.body.scrollTop = 0;
    this.refresh();
  }

  refresh() { for (const f of this.refreshers) f(); }

  control(item) {
    if (item.type === 'keys') return this.keyList();
    if (item.type === 'preset') return this.presetPicker();
    const row = h('div', 'set-row');
    const label = h('div', 'set-label', item.label);
    if (item.hint) label.append(h('small', null, item.hint));
    const ctl = h('div', 'set-ctl');
    row.append(label, ctl);

    if (item.type === 'slider') {
      const input = h('input', 'set-slider');
      Object.assign(input, { type: 'range', min: item.min, max: item.max, step: item.step });
      const out = h('output', 'set-val');
      const paint = () => {
        const v = settings.get(item.key);
        input.value = v;
        input.style.setProperty('--p', `${((v - item.min) / (item.max - item.min)) * 100}%`);
        out.textContent = item.fmt(v);
      };
      input.addEventListener('input', () => settings.set(item.key, Number(input.value)));
      ctl.append(input, out);
      this.refreshers.push(paint);
    } else {
      const options = item.type === 'toggle' ? [[false, 'OFF'], [true, 'ON']] : item.options;
      const seg = h('div', 'set-seg');
      const buttons = options.map(([value, text]) => {
        const b = h('button', null, text);
        b.type = 'button';
        b.addEventListener('click', () => settings.set(item.key, value));
        seg.append(b);
        return [value, b];
      });
      ctl.append(seg);
      this.refreshers.push(() => {
        const v = settings.get(item.key);
        for (const [value, b] of buttons) b.classList.toggle('on', value === v);
      });
    }
    return row;
  }

  presetPicker() {
    const wrap = h('div', 'set-preset');
    const tiles = h('div', 'preset-tiles');
    const desc = h('p', 'preset-desc');
    const tag = h('div', 'preset-tag');
    const buttons = Object.keys(PRESETS).map((name) => {
      const info = PRESET_INFO[name];
      const b = h('button', `preset-tile q-${name}`);
      b.type = 'button';
      const bars = h('span', 'bars');
      for (let i = 1; i <= 4; i++) bars.append(h('i', i <= info.bars ? 'lit' : ''));
      b.append(bars, h('span', 'name', info.label));
      b.addEventListener('click', () => settings.applyPreset(name));
      tiles.append(b);
      return [name, b];
    });
    const again = h('div', 'preset-reload');
    const reload = h('button', 'set-btn', 'RELOAD NOW');
    reload.type = 'button';
    reload.addEventListener('click', () => location.reload());
    again.append(h('span', null, 'Textures and materials change after a reload. A run in progress is lost.'), reload);
    wrap.append(tiles, tag, desc, again);
    this.refreshers.push(() => {
      const p = settings.get('video.preset');
      for (const [name, b] of buttons) b.classList.toggle('on', name === p);
      tag.textContent = p === 'custom' ? 'CUSTOM' : '';
      tag.classList.toggle('show', p === 'custom');
      desc.textContent = PRESET_INFO[p].text;
      again.classList.toggle('show', needsReload());
    });
    return wrap;
  }

  keyList() {
    const wrap = h('div', 'set-keys');
    let group = null;
    for (const a of ACTIONS) {
      if (a.group !== group) { group = a.group; wrap.append(h('h4', null, group.toUpperCase())); }
      const row = h('div', 'set-row key');
      const b = h('button', 'set-bind');
      b.type = 'button';
      b.addEventListener('click', (e) => { e.stopPropagation(); this.startListening(a.id, b); });
      row.append(h('div', 'set-label', a.label), h('div', 'set-ctl').appendChild(b).parentNode);
      wrap.append(row);
      this.refreshers.push(() => {
        if (this.listening?.button === b) return;
        b.textContent = keyName(settings.binding(a.id));
        b.classList.remove('swapped');
      });
    }
    wrap.append(h('p', 'set-note', 'Click a binding, then press a key or mouse button. ESC cancels. A key already in use is swapped onto the other action. ESC always pauses.'));
    return wrap;
  }

  startListening(action, button) {
    this.stopListening();
    // Defer so the click that opened listening isn't captured as the binding
    setTimeout(() => {
      this.listening = { action, button };
      button.classList.add('listening');
      button.textContent = 'PRESS A KEY';
    }, 0);
  }

  stopListening() {
    if (!this.listening) return;
    this.listening.button.classList.remove('listening');
    this.listening = null;
    this.refresh();
  }

  finishBind(code) {
    const { action } = this.listening;
    this.stopListening();
    const swapped = settings.bind(action, code);
    if (swapped) {
      // Flash the action that received the old key so the swap is visible
      const idx = ACTIONS.findIndex((a) => a.id === swapped);
      const btn = this.body.querySelectorAll('.set-bind')[idx];
      if (btn) { btn.classList.remove('swapped'); void btn.offsetWidth; btn.classList.add('swapped'); }
    }
  }
}
