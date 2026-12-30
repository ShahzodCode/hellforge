// Encounter director: escalating waves that appear around the player, with an active-enemy cap.
import * as THREE from 'three';
import { G, rand, team, myId } from '../core/state.js';
import { openSpot } from '../world/nav.js';
import { WAVES, TYPE_CAP, SPAWN_RANGE, teamScale } from './waves.js';

const PHASES = ['idle', 'break', 'fight', 'done'];

export class Director {
  constructor() {
    this.wave = -1;
    this.queue = [];
    this.scale = teamScale(1);
    this.left = null;    // guests: hostiles still to beat, as told by the host
    this.spawnT = 0;
    this.breakT = 0;
    this.phase = 'idle'; // idle | break | fight | done
    this.victoryT = 0;   // seconds until the victory screen once the last wave is cleared
    this.kills = 0;
    this.score = 0;
    this.elapsed = 0;
    this.execs = 0;
    this.rips = 0;
  }

  start() {
    this.phase = 'break';
    this.breakT = 2.5;
    this.welcome();
  }

  // What everyone sees and hears when the phase changes
  welcome() { G.hud.banner('ENTER THE CRUCIBLE', 2.4); }
  announce() {
    const w = WAVES[this.wave];
    G.hud.banner(w.banner || w.name, 2);
    if (w.hint) G.hud.prompt(w.hint, '#fb4', 5);
    G.sfx.wave();
  }
  rest() { G.hud.banner('WAVE CLEARED', 2); G.net?.waveOver(); }
  finale() { G.hud.banner('CRUCIBLE CLEARED', 3); G.sfx.victory(); G.net?.waveOver(); }

  // Co-op: the host packs this for the guests, whose directors only follow
  pack() { return [PHASES.indexOf(this.phase), this.wave, this.queue.length + G.enemies.aliveCount, Math.round(this.elapsed)]; }
  follow([phase, wave, left, elapsed]) {
    const was = this.phase;
    this.phase = PHASES[phase];
    this.wave = wave;
    this.left = left;
    this.elapsed = elapsed;
    if (this.phase === was) return;
    if (this.phase === 'fight') this.announce();
    else if (this.phase === 'done') this.finale();
    else if (this.phase === 'break') { if (wave < 0) this.welcome(); else this.rest(); }
  }

  get label() {
    if (this.phase === 'done') return 'CRUCIBLE CLEARED';
    if (this.wave < 0) return 'GET READY';
    return `${WAVES[this.wave].name} / ${WAVES.length}`;
  }
  get hostilesText() {
    if (this.phase !== 'fight') return this.phase === 'break' && this.wave >= 0 ? 'NEXT WAVE INCOMING' : '';
    return `HOSTILES ${this.left ?? this.queue.length + G.enemies.aliveCount}`;
  }

  beginWave(i) {
    this.wave = i;
    const w = WAVES[i], scale = this.scale = teamScale(team().length);
    // Spread every type evenly through the wave rather than front-loading the tougher ones
    this.queue = Object.entries(w.spawn)
      .map(([type, n]) => [type, Math.round(n * scale.count)])
      .flatMap(([type, n]) => Array.from({ length: n }, (_, k) => ({ type, at: (k + 1) / (n + 1) })))
      .sort((a, b) => a.at - b.at)
      .map((s) => s.type);
    this.spawnT = 0.4;
    this.phase = 'fight';
    this.announce();
  }

  // Next queued type that isn't at its own limit; undefined when all of them are
  nextType() {
    const alive = (t) => G.enemies.list.filter((e) => !e.dead && e.type === t).length;
    const i = this.queue.findIndex((t) => !(alive(t) >= TYPE_CAP[t] + this.scale.typeCap));
    return i < 0 ? undefined : this.queue.splice(i, 1)[0];
  }

  // Anywhere open near the players, never on top of one or beside another enemy. No fixed places to camp at.
  pickSpot(type) {
    const players = team().filter((p) => !p.dead);
    const crowded = (x, z) => G.enemies.list.some((e) => Math.hypot(e.pos.x - x, e.pos.z - z) < 3);
    const [near, far] = SPAWN_RANGE[type] || SPAWN_RANGE.any;
    return openSpot(players, near, far, crowded);
  }

  update(dt) {
    if (G.net?.guest) return;
    // With everyone dead the run is over, even if burning enemies finish dying afterwards
    if (this.phase === 'idle' || team().every((p) => p.dead)) return;
    if (this.phase === 'done') {
      if (this.victoryT > 0 && (this.victoryT -= dt) <= 0) G.onVictory();
      return;
    }
    this.elapsed += dt;
    if (this.phase === 'break') {
      this.breakT -= dt;
      if (this.breakT <= 0) this.beginWave(this.wave + 1);
      return;
    }
    // fight
    this.spawnT -= dt;
    if (this.queue.length && this.spawnT <= 0 && G.enemies.aliveCount < WAVES[this.wave].cap + this.scale.cap) {
      const type = this.nextType();
      if (!type) { this.spawnT = 0.5; return; }
      const at = this.pickSpot(type);
      const e = G.enemies.spawn(type, new THREE.Vector3(at.x, 0, at.z));
      e.hp = e.maxHp = Math.round(e.def.hp * this.scale.hp);
      this.spawnT = rand(0.35, 0.8);
    }
    if (!this.queue.length && G.enemies.aliveCount === 0) {
      if (this.wave + 1 >= WAVES.length) {
        this.phase = 'done';
        this.finale();
        this.victoryT = 2.2;
      } else {
        this.phase = 'break';
        this.breakT = 4;
        this.rest();
      }
    }
  }

  onKill(e, how, by = myId()) {
    if (G.net) { G.net.count(by, 'kills'); if (how !== 'normal') G.net.count(by, how === 'exec' ? 'execs' : 'rips'); }
    this.kills++;
    this.score += e.def.score * (how === 'exec' ? 1.5 : 1);
    if (how === 'exec') this.execs++;
    if (how === 'rip') this.rips++;
  }
}
