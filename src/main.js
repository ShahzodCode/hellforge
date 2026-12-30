import * as THREE from 'three';
import { G, rand, damp } from './core/state.js';
import { Input } from './core/input.js';
import { buildWorld, updateWorld } from './world/arena.js';
import { Player } from './player/player.js';
import { Weapons } from './weapons/weapons.js';
import { buildViewmodelStage } from './weapons/stage.js';
import { Enemies } from './enemies/enemies.js';
import { Pickups } from './pickups/pickups.js';
import { FX } from './fx/effects.js';
import { Sfx } from './core/audio.js';
import { HUD } from './ui/hud.js';
import { Abilities } from './player/abilities.js';
import { Figure } from './player/figure.js';
import { ClimbHands } from './player/climb.js';
import { Preview } from './player/preview.js';
import { Director } from './encounter/director.js';
import { settings } from './core/settings.js';
import { level, skipDarkLights } from './core/quality.js';
import { initTextureMemory, setAnisotropy } from './core/textures-memory.js';
import { SettingsPanel } from './ui/settings-panel.js';
import { CoopUI } from './ui/coop-ui.js';
import { Customize } from './ui/customize.js';
import { Coop } from './net/coop.js';

const DEBUG = new URLSearchParams(location.search).has('debug');
const PREVIEW = new URLSearchParams(location.search).has('player'); // look at the player model, see preview.js

// First visit: look at the graphics chip on a throwaway canvas, because the quality level decides how
// the real one is created
if (!settings.tuned) {
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
  if (gl) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    settings.tuneFor(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
skipDarkLights();

// Anti-aliasing can only be chosen when the WebGL context is created, so it applies on reload
const renderer = new THREE.WebGLRenderer({ antialias: level().antialias, powerPreference: 'high-performance' });
initTextureMemory(renderer);
document.body.classList.toggle('plain', level().flat);
renderer.setPixelRatio(basePixelRatio());
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.autoClear = false;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe8d8c0);
scene.fog = new THREE.Fog(0xe0d0b8, 60, 190);
const camera = new THREE.PerspectiveCamera(settings.get('gameplay.fov'), innerWidth / innerHeight, 0.05, 300);
camera.rotation.order = 'YXZ';
scene.add(camera);

// Viewmodel is rendered in its own pass so it never clips into walls.
const { scene: vmScene, camera: vmCamera } = buildViewmodelStage(renderer, innerWidth / innerHeight);

Object.assign(G, { renderer, scene, camera, vmScene, vmCamera });
G.input = new Input(renderer.domElement);
G.input.debug = DEBUG;
G.sfx = new Sfx();
G.fx = new FX(scene);
G.world = buildWorld(scene);
G.player = new Player();
G.enemies = new Enemies(scene);
G.pickups = new Pickups(scene);
G.weapons = new Weapons(vmScene);
G.figure = new Figure(scene);
G.abilities = new Abilities();
G.climbHands = new ClimbHands(scene);
G.hud = new HUD();
G.director = new Director();
G.view = camera;
const preview = PREVIEW ? new Preview(scene) : null;

// ---------- Overlay / state flow ----------
// The overlay has three modes (CSS classes): title, pause and end (death / victory).
const overlay = document.getElementById('overlay');
const overlaySub = document.getElementById('overlaySub');
const startBtn = document.getElementById('startBtn');
const restartBtn = document.getElementById('restartBtn');
const coopBtn = document.getElementById('coopBtn');
const customBtn = document.getElementById('customBtn');
const menuBtn = document.getElementById('menuBtn');
const settingsPanel = new SettingsPanel(document.getElementById('settings'));

const customize = new Customize(document.getElementById('customize'), () => { overlay.classList.remove('customizing'); G.figure.face(); customBtn.focus(); });

function showOverlay(mode, sub, btn) {
  if (mode !== 'title') customize.close();
  overlay.className = mode;
  overlaySub.textContent = sub;
  startBtn.textContent = btn;
  dressMenu();
}

// What the menu offers besides: rooms, and in one of them only the host can start
function dressMenu() {
  const net = G.net, paused = overlay.classList.contains('pause'), title = overlay.classList.contains('title'), waiting = !!net && !net.running;
  coopUI.draw();
  overlay.classList.toggle('room', !!net);
  overlay.classList.toggle('joining', coopUI.open && !net && !paused);
  coopBtn.hidden = !!net || !title;
  customBtn.hidden = !title || !!net; // a lobby wears the standard suit
  restartBtn.hidden = !net && !paused;
  restartBtn.textContent = net ? 'LEAVE LOBBY' : 'RESTART';
  menuBtn.hidden = !!net || title;
  G.figure.dress();
  startBtn.disabled = waiting && net.guest;
  if (waiting) startBtn.textContent = net.host ? (G.state === 'menu' ? 'START THE FIGHT' : 'FIGHT AGAIN') : 'WAITING FOR THE HOST';
}

function lock() {
  if (DEBUG) { onLocked(); return; }
  const r = renderer.domElement.requestPointerLock();
  if (r && r.catch) r.catch(() => {}); // browsers refuse rapid re-locks; user can click again
}

function onLocked() {
  if (settingsPanel.isOpen()) settingsPanel.close();
  customize.close();
  overlay.classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  if (G.state === 'menu' || G.state === 'ready') { G.state = 'playing'; if (!preview && !G.net?.guest) G.director.start(); }
  else if (G.state === 'paused') G.state = 'playing';
}

// Puts everything a run changes back to its starting state. The arena, models and textures stay
// loaded, so nothing is downloaded again.
let deathTimer;
function resetRun() {
  clearTimeout(deathTimer);
  G.enemies.clear();
  G.pickups.clear();
  G.fx.clear();
  G.player = new Player();
  G.abilities = new Abilities();
  G.director = new Director();
  G.weapons.reset();
  G.hud.reset();
  G.trauma = G.hitstop = G.kick = 0;
  updateCamera(0);
  G.state = 'ready';
}

function restart() {
  G.sfx.init();
  coopUI.open = false;
  resetRun();
  // Only stays up if the browser refuses the pointer lock, which it can do right after Esc
  showOverlay('end', 'Ready for another run.', 'CLICK TO FIGHT');
  lock();
}

startBtn.addEventListener('click', () => {
  if (G.net && !G.net.running) { if (G.net.host) { G.sfx.init(); G.net.start(); } return; }
  if (G.state === 'dead' || G.state === 'won') { restart(); return; }
  G.sfx.init();
  lock();
});
restartBtn.addEventListener('click', () => { if (G.net) leaveRoom(''); else restart(); });
document.getElementById('settingsBtn').addEventListener('click', () => {
  G.sfx.init();
  settingsPanel.open();
  overlay.classList.add('withSettings');
});
settingsPanel.onClose = () => overlay.classList.remove('withSettings');
customBtn.addEventListener('click', () => { customize.open(); overlay.classList.add('customizing'); });
settings.on((path) => { if (path === 'look.*') G.figure.dress(); });
// Dragging beside the menu turns the figure
overlay.addEventListener('pointerdown', (e) => {
  if (G.state !== 'menu' || e.target !== overlay || e.button) return;
  overlay.setPointerCapture(e.pointerId);
  const move = (m) => G.figure.turn(m.movementX * 0.01);
  overlay.addEventListener('pointermove', move);
  overlay.addEventListener('lostpointercapture', () => overlay.removeEventListener('pointermove', move), { once: true });
});
menuBtn.addEventListener('click', () => toMenu());

const TITLE = ['title', 'Survive the Cinder Crucible.', 'ARENA'];
function toMenu() {
  resetRun();
  G.state = 'menu';
  document.exitPointerLock();
  document.getElementById('hud').classList.add('hidden');
  G.climbHands.hands.visible = false;
  showOverlay(...TITLE);
}

// Where the marine stands on the menu, -1 (left edge) to 1 (right edge): in the middle of what is left free
function figureSide() {
  const w = innerWidth, drawer = w > 820 ? Math.max(380, Math.min(580, w * 0.46)) : 0; // --drawer-w in main.css
  if (customize.isOpen()) return drawer / w;
  if (settingsPanel.isOpen()) return (drawer + w - 420) / w - 1;
  return w > 820 ? -0.2 : 0;
}

function pause() {
  G.state = 'paused';
  if (G.net?.running) { showOverlay('pause', 'The fight goes on. You can still be hurt.', 'RESUME'); return; } // see simulate()
  const low = quality.slow >= 10 && settings.get('video.preset') !== 'microwave';
  showOverlay('pause', low ? 'Running slowly? Pick a lower quality in Settings, Video.' : '', 'RESUME');
}
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === renderer.domElement) onLocked();
  else if (G.state === 'playing') pause();
});
// ?debug has no pointer lock to release, so Esc pauses directly
if (DEBUG) addEventListener('keydown', (e) => { if (e.code === 'Escape' && G.state === 'playing') pause(); });

G.onDeath = () => {
  if (G.net?.running) { G.net.down(); return; } // teammates can help
  G.state = 'dead';
  G.hud.banner('YOU DIED', 3);
  deathTimer = setTimeout(() => {
    document.exitPointerLock();
    const d = G.director;
    showOverlay('end', `YOU DIED — reached ${d.label}\nKills ${d.kills} · Executions ${d.execs} · Rips ${d.rips}`, 'TRY AGAIN');
  }, 1500);
};

G.onVictory = () => {
  if (G.net) { G.net.finish(true); return; }
  G.state = 'won';
  document.exitPointerLock();
  const d = G.director, t = d.elapsed;
  showOverlay('end',
    `CRUCIBLE CLEARED in ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}\n` +
    `Score ${Math.round(d.score)} · Kills ${d.kills} · Executions ${d.execs} · Rips ${d.rips}`, 'FIGHT AGAIN');
};

// ---------- Co-op, see net/coop.js ----------
const coopUI = new CoopUI({
  onChange: dressMenu,
  onJoin(link) {
    G.net = new Coop(link, {
      begin() { // the host has started a run: straight in if the browser allows it, else after a click
        resetRun();
        showOverlay('end', 'The fight has begun.', 'JOIN THE FIGHT');
        lock();
      },
      end(r) {
        const time = `${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, '0')}`;
        const lines = r.players.map((p) => `${p.name}: ${p.kills} kills · ${p.execs} executions · ${p.rips} rips · down ${p.downs}×`);
        const show = () => {
          document.exitPointerLock();
          showOverlay('end', [r.won ? `CRUCIBLE CLEARED in ${time}` : `EVERYONE IS DOWN: ${r.label}`, ...lines].join('\n'), '');
        };
        if (r.won) { G.state = 'won'; show(); return; }
        G.state = 'dead';
        G.hud.banner('EVERYONE IS DOWN', 3);
        deathTimer = setTimeout(show, 1500);
      },
      closed: leaveRoom,
      changed: dressMenu,
    });
    heartbeat(true);
    dressMenu();
  },
});
dressMenu();

function leaveRoom(reason) {
  if (!G.net) return;
  G.net.leave();
  G.net = null;
  heartbeat(false);
  coopUI.open = !!reason; // the form again, to come back with the same code
  coopUI.say(reason);
  if (G.state === 'menu') showOverlay(...TITLE); else toMenu();
}

// Browsers stop drawing pages that are covered or in the background. In a room the fight has to go on regardless,
// most of all on the host's computer, so a worker's clock steps in whenever frames stop coming.
let beat = null;
function heartbeat(on) {
  beat?.terminate();
  beat = null;
  if (!on) return;
  const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' }));
  beat = new Worker(url);
  URL.revokeObjectURL(url);
  beat.onmessage = () => { const now = performance.now(); if (now - lastFrame > 100) advance(now); };
}

addEventListener('resize', () => {
  renderer.setPixelRatio(quality.base = basePixelRatio());
  renderer.setSize(innerWidth, innerHeight);
  resetQuality(quality.base);
  redraw = 0;
  camera.aspect = vmCamera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  vmCamera.updateProjectionMatrix();
});

// ---------- Main loop ----------
let lastFrame = performance.now();
let redraw = 0; // frames until the still picture behind the pause menu is drawn again

function updateCamera(dt) {
  const p = G.player;
  G.trauma = Math.max(0, G.trauma - dt * 1.8);
  G.kick = damp(G.kick, 0, 14, dt);
  const sh = Math.min(1, G.trauma) ** 2 * settings.get('gameplay.shake');
  const deathDrop = p.dead ? 1.2 : 0;
  camera.position.set(
    p.pos.x + rand(-1, 1) * sh * 0.18,
    p.pos.y + p.eye + p.bobY - p.landDip - deathDrop + rand(-1, 1) * sh * 0.18,
    p.pos.z + rand(-1, 1) * sh * 0.18
  );
  camera.rotation.set(
    p.pitch + p.viewPitch + G.kick + rand(-1, 1) * sh * 0.03,
    p.yaw + rand(-1, 1) * sh * 0.03,
    p.roll + (p.dead ? 0.4 : 0) + rand(-1, 1) * sh * 0.04
  );
  const fov = settings.get('gameplay.fov') + p.fovKick - G.weapons.zoom * 40;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  camera.updateMatrixWorld();
}

// Keeps slower GPUs fluid: about twice a second, compares the average frame time with 60 fps and
// lowers the resolution by as much as it is off. It climbs back after about eight smooth seconds,
// and waits twice as long each time a climb proves too much, so it doesn't keep going back and forth.
const MIN_QUALITY = 0.55; // of the chosen render scale
const quality = { frames: 0, time: 0, easy: 0, wait: 16, slow: 0 }; // easy, wait and slow count half seconds
function basePixelRatio() {
  const ratio = Math.min(devicePixelRatio, 2) * settings.get('video.renderScale');
  // MICROWAVE draws on the processor: never more than about 800 x 450, however large the window is
  return level().flat ? Math.min(ratio, Math.sqrt(360000 / (innerWidth * innerHeight))) : ratio;
}
function setQuality(ratio) {
  quality.ratio = ratio;
  quality.easy = 0;
  fitView();
}
// Resizing the canvas itself stalls the browser for up to a second, so during play its size never
// changes: the picture is drawn into its lower-left part, and CSS stretches that part over the window.
function fitView() {
  const canvas = renderer.domElement, pr = renderer.getPixelRatio(), k = Math.min(1, quality.ratio / quality.base);
  const w = Math.round(canvas.width * k), h = Math.round(canvas.height * k);
  renderer.setViewport(0, 0, w / pr, h / pr);
  renderer.setScissor(0, 0, w / pr, h / pr);
  renderer.setScissorTest(k < 1);
  canvas.style.transformOrigin = '0 100%';
  // One pixel short, so the unused area never blends in along the far edges
  canvas.style.transform = k < 1 ? `scale(${canvas.width / (w - 1)}, ${canvas.height / (h - 1)})` : 'none';
  // Point sprites are sized in canvas pixels
  scene.traverse((o) => { if (o.isPoints) o.material.size = (o.userData.size ??= o.material.size) * k; });
}
function resetQuality(base) {
  Object.assign(quality, { base, min: base * MIN_QUALITY, wait: 16, climbed: false, frames: 0, time: 0 });
  if (renderer.getPixelRatio() !== base) renderer.setPixelRatio(base);
  setQuality(base);
}
function adaptResolution(raw) {
  if (!settings.get('video.dynamicResolution') || raw > 0.15) return; // a one-off hitch says nothing
  quality.frames++;
  quality.time += raw;
  if (quality.frames < 12 || quality.time < 0.5) return;
  const avg = quality.time / quality.frames;
  quality.frames = quality.time = 0;
  if (avg > 1 / 55) {
    if (quality.ratio <= quality.min) { quality.slow = avg > 1 / 35 ? quality.slow + 1 : 0; return; }
    if (quality.climbed) quality.wait = Math.min(120, quality.wait * 2);
    quality.climbed = false;
    setQuality(Math.max(quality.min, quality.ratio * Math.max(0.75, Math.min(0.93, Math.sqrt(1 / 60 / avg)))));
  } else if (avg < 1 / 59 && quality.ratio < quality.base) {
    if (++quality.easy >= quality.wait) { setQuality(Math.min(quality.base, quality.ratio * 1.1)); quality.climbed = true; }
  } else quality.easy = 0;
}

// ---------- Settings that act on the renderer, cameras and HUD ----------
const shadowState = {};
function applySettings(path) {
  // Render scale (also resets dynamic resolution to the new base)
  redraw = 0;
  const base = basePixelRatio();
  if (quality.base === undefined || Math.abs(base - quality.base) > 1e-3 || path === 'video.dynamicResolution') resetQuality(base);

  // Shadows: off / low (1408, hard-edged) / high (4096, soft). Materials recompile on change.
  const sh = settings.get('video.shadows');
  if (sh !== shadowState.mode) {
    shadowState.mode = sh;
    renderer.shadowMap.enabled = sh !== 'off';
    renderer.shadowMap.type = sh === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    const sun = scene.getObjectByName('sun');
    if (sun) {
      const size = sh === 'high' ? 4096 : 1408;
      sun.shadow.mapSize.set(size, size);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    scene.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true;
    });
  }

  // Texture filtering on everything loaded so far (new loads read the setting themselves)
  const aniso = Math.min(settings.get('video.anisotropy'), renderer.capabilities.getMaxAnisotropy());
  if (!path || path === 'video.anisotropy' || path === 'video.*') for (const root of [scene, vmScene]) {
    root.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        for (const k in m) {
          const t = m[k];
          if (t && t.isTexture && !t.isRenderTargetTexture) setAnisotropy(t, aniso);
        }
      }
    });
  }

  // Weapon FOV, HUD and crosshair scale
  const wfov = settings.get('gameplay.weaponFov');
  if (vmCamera.fov !== wfov) { vmCamera.fov = wfov; vmCamera.updateProjectionMatrix(); }
  const hud = document.getElementById('hud').style;
  hud.setProperty('--hud-scale', settings.get('gameplay.hudScale'));
  hud.setProperty('--xs', settings.get('gameplay.crosshairScale'));
  fpsEl.classList.toggle('hidden', !settings.get('gameplay.showFps'));
}
const fpsEl = document.getElementById('fps');
const fps = { frames: 0, t: 0 };
settings.on(applySettings);
applySettings();
// Models that finish loading later get the current texture filtering too
setTimeout(applySettings, 4000);
setTimeout(() => G.sfx.prepare(), 600); // once the title screen is up

// Time comes from the display's own frame timestamp. Reading a clock here instead would add however
// late the callback ran, which shows up as uneven steps while moving.
const STEP = 1 / 20;    // the longest step the game takes at once
const CATCH_UP = 0.3;   // co-op: seconds a slow computer makes up for, so its fight doesn't run in slow motion
const NO_INPUT = { held: () => false, hit: () => false, mouse: { dx: 0, dy: 0, wheel: 0 } };

function simulate(rdt, input) {
  // A heavy blow slows time for a moment. In co-op only for the player who dealt it
  let dt = rdt;
  if (G.hitstop > 0) { G.hitstop -= rdt; dt = rdt * 0.06; }
  const world = G.net ? rdt : dt;
  G.time += world;
  if (G.state === 'ready') updateCamera(rdt); // co-op: watching until the click that starts it
  else {
    G.player.update(dt, input);
    updateCamera(rdt);
    G.abilities.update(dt, input);
    G.weapons.update(dt, input);
    G.climbHands.update(dt); // lowers the gun, so after the weapons
    G.figure.follow(dt);
  }
  preview?.update(dt);
  G.enemies.update(world);
  G.pickups.update(world);
  G.director.update(world);
  G.net?.update(rdt, input);
  G.fx.update(world);
  updateWorld(world);
  G.hud.update(rdt);
  coopUI.update();
}

function frame(now) {
  requestAnimationFrame(frame);
  advance(now);
  draw();
}

function advance(now) {
  const raw = Math.max(0, now - lastFrame) / 1000;
  lastFrame = Math.max(now, lastFrame);
  const rdt = Math.min(raw, STEP);
  fps.frames++; fps.t += raw;
  if (fps.t >= 0.5) { fpsEl.textContent = `${Math.round(fps.frames / fps.t)} FPS`; fps.frames = 0; fps.t = 0; }
  if (G.state === 'playing') adaptResolution(raw);
  const together = G.net?.running && (G.state === 'paused' || G.state === 'ready');

  if (G.state === 'playing' || G.state === 'dead' || G.state === 'won' || together) {
    const time = G.net ? Math.min(raw, CATCH_UP) : rdt, steps = Math.max(1, Math.ceil(time / STEP - 1e-6));
    for (let i = 0; i < steps; i++) {
      simulate(time / steps, together ? NO_INPUT : G.input);
      G.input.endFrame(); // a key press counts once
    }
  } else {
    G.time += rdt * 0.2;
    updateWorld(rdt * 0.2);
    if (G.state === 'menu') {
      G.figure.pose(camera, rdt, customize.isOpen() ? customize.view : 'menu', figureSide());
    }
  }
  G.input.endFrame();
  G.sfx.update(camera);
}

function draw() {
  if (G.state === 'paused' && !G.net && redraw-- > 0) return; // only the lava moves: a few frames a second will do
  redraw = 9;
  renderer.clear();
  const outside = G.state !== 'menu' && preview?.outside;
  if (outside) { G.figure.hide(); G.climbHands.hands.visible = false; } // the whole model shows instead
  G.view = outside ? preview.camera : camera;
  renderer.render(scene, G.view);
  if (G.state !== 'menu' && !outside) {
    renderer.clearDepth();
    renderer.render(vmScene, vmCamera);
  }
}

if (DEBUG) Object.assign(window, { G, preview, coopUI, simulate });
requestAnimationFrame(frame);
