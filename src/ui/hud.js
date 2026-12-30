import { G } from '../core/state.js';
import { STICKY_CD, DEFS, ORDER } from '../weapons/defs.js';
import { settings, keyName } from '../core/settings.js';

const $ = (id) => document.getElementById(id);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Scattergun reticle sides: the left "<" chevron (start, corner in, rounded tip, corner out, end)
// and the straight sticky-bomb bar share one point layout, so they blend point by point.
// The right side mirrors x.
const CHEVRON = [[-0.62, -0.24], [-0.8, -0.05], [-0.85, 0], [-0.8, 0.05], [-0.62, 0.24]];
const BAR = [[-0.66, -0.32], [-0.66, -0.05], [-0.66, 0], [-0.66, 0.05], [-0.66, 0.32]];
function sidesPath(m) {
  const p = CHEVRON.map(([x, y], i) => [x + (BAR[i][0] - x) * m, y + (BAR[i][1] - y) * m]);
  const side = (k) => {
    const q = p.map(([x, y]) => `${(x * k).toFixed(3)} ${y.toFixed(3)}`);
    return `M${q[0]}L${q[1]}Q${q[2]} ${q[3]}L${q[4]}`;
  };
  return side(1) + side(-1);
}

// A row of skewed segments. Each segment holds `per` points; the row grows with `max`.
// Lost points linger as a white "ghost" before draining, so hits read clearly.
class SegBar {
  constructor(el, per) {
    this.el = el;
    this.per = per;
    this.segs = [];
    this.max = 0;
    this.ghost = 0;
    this.hold = 0;
    this.last = -1;
  }

  build(max) {
    this.max = max;
    this.el.textContent = '';
    this.segs = [];
    const n = Math.ceil(max / this.per);
    for (let i = 0; i < n; i++) {
      const seg = document.createElement('i');
      seg.className = 'seg';
      seg.append(document.createElement('b'), document.createElement('s'));
      this.el.appendChild(seg);
      this.segs.push(seg);
    }
  }

  // Forget the previous value, so a refill on restart isn't shown as a gain
  reset() { this.last = -1; this.ghost = this.hold = 0; }

  // Returns +1 when the value went up this frame (for a gain flash), else 0.
  update(value, max, dt) {
    if (max !== this.max) this.build(max);
    let gained = 0;
    if (value > this.last && this.last >= 0) gained = 1;
    if (value < this.ghost) {
      if (value < this.last) this.hold = 0.35;
      this.hold -= dt;
      if (this.hold <= 0) this.ghost = Math.max(value, this.ghost - max * 1.2 * dt);
    } else this.ghost = value;
    this.last = value;

    const per = this.per;
    for (let i = 0; i < this.segs.length; i++) {
      const lo = i * per;
      const f = clamp01((value - lo) / per);
      const g = clamp01((this.ghost - lo) / per) - f;
      const seg = this.segs[i], key = Math.round(f * 100) * 1000 + Math.round(Math.max(0, g) * 100);
      if (seg.shown === key) continue; // touching a style makes the browser lay the bar out again
      seg.shown = key;
      seg.style.setProperty('--f', `${Math.round(f * 100)}%`);
      seg.style.setProperty('--g', `${Math.round(Math.max(0, g) * 100)}%`);
    }
    return gained;
  }
}

export class HUD {
  constructor() {
    this.el = {
      hpNum: $('hpNum'), arNum: $('arNum'), healthRow: $('healthRow'), armorRow: $('armorRow'),
      weapon: $('weapon'), ammoNum: $('ammoNum'),
      dashTile: $('dashTile'), ripChip: $('ripChip'), emberChip: $('emberChip'),
      waveLabel: $('waveLabel'), hostiles: $('hostiles'), banner: $('banner'),
      crosshair: $('crosshair'), retSides: $('retSides'), hitmarker: $('hitmarker'), prompt: $('prompt'),
      vignette: $('vignette'), pickupFlash: $('pickupFlash'), hurtDir: $('hurtDir'),
    };
    this.health = new SegBar($('hpSegs'), 10);
    this.armor = new SegBar($('arSegs'), 10);
    this.dash = new SegBar($('dashSegs'), 1);
    this.rip = new SegBar($('ripSegs'), 1);
    this.slots = ORDER.map((k) => {
      const el = document.createElement('div');
      document.querySelector('#arsenal .slots').append(el);
      return el;
    });
    this.nameEl = document.querySelector('#arsenal .name');
    this.nameT = 0;
    this.hurtT = 0;
    this.hitT = 0;
    this.pickT = 0;
    this.bannerT = 0;
    this.promptT = 0;
    this.cache = {};
    this.syncKeys();
    settings.on((path) => { if (path.startsWith('keys') || path.startsWith('controls')) this.syncKeys(); });
  }

  reset() {
    for (const bar of [this.health, this.armor, this.dash, this.rip]) bar.reset();
    this.hurtT = this.hitT = this.pickT = this.bannerT = this.promptT = 0;
  }

  // Equipment tile labels and context prompts show the player's current bindings
  syncKeys() {
    for (const el of document.querySelectorAll('#equipment .key[data-action]')) {
      el.textContent = keyName(settings.binding(el.dataset.action));
    }
    this.slots.forEach((el, i) => { el.textContent = keyName(settings.binding(`weapon${i + 1}`)); });
    this.keyRevive = keyName(settings.binding('revive'));
    this.keyMelee = keyName(settings.binding('melee'));
    this.keyRip = keyName(settings.binding('ripper'));
  }

  set(key, el, prop, value) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    if (prop === 'text') el.textContent = value;
    else if (prop === 'class') el.className = value;
    else if (prop === 'd') el.setAttribute('d', value);
    else if (prop[0] === '-') el.style.setProperty(prop, value);
    else el.style[prop] = value;
  }

  flashClass(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth; // restart the animation
    el.classList.add(cls);
  }

  hurt(amount, angle) {
    this.hurtT = Math.min(1, this.hurtT + 0.35 + amount * 0.02);
    if (angle !== null) {
      this.el.hurtDir.style.transform = `rotate(${angle}rad)`;
      this.el.hurtDir.style.opacity = 1;
      this.el.hurtDir.style.transition = 'none';
      requestAnimationFrame(() => { this.el.hurtDir.style.transition = 'opacity .8s'; this.el.hurtDir.style.opacity = 0; });
    }
  }
  hitmarker(head) {
    this.hitT = 0.12;
    this.el.hitmarker.classList.toggle('head', head);
  }
  pickup(color) {
    this.pickT = 0.25;
    this.el.pickupFlash.style.setProperty('--c', color);
  }
  banner(text, dur = 2.2) {
    this.el.banner.textContent = text;
    this.bannerT = dur;
  }
  prompt(text, color, dur) {
    this.forcedPrompt = { text, color };
    this.promptT = dur;
  }
  denyRipper() {
    this.flashClass(this.el.ripChip, 'deny');
    this.prompt('NOT ENOUGH FUEL', '#fa3', 0.8);
  }

  update(dt) {
    const p = G.player, w = G.weapons, ab = G.abilities, e = this.el;

    // ---- Vitals
    const hp = Math.ceil(p.health), ar = Math.ceil(p.armor);
    this.set('hp', e.hpNum, 'text', hp);
    this.set('ar', e.arNum, 'text', ar);
    if (this.health.update(Math.min(hp, p.maxHealth), p.maxHealth, dt)) this.flashClass(e.healthRow, 'gain');
    if (this.armor.update(Math.min(ar, p.maxArmor), p.maxArmor, dt)) this.flashClass(e.armorRow, 'gain');
    e.healthRow.classList.toggle('low', hp <= p.maxHealth * 0.3);

    // ---- Equipment
    this.dash.update(p.dashCharges + (p.dashCharges < 2 ? p.dashRecharge / 1.1 : 0), 2, dt);
    this.rip.update(ab.fuel + (ab.fuel < ab.fuelMax ? ab.fuelProgress : 0), ab.fuelMax, dt);
    const er = ab.emberReady;
    this.set('emb', e.emberChip, '--p', er.toFixed(2));
    e.emberChip.classList.toggle('ready', er >= 1);
    e.emberChip.classList.toggle('off', er < 1);
    e.dashTile.classList.toggle('off', p.dashCharges < 1);
    e.ripChip.classList.toggle('off', ab.fuel < 1);

    // ---- Weapon / ammo
    const info = w.ammoInfo();
    this.set('ammo', e.ammoNum, 'text', info.count);
    this.set('wcls', e.weapon, 'class', info.type + (w.canFire(w.current) ? '' : ' empty'));

    ORDER.forEach((k, i) => this.set(`slot${i}`, this.slots[i], 'class', `slot ${DEFS[k].ammo}${k === w.current ? ' on' : ''}${w.canFire(k) ? '' : ' none'}`));
    if (info.name !== this.shownName) { this.shownName = info.name; this.nameEl.textContent = info.name; this.nameT = 1.6; }
    this.nameT -= dt;
    this.set('wname', this.nameEl, 'opacity', this.nameT > 0 ? '1' : '0');

    // ---- Wave
    const d = G.director;
    this.set('wave', e.waveLabel, 'text', d.label);
    this.set('host', e.hostiles, 'text', d.hostilesText);

    // ---- Context prompt: helping teammates > forced message > execute > rip
    this.promptT -= dt;
    let pr = G.net?.prompt(this.keyRevive);
    if (pr) { /* shown below */ } else if (this.promptT > 0) pr = this.forcedPrompt;
    else if (!ab.busy && !p.dead) {
      if (ab.execTarget()) pr = { text: `[${this.keyMelee}] EXECUTE`, color: '#5f8' };
      else {
        const r = ab.ripTarget();
        if (r && ab.fuel >= r.def.ripCost) pr = { text: `[${this.keyRip}] RIP`, color: '#fb4' };
      }
    }
    this.set('prT', e.prompt, 'text', pr ? pr.text : '');
    this.set('prC', e.prompt, 'color', pr ? pr.color : '#fff');
    this.set('prO', e.prompt, 'opacity', pr ? '1' : '0');

    // ---- Feedback layers
    this.hurtT = Math.max(0, this.hurtT - dt * 1.6);
    const low = p.health <= 30 ? 0.35 + Math.sin(G.time * 6) * 0.1 : 0;
    this.set('vig', e.vignette, 'opacity', Math.max(this.hurtT, low).toFixed(2));
    this.hitT -= dt;
    this.set('hit', e.hitmarker, 'opacity', this.hitT > 0 ? '1' : '0');
    this.pickT -= dt;
    this.set('pick', e.pickupFlash, 'opacity', Math.max(0, this.pickT * 2).toFixed(2));
    this.bannerT -= dt;
    this.set('ban', e.banner, 'opacity', this.bannerT > 0 ? '1' : '0');

    // ---- Crosshair: ticks for the rifle, morphing reticle for the scattergun
    const sg = w.current === 'scattergun';
    const m = sg ? (w.mod || 0) : 0;
    const state = w.stickyCD > 0 ? ' cooling' : m > 0.5 ? ' ready' : '';
    const hook = w.current !== 'harrow' ? '' : w.hookCD > 0 ? 'winding' : w.hook || w.hookTarget ? 'hook' : '';
    this.set('xc', e.crosshair, 'class', sg ? 'sg' + state : hook);
    if (hook === 'winding') this.set('xh', e.crosshair, '--hk', (1 - w.hookCD / DEFS.harrow.hook.cooldown).toFixed(2));
    if (sg) {
      this.set('xs', e.crosshair, '--s', (1 + w.recoil * 0.35 * (1 - m)).toFixed(3));
      this.set('xm', e.crosshair, '--m', m.toFixed(3));
      this.set('xcd', e.crosshair, '--cd', (1 - w.stickyCD / STICKY_CD).toFixed(3));
      this.set('xd', e.retSides, 'd', sidesPath(Math.round(m * 40) / 40));
    } else {
      const gap = (w.current === 'harrow' ? 12 : 5) + (1 - w.zoom) * 2; // wide pellets, wide ticks
      this.set('xg', e.crosshair, '--g', `${(gap * (1 - w.zoom * 0.6) + w.recoil * 8).toFixed(1)}px`);
    }
  }
}
