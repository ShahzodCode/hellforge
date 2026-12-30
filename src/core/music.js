// Adaptive combat music, synthesized with WebAudio (no audio files).
//
// A 16-step sequencer schedules notes a little ahead of time. Layers switch on with the mood:
//   0 calm    low drone and a slow heartbeat (title screen, defeat, victory)
//   1 tense   adds a pulsing bass and light hats (between waves)
//   2 fight   adds drums and the main riff
//   3 frenzy  adds double kick, sustained power chords and a siren lead (crowds, Brutes, low health)
// Going up happens on the next half bar; calming down waits for a few quieter bars.
import { G } from './state.js';

const BPM = 138;
const STEP = 60 / BPM / 4;  // a sixteenth note
const LOOKAHEAD = 0.25;     // seconds scheduled in advance, so a slow frame can't cause a gap
const HOLD_BARS = 2;        // quieter bars needed before the music steps down
const ROOT = 38;            // D2; the riffs sit in D phrygian

// Semitones above the root per sixteenth; '.' rests, '-' lets the previous note ring
const RIFFS = [
  ['0 . 0 0 . 0 0 . 3 - . 0 1 - 0 .', '0 . 0 0 . 0 0 . 6 - 5 - 3 - 1 .'],
  ['0 0 . 0 0 . 0 0 . 0 1 . 3 . 1 .', '0 0 . 0 0 . 0 0 . 0 8 - 7 - 1 .'],
  ['0 - . 0 . 0 1 - . 0 . 0 5 - 3 -', '0 - . 0 . 0 1 - . 0 . 0 6 - 1 -'],
].map((riff) => riff.map((bar) => bar.split(' ')));
const CHORDS = [[0, 0, 3, 1], [0, 1, 0, 5], [0, 3, 5, 1]]; // one per bar, per riff
const LEAD = [12, 13, 12, 18, 12, 13, 19, 18];
const KICK = ['x...x...x...x...', 'x..x..x.x..x..x.', 'x.xxx.x.x.xxx.xx']; // tense heartbeat uses its own
const SNARE = '....x.......x...';

const hz = (note) => 440 * Math.pow(2, (note - 69) / 12);

// Reads the game only; nothing here affects play.
export function mood() {
  const d = G.director, p = G.player;
  if (G.state === 'menu' || G.state === 'dead' || G.state === 'won' || !d || d.phase === 'done') return 0;
  if (d.phase !== 'fight') return 1;
  const alive = G.enemies.list.filter((e) => !e.dead);
  return alive.length >= 7 || p.health <= 30 || alive.some((e) => e.type === 'brute') ? 3 : 2;
}

export class Music {
  constructor(ctx, out, noiseBuf) {
    this.ctx = ctx;
    this.noiseBuf = noiseBuf;
    this.level = 0;
    this.want = 0;
    this.quietBars = 0;
    this.step = 0;
    this.nextT = 0;
    this.riff = 0;
    this.muffled = false;

    // Everything passes one lowpass, which closes while paused or dead
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 18000;
    this.bus = ctx.createGain();
    this.bus.connect(this.tone);
    this.tone.connect(out);

    // Guitars share one distortion so the notes of a chord grind against each other, then a "cabinet"
    this.guitar = ctx.createGain();
    this.guitar.gain.value = 1;
    const drive = ctx.createWaveShaper(), curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / 512 - 1) * 9);
    drive.curve = curve;
    drive.oversample = '2x';
    const low = this.filter('lowpass', 3400, 0.8), high = this.filter('highpass', 75), honk = this.filter('peaking', 750, 0.9);
    honk.gain.value = -5;
    const amp = ctx.createGain();
    amp.gain.value = 0.17;
    this.guitar.connect(drive);
    drive.connect(high); high.connect(honk); honk.connect(low); low.connect(amp); amp.connect(this.bus);

    this.startDrone();
  }

  filter(type, freq, q = 0.7) {
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    return f;
  }

  // Two detuned saws and a fifth through a slowly breathing filter; always on, louder when calm
  startDrone() {
    const f = this.filter('lowpass', 260, 3), lfo = this.ctx.createOscillator(), depth = this.ctx.createGain();
    lfo.frequency.value = 0.07;
    depth.gain.value = 130;
    lfo.connect(depth); depth.connect(f.frequency); lfo.start();
    this.drone = this.ctx.createGain();
    this.drone.gain.value = 0.0001;
    for (const [note, detune, gain] of [[ROOT, -7, 0.5], [ROOT, 6, 0.5], [ROOT + 7, 3, 0.22], [ROOT - 12, 0, 0.6]]) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = hz(note); o.detune.value = detune; g.gain.value = gain;
      o.connect(g); g.connect(f); o.start();
    }
    f.connect(this.drone);
    this.drone.connect(this.bus);
  }

  // Called every frame with the mood (0..3)
  update(want, muffled = false) {
    const now = this.ctx.currentTime;
    if (this.ctx.state !== 'running') return;
    this.want = want;
    if (want === 0 && this.level > 0) this.setLevel(0); // the run ended: stop at once
    if (muffled !== this.muffled) {
      this.muffled = muffled;
      this.tone.frequency.setTargetAtTime(muffled ? 420 : 18000, now, 0.12);
    }
    if (this.nextT < now) this.nextT = now + 0.05; // first call, or the tab was asleep
    while (this.nextT < now + LOOKAHEAD) {
      this.schedule(this.nextT);
      this.nextT += STEP;
    }
  }

  setLevel(level) {
    // From calm, start the pattern from the top with the riff for this wave
    if (this.level === 0 && level > 0) this.step = 0;
    this.level = level;
    this.quietBars = 0;
  }

  // Plays one sixteenth at time t
  schedule(t) {
    let s = this.step % 16;
    if (s % 8 === 0 && this.want > this.level) { this.setLevel(this.want); s = this.step % 16; }
    if (s === 0 && this.want < this.level && ++this.quietBars > HOLD_BARS) this.setLevel(this.level - 1);
    if (this.want >= this.level) this.quietBars = 0;
    const L = this.level, bar = Math.floor(this.step / 16);
    if (s === 0) {
      this.drone.gain.setTargetAtTime([0.2, 0.13, 0.06, 0.05][L], t, 0.4);
      // A new riff every 8 bars, starting from a different one each wave
      this.riff = (Math.max(0, G.director?.wave ?? 0) + Math.floor(bar / 8)) % RIFFS.length;
    }
    if (L === 0) {
      if (s === 0 && bar % 2 === 0) { this.kick(t, 0.35); this.kick(t + STEP * 2.5, 0.22); }
    } else {
      this.drums(t, s, bar, L);
      this.strings(t, s, bar, L);
    }
    this.step++;
  }

  drums(t, s, bar, L) {
    if (L === 1) {
      if (s === 0 || s === 3) this.kick(t, s ? 0.35 : 0.5);
      if (s % 4 === 2) this.hat(t, 0.05);
      return;
    }
    const fill = bar % 8 === 7 && s >= 12;
    if (KICK[L - 1][s] === 'x') this.kick(t, L === 3 && s % 4 ? 0.62 : 0.8);
    if (SNARE[s] === 'x' || fill) this.snare(t, fill ? 0.3 + (s - 12) * 0.08 : 0.5);
    if (s % 2 === 0) this.hat(t, s % 4 === 0 ? 0.1 : 0.06, L === 3 && s % 4 === 0 ? 0.13 : 0.04);
    if (s === 0 && bar % 4 === 0) this.crash(t);
  }

  strings(t, s, bar, L) {
    if (L === 1) {
      if (s % 2 === 0) this.bass(t, ROOT + (bar % 4 === 3 && s >= 8 ? 1 : 0), STEP * 1.6, s % 8 === 0 ? 0.3 : 0.2);
      return;
    }
    const cells = RIFFS[this.riff][bar % 4 === 3 ? 1 : 0], cell = cells[s];
    if (cell !== '.' && cell !== '-') {
      const long = cells[s + 1] === '-', note = ROOT + Number(cell);
      const dur = STEP * (long ? 2 : 0.85);
      this.chug(t, note, dur, long);
      this.bass(t, note, dur, 0.3);
    }
    if (L < 3) return;
    if (s === 0) this.chord(t, ROOT + 12 + CHORDS[this.riff][bar % 4], STEP * 15);
    if (bar % 8 >= 4 && s % 2 === 0) this.lead(t, ROOT + 24 + LEAD[(s / 2 + bar) % LEAD.length], STEP * 1.7);
  }

  // ---- Instruments
  voice(type, freq, t, dur, peak, dest, { attack = 0.004, detune = 0, freqEnd = 0, glide = dur } = {}) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.detune.value = detune;
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + glide);
    this.shape(g.gain, t, attack, dur, peak);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.03);
  }
  // Fast rise, slight decay, quick release
  shape(param, t, attack, dur, peak) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(peak * 0.6, t + Math.max(attack + 0.001, dur * 0.75));
    param.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  hiss(t, dur, type, freq, peak, q = 0.7) {
    const n = this.ctx.createBufferSource(), f = this.filter(type, freq, q), g = this.ctx.createGain();
    n.buffer = this.noiseBuf;
    n.loop = true;
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f); f.connect(g); g.connect(this.bus);
    n.start(t, Math.random() * 0.5); n.stop(t + dur + 0.02);
  }

  kick(t, v) {
    this.voice('sine', 165, t, 0.2, v, this.bus, { attack: 0.002, freqEnd: 44, glide: 0.07 });
    this.hiss(t, 0.012, 'highpass', 2500, v * 0.25);
  }
  snare(t, v) {
    this.hiss(t, 0.17, 'bandpass', 1900, v, 0.6);
    this.voice('triangle', 230, t, 0.1, v * 0.6, this.bus, { attack: 0.002, freqEnd: 150 });
  }
  hat(t, v, dur = 0.04) { this.hiss(t, dur, 'highpass', 7500, v); }
  crash(t) { this.hiss(t, 1.4, 'highpass', 4500, 0.13); }
  bass(t, note, dur, v) {
    this.voice('triangle', hz(note), t, dur, v, this.bus);
    this.voice('sine', hz(note - 12), t, dur, v * 0.7, this.bus);
  }
  // Riff notes go in as power chords (root + fifth), doubled and detuned
  chug(t, note, dur, open) {
    const v = open ? 0.3 : 0.22;
    for (const d of [-9, 8]) {
      this.voice('sawtooth', hz(note), t, dur, v, this.guitar, { detune: d });
      this.voice('sawtooth', hz(note + 7), t, dur, v * 0.7, this.guitar, { detune: -d });
    }
  }
  chord(t, note, dur) {
    for (const [n, v] of [[0, 0.1], [7, 0.08], [12, 0.05]]) this.voice('sawtooth', hz(note + n), t, dur, v, this.guitar, { attack: 0.02, detune: n });
  }
  lead(t, note, dur) {
    this.voice('square', hz(note), t, dur, 0.035, this.bus, { attack: 0.01, detune: 6 });
    this.voice('sawtooth', hz(note), t, dur, 0.03, this.bus, { attack: 0.01, detune: -6 });
  }
}
