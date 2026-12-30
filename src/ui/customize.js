// The customise drawer: slides in from the left while the marine stands on the right. Every choice shows on the
// figure at once and is saved. What can be chosen is in player/look.js.
import * as THREE from 'three';
import { STYLES, DEFAULT_LOOK, colorsFor, maskSet, myLook, changeLook, randomLook } from '../player/look.js';

const h = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  if (tag === 'button') el.type = 'button';
  return el;
};
// `view`: what the camera looks at while this is being changed, see VIEWS in player/figure.js
const ROWS = [
  { title: 'MASK', color: 'maskColor', view: 'face' },
  { title: 'MOUTHPIECE', shape: 'mouth', color: 'mouthColor', view: 'face' },
  { title: 'EYES', shape: 'eyes', color: 'eyesColor', view: 'face' },
  { title: 'HEADBAND', shape: 'band', color: 'bandColor', view: 'face' },
  { title: 'ARMOR', color: 'armorColor', view: 'body' },
  { title: 'STRIPES', color: 'stripesColor', view: 'body', note: 'With friends, everyone wears the standard suit and the stripes show who is who.' },
];
const swatch = (rgb) => `#${new THREE.Color().setRGB(...rgb).getHexString()}`;

export class Customize {
  constructor(root, onClose) {
    Object.assign(this, { root, onClose, view: 'bust', refreshers: [] });
    const head = h('header', 'set-head');
    head.append(h('h2', null, 'CUSTOMIZE'), h('span', 'set-hint', 'DRAG TO TURN'));
    const body = h('div', 'set-body');
    body.append(this.masks(), ...ROWS.map((r) => this.row(r)));
    const foot = h('footer', 'set-foot'), random = h('button', 'set-btn ghost', 'RANDOM'), reset = h('button', 'set-btn ghost', 'RESET'), done = h('button', 'set-btn', 'DONE');
    random.addEventListener('click', () => this.pick(randomLook(), 'bust'));
    reset.addEventListener('click', () => this.pick(DEFAULT_LOOK, 'bust'));
    done.addEventListener('click', () => this.close());
    foot.append(random, reset, done);
    root.append(head, body, foot);
    root.inert = true;
    addEventListener('keydown', (e) => { if (e.code === 'Escape' && this.isOpen()) { e.preventDefault(); this.close(); } }, true);
  }

  isOpen() { return this.root.classList.contains('open'); }
  open() { this.view = 'bust'; this.root.classList.add('open'); this.root.inert = false; this.refresh(); }
  close() {
    if (!this.isOpen()) return;
    this.root.classList.remove('open');
    this.root.inert = true; // out of sight, so out of reach of the Tab key too
    this.onClose();
  }

  pick(changes, view) { this.view = view; changeLook(changes); this.refresh(); }
  refresh() { const look = myLook(); for (const f of this.refreshers) f(look); }

  section(title) {
    const box = h('section', 'set-sec');
    box.append(h('h3', null, title));
    return box;
  }

  // The six finished masks
  masks() {
    const box = this.section('MASK SETS'), grid = h('div', 'mask-sets');
    for (const style of STYLES) {
      const set = maskSet(style), b = h('button', null, style.toUpperCase());
      b.addEventListener('click', () => this.pick(set, 'face'));
      this.refreshers.push((look) => this.mark(b, Object.keys(set).every((k) => look[k] === set[k])));
      grid.append(b);
    }
    box.append(grid);
    return box;
  }

  row({ title, shape, color, view, note }) {
    const box = this.section(title);
    if (shape) {
      const step = h('div', 'stepper'), name = h('output'), go = (by) => {
        const at = STYLES.indexOf(myLook()[shape]);
        this.pick({ [shape]: STYLES[(at + by + STYLES.length) % STYLES.length] }, view);
      };
      const back = h('button', null, '‹'), on = h('button', null, '›');
      back.setAttribute('aria-label', `Previous ${title.toLowerCase()}`);
      on.setAttribute('aria-label', `Next ${title.toLowerCase()}`);
      back.addEventListener('click', () => go(-1));
      on.addEventListener('click', () => go(1));
      step.append(back, name, on);
      this.refreshers.push((look) => { name.textContent = look[shape].toUpperCase(); });
      box.firstChild.append(step);
    }
    const all = h('div', 'swatches'), colors = colorsFor(color);
    for (const c in colors) {
      const b = h('button');
      b.style.setProperty('--c', swatch(colors[c]));
      b.title = c[0].toUpperCase() + c.slice(1);
      b.setAttribute('aria-label', `${title.toLowerCase()} color: ${c}`);
      b.addEventListener('click', () => this.pick({ [color]: c }, view));
      this.refreshers.push((look) => this.mark(b, look[color] === c));
      all.append(b);
    }
    box.append(all);
    if (note) box.append(h('p', 'set-note', note));
    return box;
  }

  mark(button, on) { button.classList.toggle('on', on); button.setAttribute('aria-pressed', on); }
}
