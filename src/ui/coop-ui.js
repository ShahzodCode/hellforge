// Co-op on the page: making or joining a room on the title screen, the list of who is in it, and the
// teammates' health during the fight. main.js decides what the menu's big buttons do.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { rayWorld } from '../world/collision.js';
import { settings } from '../core/settings.js';
import { joinRoom, tidyCode } from '../net/link.js';

const _at = new THREE.Vector3(), _way = new THREE.Vector3();
const $ = (id) => document.getElementById(id);
const css = (color) => `#${color.toString(16).padStart(6, '0')}`;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export class CoopUI {
  // `onJoin(link)` once connected, `onChange()` when the menu has to be drawn again
  constructor({ onJoin, onChange }) {
    Object.assign(this, { onJoin, onChange, open: false, busy: false });
    this.name = $('coopName');
    this.code = $('coopCode');
    this.name.value = settings.get('coop.name');
    this.name.addEventListener('change', () => settings.set('coop.name', this.name.value.trim()));
    this.code.addEventListener('input', () => { this.code.value = tidyCode(this.code.value); });
    $('coopMake').addEventListener('click', () => this.connect(true));
    $('coopForm').addEventListener('submit', (e) => { e.preventDefault(); this.connect(this.code.value === ''); });
    $('coopBack').addEventListener('click', () => { this.open = false; this.say(''); onChange(); });
    $('coopBtn').addEventListener('click', () => { this.open = true; onChange(); this.name.focus(); });
    $('coopCopy').addEventListener('click', () => this.copy());
    this.rows = new Map(); // teammates in the fight
    // Opened from an invitation
    const invited = tidyCode(new URLSearchParams(location.search).get('room') || '');
    if (invited) { this.code.value = invited; this.open = true; }
  }

  say(text) { $('coopError').textContent = text; }

  async connect(make) {
    if (this.busy) return;
    if (!make && this.code.value.length < 5) { this.say('A lobby code has five letters.'); return; }
    this.busy = true;
    G.sfx.init(); // sound may only start from a click
    this.say(make ? 'Creating a lobby…' : 'Joining…');
    settings.set('coop.name', this.name.value.trim());
    try {
      const link = await joinRoom(this.code.value, this.name.value.trim(), make);
      this.say('');
      this.code.value = link.code; // to come back after a lost connection
      this.onJoin(link);
    } catch (err) { this.say(err.message); }
    this.busy = false;
  }

  async copy() {
    const link = G.net.invite;
    try { await navigator.clipboard.writeText(link); $('coopCopy').textContent = 'COPIED'; }
    catch { prompt('Send this link to your friends:', link); } // copying needs https or localhost
    setTimeout(() => { $('coopCopy').textContent = 'COPY INVITE LINK'; }, 1600);
  }

  // The form or the room, whichever the menu needs now
  draw() {
    const net = G.net;
    $('coopForm').hidden = !this.open || !!net;
    $('coopRoom').hidden = !net;
    if (!net) return;
    $('coopRoomCode').textContent = net.link.code;
    $('coopPlayers').replaceChildren(...net.players.map((p) => {
      const li = el('li', '', p.name);
      li.style.setProperty('--c', css(p.color));
      if (p.id === 0) li.append(el('small', '', 'HOST'));
      if (p === net) li.append(el('small', '', 'YOU'));
      return li;
    }));
  }

  // Every frame of the fight: teammates' health, and where to find the fallen
  update() {
    const box = $('team'), mates = G.net ? G.others : [];
    for (const [id, r] of this.rows) if (!mates.includes(r.mate)) { r.row.remove(); r.tag.remove(); this.rows.delete(id); }
    for (const m of mates) {
      let r = this.rows.get(m.id);
      if (!r) {
        r = { mate: m, row: el('div', 'mate'), arrow: el('b', '', '▲'), info: el('span'), bar: el('i'), tag: el('span', '', m.name) };
        for (const e of [r.row, r.tag]) e.style.setProperty('--c', css(m.color));
        $('names').append(r.tag);
        r.row.append(r.arrow, el('em', '', m.name), r.info, r.bar);
        box.append(r.row);
        this.rows.set(m.id, r);
      }
      this.tag(r, m);
      const p = G.player, dx = m.pos.x - p.pos.x, dz = m.pos.z - p.pos.z;
      const turn = Math.round((Math.atan2(dx, -dz) + p.yaw) * 20) / 20, info = m.dead ? `DOWN · ${Math.round(Math.hypot(dx, dz))} M` : '';
      if (r.turn !== turn) { r.turn = turn; r.arrow.style.transform = `rotate(${turn}rad)`; }
      if (r.shown !== info) { r.shown = info; r.info.textContent = info; r.row.classList.toggle('down', m.dead); }
      const hp = m.dead ? 0 : Math.min(100, m.health);
      if (r.hp !== hp) { r.hp = hp; r.bar.style.setProperty('--f', `${hp}%`); }
    }
  }

  // The name above the head. Walls hide it, except for the fallen, who have to be found
  tag(r, m) {
    const cam = G.camera, a = m.avatar;
    let shown = !!a?.root.visible;
    if (shown) {
      _at.copy(a.pos).setY(a.pos.y + a.top);
      const far = _way.copy(_at).sub(cam.position).length();
      shown = m.dead || rayWorld(cam.position, _way.normalize(), far) >= far - 0.1;
      _at.project(cam);
      shown &&= _at.z < 1 && Math.abs(_at.x) < 1.1 && Math.abs(_at.y) < 1.1;
    }
    if (r.tag.hidden === shown) r.tag.hidden = !shown;
    if (shown) r.tag.style.transform = `translate(${((_at.x + 1) / 2 * innerWidth).toFixed(1)}px, ${((1 - _at.y) / 2 * innerHeight).toFixed(1)}px) translate(-50%, -100%)`;
  }
}
