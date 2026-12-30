// Player settings: key bindings, controls, gameplay, video and audio. Saved to localStorage.
// Systems read values with settings.get('section.key') (cheap; safe to call every frame) and
// react to changes with settings.on(listener). The settings panel (ui/settings-panel.js) is built
// from SCHEMA, so adding an entry here is enough to expose a new option.

const STORAGE_KEY = 'hellforge.settings.v1';

// Bindable actions. Codes are KeyboardEvent.code values, or Mouse0..Mouse4 for mouse buttons.
export const ACTIONS = [
  { id: 'forward', label: 'Move forward', key: 'KeyW', group: 'Movement' },
  { id: 'back', label: 'Move back', key: 'KeyS', group: 'Movement' },
  { id: 'left', label: 'Strafe left', key: 'KeyA', group: 'Movement' },
  { id: 'right', label: 'Strafe right', key: 'KeyD', group: 'Movement' },
  { id: 'jump', label: 'Jump / double jump', key: 'Space', group: 'Movement' },
  { id: 'dash', label: 'Dash', key: 'ShiftLeft', group: 'Movement' },
  { id: 'fire', label: 'Fire', key: 'Mouse0', group: 'Combat' },
  { id: 'mod', label: 'Weapon mod (hold)', key: 'Mouse2', group: 'Combat' },
  { id: 'melee', label: 'Melee / execute', key: 'KeyF', group: 'Combat' },
  { id: 'ripper', label: 'Ripper', key: 'KeyC', group: 'Combat' },
  { id: 'ember', label: 'Ember burst', key: 'KeyG', group: 'Combat' },
  { id: 'revive', label: 'Help a teammate up (hold)', key: 'KeyE', group: 'Combat' },
  { id: 'weapon1', label: 'Scattergun', key: 'Digit1', group: 'Weapons' },
  { id: 'weapon2', label: 'Pulse rifle', key: 'Digit2', group: 'Weapons' },
  { id: 'weapon3', label: 'Harrow', key: 'Digit3', group: 'Weapons' },
  { id: 'weapon4', label: 'Siege launcher', key: 'Digit4', group: 'Weapons' },
  { id: 'weapon5', label: 'Rail lance', key: 'Digit5', group: 'Weapons' },
  { id: 'lastWeapon', label: 'Last weapon', key: 'KeyQ', group: 'Weapons' },
];

// Quality presets. Picking one writes these values; editing any of them afterwards shows CUSTOM.
// `shading` is explained in core/quality.js; it, `textures` and `antialias` apply after a reload.
export const PRESETS = {
  microwave: { renderScale: 0.5, shadows: 'off', particles: 'minimal', anisotropy: 1, ambient: false, antialias: false, shading: 'flat', textures: 256 },
  low: { renderScale: 0.75, shadows: 'off', particles: 'low', anisotropy: 2, ambient: false, antialias: false, shading: 'simple', textures: 512 },
  medium: { renderScale: 0.85, shadows: 'low', particles: 'medium', anisotropy: 4, ambient: true, antialias: true, shading: 'full', textures: 1024 },
  high: { renderScale: 1, shadows: 'high', particles: 'high', anisotropy: 16, ambient: true, antialias: true, shading: 'rich', textures: 1024 },
};

// Starting level for a graphics chip, from the name the browser reports
function presetFor(gpu) {
  if (/swiftshader|llvmpipe|softpipe|basic render|software/i.test(gpu)) return 'microwave'; // no graphics chip at all
  if (/\bhd graphics|\bgma\b|g(ma)?[34]\d express|mali|adreno|powervr|radeon hd|geforce (\d{3}m?\b|gt \d)/i.test(gpu)) return 'low';
  if (/intel(?!.*\barc\b)|radeon(\(tm\))? (vega \d+ )?graphics/i.test(gpu)) return 'medium';
  return 'high';
}

// Panel layout and value metadata. type: slider | toggle | choice | keys
export const SCHEMA = [
  { tab: 'controls', title: 'CONTROLS', sections: [
    { title: 'MOUSE', items: [
      { key: 'controls.sensitivity', label: 'Sensitivity', type: 'slider', min: 0.1, max: 4, step: 0.05, fmt: (v) => v.toFixed(2) },
      { key: 'controls.aimSensitivity', label: 'Aim sensitivity', hint: 'While zoomed with the pulse rifle or rail lance', type: 'slider', min: 0.1, max: 1.5, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
      { key: 'controls.invertY', label: 'Invert Y axis', type: 'toggle' },
      { key: 'controls.wheelSwitch', label: 'Mouse wheel switches weapon', type: 'toggle' },
    ] },
    { title: 'KEY BINDINGS', items: [{ type: 'keys' }] },
  ] },
  { tab: 'gameplay', title: 'GAMEPLAY', sections: [
    { title: 'CAMERA', items: [
      { key: 'gameplay.fov', label: 'Field of view', type: 'slider', min: 70, max: 120, step: 1, fmt: (v) => `${v}°` },
      { key: 'gameplay.weaponFov', label: 'Weapon field of view', type: 'slider', min: 45, max: 75, step: 1, fmt: (v) => `${v}°` },
      { key: 'gameplay.shake', label: 'Screen shake', type: 'slider', min: 0, max: 1, step: 0.05, fmt: pct },
      { key: 'gameplay.bob', label: 'View bobbing', type: 'slider', min: 0, max: 1, step: 0.05, fmt: pct },
    ] },
    { title: 'INTERFACE', items: [
      { key: 'gameplay.hudScale', label: 'HUD scale', type: 'slider', min: 0.75, max: 1.3, step: 0.05, fmt: pct },
      { key: 'gameplay.crosshairScale', label: 'Crosshair size', type: 'slider', min: 0.6, max: 1.6, step: 0.05, fmt: pct },
      { key: 'gameplay.showFps', label: 'Show FPS counter', type: 'toggle' },
    ] },
  ] },
  { tab: 'video', title: 'VIDEO', sections: [
    { title: 'QUALITY', items: [{ key: 'video.preset', type: 'preset' }] },
    { title: 'ADVANCED', items: [
      { key: 'video.renderScale', label: 'Render scale', type: 'slider', min: 0.3, max: 1, step: 0.05, fmt: pct },
      { key: 'video.dynamicResolution', label: 'Dynamic resolution', hint: 'Adjusts render scale to hold a smooth 60 FPS', type: 'toggle' },
      { key: 'video.shadows', label: 'Shadows', type: 'choice', options: [['off', 'OFF'], ['low', 'LOW'], ['high', 'HIGH']] },
      { key: 'video.particles', label: 'Effects density', type: 'choice', options: [['minimal', 'MIN'], ['low', 'LOW'], ['medium', 'MED'], ['high', 'HIGH']] },
      { key: 'video.shading', label: 'Lighting and materials', hint: 'Applies after reloading the page', type: 'choice', options: [['flat', 'FLAT'], ['simple', 'SIMPLE'], ['full', 'FULL'], ['rich', 'RICH']] },
      { key: 'video.textures', label: 'Texture size', hint: 'Applies after reloading the page', type: 'choice', options: [[256, '256'], [512, '512'], [1024, '1024']] },
      { key: 'video.anisotropy', label: 'Texture filtering', type: 'choice', options: [[1, 'OFF'], [2, '2×'], [4, '4×'], [16, '16×']] },
      { key: 'video.ambient', label: 'Ambient embers', type: 'toggle' },
      { key: 'video.antialias', label: 'Anti-aliasing', hint: 'Applies after reloading the page', type: 'toggle' },
    ] },
  ] },
  { tab: 'audio', title: 'AUDIO', sections: [
    { title: 'VOLUME', items: [
      { key: 'audio.master', label: 'Master volume', type: 'slider', min: 0, max: 1, step: 0.01, fmt: pct },
      { key: 'audio.music', label: 'Music', type: 'slider', min: 0, max: 1, step: 0.01, fmt: pct },
      { key: 'audio.effects', label: 'Sound effects', type: 'slider', min: 0, max: 1, step: 0.01, fmt: pct },
      { key: 'audio.muteUnfocused', label: 'Mute when window loses focus', type: 'toggle' },
    ] },
  ] },
];

function pct(v) { return `${Math.round(v * 100)}%`; }

function defaults() {
  return {
    keys: Object.fromEntries(ACTIONS.map((a) => [a.id, a.key])),
    controls: { sensitivity: 1, aimSensitivity: 0.5, invertY: false, wheelSwitch: true },
    gameplay: { fov: 90, weaponFov: 58, shake: 1, bob: 1, hudScale: 1, crosshairScale: 1, showFps: false },
    video: { preset: 'high', dynamicResolution: true, tuned: false, suggested: 'high', ...PRESETS.high },
    coop: { name: '' },
    audio: { master: 1, music: 0.7, effects: 1, muteUnfocused: false },
  };
}

// Sections a "reset" on each panel tab restores
const TAB_SECTIONS = { controls: ['controls', 'keys'], gameplay: ['gameplay'], video: ['video'], audio: ['audio'] };
const PRESET_KEYS = Object.keys(PRESETS.high);

class Settings {
  constructor() {
    this.data = defaults();
    this.listeners = new Set();
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved) for (const s in this.data) Object.assign(this.data[s], saved[s] || {});
      // An action added since then stays unbound if the player already uses its key for something else
      if (saved?.keys) for (const { id } of ACTIONS) if (!(id in saved.keys) && Object.values(saved.keys).includes(this.data.keys[id])) this.data.keys[id] = '';
      // Presets change between versions; a custom mix from before keeps its values and gets MEDIUM for new ones
      const v = this.data.video, old = saved?.video;
      if (old && PRESETS[v.preset]) Object.assign(v, PRESETS[v.preset]);
      else if (old) for (const k in PRESETS.medium) if (!(k in old)) v[k] = PRESETS.medium[k];
    } catch { /* corrupt or blocked storage: keep defaults */ }
  }

  get(path) {
    const [s, k] = path.split('.');
    return this.data[s][k];
  }

  set(path, value) {
    const [s, k] = path.split('.');
    if (this.data[s][k] === value) return;
    this.data[s][k] = value;
    if (s === 'video' && PRESET_KEYS.includes(k)) this.data.video.preset = this.matchPreset();
    this.save();
    this.emit(path);
  }

  applyPreset(name) {
    Object.assign(this.data.video, PRESETS[name], { preset: name });
    this.save();
    this.emit('video.*');
  }

  get tuned() { return this.data.video.tuned; }

  // Once per player: starts them on the level their graphics chip can hold. Whatever they pick
  // afterwards is kept.
  tuneFor(gpu) {
    const v = this.data.video;
    if (v.tuned) return;
    v.tuned = true;
    v.suggested = presetFor(gpu);
    if (v.preset === 'high') this.applyPreset(v.suggested);
    else this.save();
  }

  matchPreset() {
    const v = this.data.video;
    return Object.keys(PRESETS).find((p) => PRESET_KEYS.every((k) => PRESETS[p][k] === v[k])) || 'custom';
  }

  binding(action) { return this.data.keys[action]; }

  // Binds `code` to `action`. If another action already used that code it takes the old one, so
  // nothing is ever left unbound by accident. Returns the id of the swapped action, if any.
  bind(action, code) {
    const keys = this.data.keys;
    const prev = keys[action];
    const other = Object.keys(keys).find((a) => a !== action && keys[a] === code);
    if (other) keys[other] = prev;
    keys[action] = code;
    this.save();
    this.emit('keys.*');
    return other || null;
  }

  resetTab(tab) {
    const d = defaults();
    const { tuned, suggested } = this.data.video;
    for (const s of TAB_SECTIONS[tab]) this.data[s] = d[s];
    Object.assign(this.data.video, { tuned, suggested });
    if (tab === 'video') Object.assign(this.data.video, PRESETS[suggested], { preset: suggested });
    this.save();
    this.emit(`${tab}.*`);
    if (tab === 'controls') this.emit('keys.*');
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(path) { for (const fn of this.listeners) fn(path); }

  save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data)); } catch { /* storage full or blocked */ }
  }
}

export const settings = new Settings();

// Effects density multiplier for the current particle setting
export function particleDensity() {
  return { minimal: 0.15, low: 0.35, medium: 0.65, high: 1 }[settings.get('video.particles')] ?? 1;
}

const NAMES = {
  Space: 'SPACE', ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT', ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL',
  AltLeft: 'L-ALT', AltRight: 'R-ALT', MetaLeft: 'L-META', MetaRight: 'R-META', Tab: 'TAB', CapsLock: 'CAPS',
  Enter: 'ENTER', Backspace: 'BKSP', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', ArrowUp: '↑', ArrowDown: '↓',
  ArrowLeft: '←', ArrowRight: '→', Insert: 'INS', Delete: 'DEL', Home: 'HOME', End: 'END', PageUp: 'PGUP',
  PageDown: 'PGDN', Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', Mouse3: 'MOUSE 4', Mouse4: 'MOUSE 5',
};

// Short display name for a binding code (KeyW → W, Digit1 → 1, Mouse2 → RMB)
export function keyName(code) {
  if (!code) return '—';
  if (NAMES[code]) return NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `NUM ${code.slice(6)}`;
  return code.toUpperCase();
}
