// All sounds are synthesized with WebAudio, so there are no asset files.
//
// Sounds that happen somewhere in the arena take a position and are placed in 3D around the camera
// (wear headphones to hear front from back). Sounds without one are the player's own.
import * as THREE from 'three';
import { G } from './state.js';
import { settings } from './settings.js';
import { Music, mood } from './music.js';

const BASE_GAIN = 0.5; // master gain at 100% volume
const MUSIC_GAIN = 0.12; // music at 100% sits just under the gunfire
const NEAR = 9;        // metres within which a placed sound plays at full volume

const _f = new THREE.Vector3(), _u = new THREE.Vector3();

// Resonances of a throat for a few vowels, in Hz
const OO = [330, 820, 2200], UH = [480, 1050, 2350], AH = [760, 1250, 2600], EH = [560, 1750, 2650];

export class Sfx {
  constructor() {
    this.ctx = null;
    this.last = {};
  }

  // Browsers only allow sound after a click or key press, so this is called from one
  init() {
    this.prepare();
    this.started = true;
    this.ctx.resume();
  }

  // Building the audio graph takes a third of a second, so it is done early, on the title screen
  prepare() {
    if (this.ctx) return;
    const C = window.AudioContext || window.webkitAudioContext;
    this.ctx = new C();
    this.ctx.suspend(); // silent until init()
    this.master = this.ctx.createGain();
    this.master.gain.value = 0; // ramps up to the set volume
    settings.on(() => this.applyVolume());
    addEventListener('blur', () => this.applyVolume());
    addEventListener('focus', () => this.applyVolume());
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
    this.effects = this.ctx.createGain(); // every sound effect; silenced while paused
    this.effects.connect(this.master);
    this.musicBus = this.ctx.createGain();
    this.ducker = this.ctx.createGain(); // dips the music under attack warnings
    this.musicBus.connect(this.ducker);
    this.ducker.connect(this.master);
    this.out = this.effects;              // where new sounds connect; see at()
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.music = new Music(this.ctx, this.musicBus, this.noiseBuf);
    this.applyVolume();
  }

  applyVolume() {
    if (!this.master) return;
    const muted = settings.get('audio.muteUnfocused') && !document.hasFocus();
    this.master.gain.setTargetAtTime(muted ? 0 : BASE_GAIN * settings.get('audio.master'), this.ctx.currentTime, 0.03);
    this.effects.gain.setTargetAtTime(this.paused ? 0 : settings.get('audio.effects'), this.ctx.currentTime, 0.03);
    this.musicBus.gain.setTargetAtTime(MUSIC_GAIN * settings.get('audio.music'), this.ctx.currentTime, 0.03);
  }

  // Every frame: moves the ears with the camera and keeps the music going
  update(camera) {
    if (!this.started) return;
    const paused = G.state === 'paused';
    if (paused !== this.paused) { this.paused = paused; this.applyVolume(); }
    const l = this.ctx.listener, p = camera.position, e = camera.matrixWorld.elements;
    _f.set(-e[8], -e[9], -e[10]).normalize();
    _u.set(e[4], e[5], e[6]).normalize();
    if (l.positionX) {
      l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
      l.forwardX.value = _f.x; l.forwardY.value = _f.y; l.forwardZ.value = _f.z;
      l.upX.value = _u.x; l.upY.value = _u.y; l.upZ.value = _u.z;
    } else { // Firefox
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(_f.x, _f.y, _f.z, _u.x, _u.y, _u.z);
    }
    this.music.update(mood(), paused || G.state === 'dead');
  }

  panner(pos, falloff) {
    const n = this.ctx.createPanner();
    n.panningModel = 'HRTF';
    n.distanceModel = 'inverse';
    n.refDistance = NEAR;
    n.rolloffFactor = falloff;
    this.movePanner(n, pos);
    n.connect(this.effects);
    return n;
  }
  movePanner(n, pos) {
    if (n.positionX) { n.positionX.value = pos.x; n.positionY.value = pos.y; n.positionZ.value = pos.z; }
    else n.setPosition(pos.x, pos.y, pos.z);
  }

  // Runs `play` with its sounds placed at `pos` (or as the player's own without one).
  // `falloff` is how fast they fade with distance; `up` lifts them from the feet to the body.
  at(pos, play, falloff = 1, up = 1.2) {
    if (!this.ctx) return;
    if (!pos) { play(); return; }
    const n = this.panner({ x: pos.x, y: pos.y + up, z: pos.z }, falloff);
    this.out = n;
    play();
    this.out = this.effects;
    setTimeout(() => n.disconnect(), 2500); // longer than any effect
  }

  // Makes room for a warning the player has to hear
  duck(dur) {
    if (!this.ctx) return;
    const g = this.ducker.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0.45, t, 0.03);
    g.setTargetAtTime(1, t + dur, 0.15);
  }

  // Continuous sound of something burning in flight. Returns { move(pos), stop() }.
  fireball(pos, pitch = 1) {
    if (!this.ctx) return { move() {}, stop() {} };
    const c = this.ctx, t = c.currentTime, n = this.panner(pos, 1.3), g = c.createGain();
    const src = c.createBufferSource(), f = c.createBiquadFilter(), hum = c.createOscillator(), hg = c.createGain();
    src.buffer = this.noiseBuf; src.loop = true;
    f.type = 'bandpass'; f.frequency.value = 620 * pitch; f.Q.value = 1.1;
    hum.type = 'sawtooth'; hum.frequency.value = 92 * pitch; hg.gain.value = 0.22;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55, t + 0.12);
    src.connect(f); f.connect(g); hum.connect(hg); hg.connect(g); g.connect(n);
    src.start(t, Math.random() * 0.5); hum.start(t);
    let live = true;
    return {
      move: (p) => this.movePanner(n, p),
      stop: () => {
        if (!live) return;
        live = false;
        g.gain.setTargetAtTime(0, c.currentTime, 0.02);
        src.stop(c.currentTime + 0.15); hum.stop(c.currentTime + 0.15);
        setTimeout(() => n.disconnect(), 300);
      },
    };
  }

  throttle(key, ms) {
    const now = performance.now();
    if (this.last[key] && now - this.last[key] < ms) return true;
    this.last[key] = now;
    return false;
  }

  env(param, t0, attack, dur, peak) {
    param.setValueAtTime(0.0001, t0);
    param.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
    param.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }

  noise(dur, o = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + (o.delay || 0);
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = o.type || 'lowpass';
    f.frequency.setValueAtTime(o.freq || 1000, t);
    if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
    f.Q.value = o.q || 0.7;
    const g = c.createGain();
    this.env(g.gain, t, o.attack || 0.003, dur, o.gain ?? 0.5);
    src.connect(f); f.connect(g); g.connect(this.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  tone(freq, dur, o = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + (o.delay || 0);
    const osc = c.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
    const g = c.createGain();
    this.env(g.gain, t, o.attack || 0.004, dur, o.gain ?? 0.2);
    osc.connect(g); g.connect(this.out);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  // A throat: a buzz and breath through three resonances that slide from one vowel to another. `rough` makes it rattle
  voice(dur, { f, fEnd = f, from, to = from, breath = 0.4, rough = 0, gain = 1, attack = 0.03, delay = 0 }) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay, end = t + dur + 0.05, mix = c.createGain(), out = c.createGain();
    const osc = c.createOscillator(), air = c.createBufferSource(), airGain = c.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 1.12, t + dur * 0.2);
    osc.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
    air.buffer = this.noiseBuf;
    air.loop = true;
    airGain.gain.value = breath;
    osc.connect(mix); air.connect(airGain); airGain.connect(mix);
    if (rough) {
      const lfo = c.createOscillator(), depth = c.createGain();
      lfo.type = 'triangle';
      lfo.frequency.setValueAtTime(rough * 1.2, t);
      lfo.frequency.linearRampToValueAtTime(rough * 0.8, t + dur);
      mix.gain.value = 0.6; depth.gain.value = 0.5;
      lfo.connect(depth); depth.connect(mix.gain);
      lfo.start(t); lfo.stop(end);
    }
    from.forEach((hz, i) => {
      const b = c.createBiquadFilter(), g = c.createGain();
      b.type = 'bandpass';
      b.Q.value = 5 + i * 2;
      b.frequency.setValueAtTime(hz, t);
      b.frequency.exponentialRampToValueAtTime(to[i], t + dur);
      g.gain.value = [1, 0.6, 0.3][i];
      mix.connect(b); b.connect(g); g.connect(out);
    });
    this.env(out.gain, t, attack, dur, gain);
    out.connect(this.out);
    osc.start(t); osc.stop(end);
    air.start(t, Math.random() * 0.5); air.stop(end);
  }

  shotgun() {
    this.noise(0.45, { freq: 3500, freqEnd: 180, gain: 1 });
    this.tone(110, 0.3, { freqEnd: 35, gain: 0.9 });
    this.tone(62, 0.16, { type: 'square', freqEnd: 30, gain: 0.18 });
    this.noise(0.08, { type: 'bandpass', freq: 1800, gain: 0.25, delay: 0.32 }); // pump
    this.noise(0.06, { type: 'bandpass', freq: 2400, gain: 0.25, delay: 0.45 });
  }
  siege() {
    this.noise(0.3, { freq: 1300, freqEnd: 140, gain: 0.8 });
    this.tone(120, 0.24, { freqEnd: 44, gain: 0.75 });
    for (const delay of [0.28, 0.5]) this.noise(0.05, { type: 'bandpass', freq: delay > 0.4 ? 1500 : 2100, q: 2, gain: 0.25, delay }); // drum turns and locks
  }
  rifle() {
    this.noise(0.09, { type: 'bandpass', freq: 4200, freqEnd: 900, q: 1.4, gain: 0.35 });
    this.tone(540, 0.07, { type: 'square', freqEnd: 170, gain: 0.1 });
  }
  precision() {
    this.noise(0.35, { freq: 7000, freqEnd: 400, gain: 0.7 });
    this.tone(1500, 0.28, { type: 'sawtooth', freqEnd: 180, gain: 0.16 });
    this.tone(90, 0.25, { freqEnd: 40, gain: 0.5 });
  }
  hit(head) {
    if (this.throttle('hit', 35)) return;
    this.tone(head ? 2400 : 1700, 0.04, { type: 'square', gain: head ? 0.09 : 0.05 });
  }
  // Kills and staggers fade slowly with distance: the player needs to hear them land
  kill(pos) {
    this.at(pos, () => {
      this.noise(0.3, { freq: 900, freqEnd: 120, gain: 0.7 });
      this.tone(170, 0.22, { type: 'triangle', freqEnd: 55, gain: 0.4 });
    }, 0.35);
  }
  hurt() {
    if (this.throttle('hurt', 80)) return;
    this.tone(190, 0.2, { type: 'sawtooth', freqEnd: 70, gain: 0.25 });
    this.noise(0.15, { freq: 700, gain: 0.3 });
  }
  pickup(type) {
    if (this.throttle('pick' + type, 45)) return;
    const f = { health: 660, armor: 880, shells: 440, cells: 520, rockets: 330 }[type] || 600;
    this.tone(f, 0.12, { type: type === 'health' ? 'sine' : 'triangle', freqEnd: f * 1.5, gain: 0.13 });
  }
  dash() { this.noise(0.24, { type: 'bandpass', freq: 400, freqEnd: 2600, q: 1.2, gain: 0.45 }); }
  jump(double) { this.tone(double ? 260 : 190, 0.12, { freqEnd: double ? 520 : 300, gain: 0.08 }); if (double) this.noise(0.15, { type: 'bandpass', freq: 900, freqEnd: 300, gain: 0.25 }); }
  climbGrab() {
    this.noise(0.09, { freq: 900, freqEnd: 260, gain: 0.5 });                                      // palms slap the edge
    this.tone(95, 0.09, { freqEnd: 50, gain: 0.3 });
    this.noise(0.16, { type: 'bandpass', freq: 2600, freqEnd: 1400, q: 1.5, gain: 0.1, delay: 0.04 }); // grit
  }
  climbPull() {
    this.noise(0.26, { type: 'bandpass', freq: 520, freqEnd: 1150, q: 0.9, gain: 0.2, attack: 0.08 }); // armour drags over stone
    this.noise(0.05, { type: 'bandpass', freq: 1900, q: 3, gain: 0.1, delay: 0.12 });
  }
  land(k) { this.noise(0.12, { freq: 380, gain: 0.2 + k * 0.4 }); }
  pad(pos) {
    this.at(pos, () => {
      this.tone(140, 0.55, { type: 'sawtooth', freqEnd: 900, gain: 0.18 });
      this.noise(0.5, { type: 'bandpass', freq: 300, freqEnd: 3000, gain: 0.35 });
    });
  }
  execute() {
    this.noise(0.4, { freq: 1600, freqEnd: 90, gain: 1 });
    this.tone(85, 0.45, { freqEnd: 28, gain: 1 });
    this.tone(320, 0.12, { type: 'square', freqEnd: 70, gain: 0.3 });
  }
  punch() { this.noise(0.12, { freq: 900, gain: 0.6 }); this.tone(130, 0.12, { freqEnd: 50, gain: 0.6 }); }
  ripper(dur) {
    this.tone(130, dur, { type: 'sawtooth', freqEnd: 280, gain: 0.22, attack: 0.03 });
    this.tone(66, dur, { type: 'square', freqEnd: 140, gain: 0.12, attack: 0.03 });
    this.noise(dur, { type: 'bandpass', freq: 2200, q: 2, gain: 0.35, attack: 0.03 });
  }
  // The chain labouring inside something
  sawBite(dur) {
    this.noise(dur, { type: 'bandpass', freq: 700, freqEnd: 1500, q: 1.2, gain: 0.55, attack: 0.02 });
    this.tone(74, dur, { type: 'sawtooth', freqEnd: 118, gain: 0.26, attack: 0.02 });
    this.noise(0.14, { freq: 700, freqEnd: 120, gain: 0.8 });
  }
  ember() {
    this.noise(0.7, { freq: 300, freqEnd: 3200, gain: 0.8, attack: 0.02 });
    this.tone(90, 0.5, { type: 'sawtooth', freqEnd: 40, gain: 0.25 });
  }
  explode(pos) {
    this.at(pos, () => {
      this.noise(1.0, { freq: 1400, freqEnd: 50, gain: 1 });
      this.tone(70, 0.8, { freqEnd: 24, gain: 1 });
    }, 0.4, 0);
  }

  // ---- Enemies. Low rumbles carry a noise layer too, because bass alone is hard to locate.
  spit(pos, pitch = 1) {
    if (this.throttle('spit', 60)) return;
    this.at(pos, () => {
      this.tone(310 * pitch, 0.32, { type: 'sawtooth', freqEnd: 110 * pitch, gain: 0.32 });
      this.noise(0.3, { type: 'bandpass', freq: 800, gain: 0.75 });
    }, 0.5);
  }
  // A shot bursting on a wall or a player
  splash(pos, pitch = 1) {
    if (this.throttle('splash', 50)) return;
    this.at(pos, () => {
      this.noise(0.4, { freq: 2200 * pitch, freqEnd: 140, gain: 0.7 });
      this.tone(130 * pitch, 0.22, { type: 'triangle', freqEnd: 45, gain: 0.45 });
      this.noise(0.5, { type: 'highpass', freq: 3000, gain: 0.09, attack: 0.08, delay: 0.06 }); // sizzle
    }, 0.8, 0);
  }
  // Spitter winding up a fireball: rises until the throw, 0.6 s later
  charge(pos) {
    this.duck(0.6);
    this.at(pos, () => {
      this.noise(0.6, { type: 'bandpass', freq: 500, freqEnd: 3200, q: 2.5, gain: 0.75, attack: 0.4 });
      this.tone(120, 0.6, { type: 'sawtooth', freqEnd: 420, gain: 0.2, attack: 0.4 });
    }, 0.45);
  }
  // Bellows filling up before it spits or bites
  inhale(pos, k = 1, dur = 0.7) {
    this.duck(dur);
    this.at(pos, () => {
      this.noise(dur, { type: 'bandpass', freq: 260 * k, freqEnd: 1900 * k, q: 2, gain: 0.95, attack: dur * 0.7 });
      this.tone(48 * k, dur, { type: 'sawtooth', freqEnd: 118 * k, gain: 0.24, attack: dur * 0.6 });
    }, 0.45);
  }
  bite(pos) {
    this.at(pos, () => {
      this.noise(0.09, { type: 'bandpass', freq: 1900, freqEnd: 700, q: 1.6, gain: 0.9 });
      this.tone(120, 0.16, { type: 'triangle', freqEnd: 45, gain: 0.7 });
    });
  }
  // Husk about to swing, 0.38 s before the hit: a hoarse yell that rises until it lands
  shriek(pos, k = 1) {
    if (this.throttle('shriek', 80)) return;
    this.duck(0.38);
    this.at(pos, () => this.voice(0.46, { f: 150 * k, fEnd: 265 * k, from: UH, to: AH, breath: 0.7, rough: 47, gain: 1.1, attack: 0.05 }));
  }
  // Occasional idle voices, so nothing sneaks up in silence. `k` is how high this one's voice is
  growl(type, pos, k = 1) {
    if (this.throttle('growl', 260)) return;
    const l = 0.8 + Math.random() * 0.5, wide = Math.random() < 0.5;
    this.at(pos, () => {
      if (type === 'husk') {
        this.voice(0.95 * l, { f: 88 * k, fEnd: 66 * k, from: wide ? OO : UH, to: wide ? UH : EH, breath: 0.45, rough: 23, gain: 0.8, attack: 0.25 });
        if (Math.random() < 0.4) this.chain(0.15);
      } else if (type === 'spitter') {
        // Clicks deep in the throat, then a hiss
        for (let i = 0; i < 6; i++) this.voice(0.055, { f: (170 - i * 9) * k, from: EH, breath: 0.8, gain: 0.7, attack: 0.004, delay: i * (0.05 + i * 0.006) });
        this.noise(0.5 * l, { type: 'bandpass', freq: 3400 * k, freqEnd: 1900, q: 2.5, gain: 0.35, attack: 0.15, delay: 0.34 });
      } else if (type === 'bellows') {
        // A slow wheeze in, a wet rumble out
        this.noise(0.8 * l, { type: 'bandpass', freq: 420 * k, freqEnd: 1150 * k, q: 2.2, gain: 0.4, attack: 0.45 });
        this.voice(1.0 * l, { f: 58 * k, fEnd: 43 * k, from: OO, to: UH, breath: 0.6, rough: 13, gain: 0.95, attack: 0.2, delay: 0.75 * l });
      } else {
        this.tone(52 * k, 0.9, { type: 'sawtooth', freqEnd: 38 * k, gain: 0.28, attack: 0.15 });
        this.noise(0.9, { type: 'bandpass', freq: 340 * k, freqEnd: 180, q: 1.5, gain: 0.55, attack: 0.15 });
      }
    });
  }
  pain(type, pos, k = 1) {
    if (this.throttle('pain', 110)) return;
    this.at(pos, () => {
      if (type === 'husk') this.voice(0.24, { f: 190 * k, fEnd: 105 * k, from: AH, to: UH, breath: 0.6, rough: 38, gain: 1.5, attack: 0.012 });
      else if (type === 'bellows') this.voice(0.34, { f: 120 * k, fEnd: 62 * k, from: OO, to: AH, breath: 0.7, rough: 19, gain: 1.6, attack: 0.015 });
      else this.voice(0.2, { f: 390 * k, fEnd: 210 * k, from: EH, to: AH, breath: 0.9, rough: 61, gain: 1.3, attack: 0.008 });
    });
  }
  // The last sound it makes. The body falls to the ground about half a second later
  dying(type, pos, k = 1) {
    if (this.throttle('dying', 90)) return;
    this.at(pos, () => {
      if (type === 'husk') {
        this.voice(0.85, { f: 170 * k, fEnd: 58 * k, from: AH, to: OO, breath: 0.7, rough: 27, gain: 1.4, attack: 0.02 });
        this.chain(0.55);
      } else if (type === 'bellows') {
        this.voice(1.1, { f: 125 * k, fEnd: 36 * k, from: AH, to: OO, breath: 0.8, rough: 15, gain: 1.5, attack: 0.03 });
        this.noise(1.3, { type: 'bandpass', freq: 2400, freqEnd: 260, q: 1.4, gain: 0.5, attack: 0.05, delay: 0.1 }); // the gas going out of it
      } else {
        this.voice(0.6, { f: 470 * k, fEnd: 120 * k, from: EH, to: UH, breath: 1, rough: 70, gain: 0.95, attack: 0.015 });
        this.noise(0.9, { type: 'bandpass', freq: 2600, freqEnd: 500, q: 1.2, gain: 0.3, attack: 0.2, delay: 0.3 }); // the fire in it going out
      }
      this.noise(0.18, { freq: 420, freqEnd: 70, gain: 0.7, delay: 0.55 });
    }, 0.9, 0.6);
  }
  chain(delay = 0) {
    for (let i = 0; i < 4; i++) this.tone(2300 + Math.random() * 2600, 0.07, { type: 'triangle', gain: 0.035, delay: delay + i * 0.045 + Math.random() * 0.03 });
  }
  // Feet of the nearest few; one sound at a time is enough for a crowd
  step(type, pos) {
    if (!this.ctx || G.player.pos.distanceToSquared(pos) > 200 || this.throttle('step', 105)) return;
    this.at(pos, () => {
      if (type === 'husk') this.noise(0.15, { type: 'bandpass', freq: 520 + Math.random() * 260, freqEnd: 240, gain: 0.3, attack: 0.03 }); // drags its feet
      else { this.noise(0.05, { type: 'bandpass', freq: 1500 + Math.random() * 500, q: 1.5, gain: 0.22 }); this.tone(105, 0.06, { freqEnd: 60, gain: 0.16 }); } // claws, then weight
    }, 1.6, 0);
  }
  hop(pos) {
    this.at(pos, () => {
      this.noise(0.26, { type: 'bandpass', freq: 500, freqEnd: 1700, q: 1.2, gain: 0.45, attack: 0.09 });
      this.noise(0.1, { freq: 800, freqEnd: 120, gain: 0.5, delay: 0.32 }); // lands
    });
  }
  claw(pos) { if (!this.throttle('claw', 60)) this.at(pos, () => this.noise(0.14, { type: 'highpass', freq: 1500, gain: 0.4 })); }
  roar(pos) {
    if (this.throttle('roar', 150)) return;
    this.duck(0.7);
    this.at(pos, () => {
      this.tone(95, 0.7, { type: 'sawtooth', freqEnd: 48, gain: 0.4, attack: 0.06 });
      this.tone(143, 0.6, { type: 'square', freqEnd: 60, gain: 0.1, attack: 0.08 });
      this.noise(0.7, { type: 'bandpass', freq: 420, freqEnd: 160, q: 1.5, gain: 0.7, attack: 0.05 });
    }, 0.5);
  }
  slam(pos) {
    this.at(pos, () => {
      this.noise(0.6, { freq: 900, freqEnd: 60, gain: 1 });
      this.tone(75, 0.5, { freqEnd: 26, gain: 1 });
    }, 0.5, 0);
  }
  stomp(pos) {
    if (this.throttle('stomp', 90)) return;
    this.at(pos, () => {
      this.tone(62, 0.16, { freqEnd: 32, gain: 0.55 });
      this.noise(0.09, { freq: 700, freqEnd: 150, gain: 0.35 });
    }, 1.4, 0);
  }
  stagger(pos) { this.at(pos, () => this.tone(500, 0.3, { type: 'triangle', freqEnd: 950, gain: 0.17 }), 0.35); }
  // Fire catching, then the roar of it for as long as an arrival takes
  spawn(pos) {
    if (this.throttle('spawn', 120)) return;
    this.at(pos, () => {
      this.noise(0.55, { type: 'bandpass', freq: 180, freqEnd: 1300, gain: 0.8 });
      this.noise(1.2, { type: 'lowpass', freq: 700, freqEnd: 160, gain: 0.5 });
    }, 0.5);
  }
  denied() { this.tone(140, 0.15, { type: 'square', gain: 0.12 }); this.tone(110, 0.15, { type: 'square', gain: 0.12, delay: 0.1 }); }
  empty() { if (!this.throttle('empty', 200)) this.tone(900, 0.03, { type: 'square', gain: 0.05 }); }
  swap() { this.noise(0.06, { type: 'bandpass', freq: 2500, gain: 0.2 }); }
  magOut() { this.noise(0.05, { type: 'bandpass', freq: 1800, gain: 0.22 }); this.tone(240, 0.05, { type: 'square', freqEnd: 160, gain: 0.05 }); }
  magIn() { this.noise(0.07, { type: 'bandpass', freq: 1100, gain: 0.34 }); this.tone(130, 0.07, { type: 'square', freqEnd: 90, gain: 0.09 }); this.tone(520, 0.16, { type: 'sine', freqEnd: 1040, gain: 0.05, delay: 0.05 }); }
  sticky() { this.tone(420, 0.1, { type: 'square', freqEnd: 220, gain: 0.08 }); }
  stick(pos) { this.at(pos, () => { for (const delay of [0, 0.25, 0.5]) this.tone(1300, 0.05, { type: 'square', gain: 0.08, delay }); }, 0.4, 0); }
  wave() {
    this.tone(110, 0.9, { type: 'sawtooth', freqEnd: 55, gain: 0.22 });
    this.tone(165, 0.9, { type: 'sawtooth', freqEnd: 82, gain: 0.15 });
    this.noise(0.9, { freq: 200, freqEnd: 1500, gain: 0.3 });
  }
  victory() { [262, 330, 392, 523].forEach((f, i) => this.tone(f, 0.5, { type: 'triangle', gain: 0.18, delay: i * 0.12 })); }
}
