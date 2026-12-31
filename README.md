# HELLFORGE: Crucible

A browser arena-shooter prototype (Three.js, no build step): fast movement, a push-forward resource loop and wave combat in an original arena, the Cinder Crucible. Alone, or with up to three friends.

## Run
```
npm start
```
Open http://localhost:8080 and click **ARENA**. Set `PORT` to use another port. Add `?debug` to the URL to run without pointer lock; this also exposes `window.G` in the console.
Add `?player` to look at the multiplayer player model: no enemies, three bots that go through every move, and **V** to see yourself from outside.

`?room=CODE` opens the page with that lobby filled in (this is what the invite link does), and `?lag=80` delays every incoming co-op message by 80 to 120 ms, to test bad connections.

`npm run check` syntax-checks every module and verifies relative imports.

## Controls
| Key | Action |
|---|---|
| WASD / Space / Shift | Move / jump and double jump / dash (2 charges) |
| W into a platform | **Climb** onto any edge within reach, from the ground or in mid-air. S lets go, Space jumps off the top |
| LMB / RMB | Fire / weapon mod, see Weapons |
| 1 to 3, wheel, Q | Switch weapon / last weapon |
| F | Melee, or **execute** a staggered enemy (it flashes orange and blue) → health |
| C | **Ripper**: kill an enemy with fuel → ammo spray (husk 1 pip, spitter and bellows 2, brute 3) |
| G | **Ember Burst**: set enemies on fire in a cone → hits on burning enemies drop armor |
| E (hold) | Co-op: help up a teammate who is down |

## Customizing
**CUSTOMIZE** on the main menu changes your marine: six mask sets, or mouthpiece, eyes and headband one by one, and the color of every part. It is saved in the browser and shown on the menu; drag to turn the figure.

## Playing with friends
**PLAY WITH FRIENDS**, then **CREATE A LOBBY**. Give the others the five-letter code or the invite link. Up to 4 players, each on any quality level.

- **On one Wi-Fi:** `npm start` prints an address friends can open. Windows may ask to let Node through the firewall.
- **Over the internet:** https://hellforge.hellforge-crucible.workers.dev, or https://hellforge-two.vercel.app. Vercel only
  hands out the files; its lobbies run on Cloudflare too, so publish both whenever `PROTOCOL` in `server/room.mjs` goes up.

Everyone wears the same suit; the color of the stripes on shoulder, chest and hands and the name above the head tell who is who.
Whoever creates the lobby is the host: their browser runs the enemies and waves. If the host leaves or closes the tab, the run ends for everyone.
A player at 0 health is down; a teammate holds E next to them for 2.5 s, or they get up when the wave is cleared. When everyone is down the run is over.
Each extra player adds 40% more enemies, 25% more enemy health and 2 more alive at once; from 3 players on, a third Brute. Esc does not stop the fight.

### Publishing on Cloudflare for free
The game is online already. After changing it, run `npx wrangler deploy` again; a run in progress may be cut off. From scratch:
1. Make a free account at cloudflare.com. No card is needed; stay on the free plan.
2. Run `npx wrangler login` in this folder and approve it in the browser.
3. Run `npx wrangler deploy`. It prints the game's address. `npx wrangler dev` runs the same thing on this PC only.

The settings are in `wrangler.jsonc`; `.assetsignore` lists what is not published. The free plan has a daily limit, by our estimate about 9 hours of play a day for a full
room of 4. Past it, rooms stop until the next day; nothing is charged. Two players have been tested online, four on one PC.
The fan-made models are published too, with their credits in `credits.html`. See the note in `assets/CREDITS.md`.

## Weapons
| Key | Weapon | Ammo | Best for | RMB |
|---|---|---|---|---|
| 1 | Scattergun | 1 shell | Close and middle range | Hold to ready the sticky bomb, LMB launches it |
| 2 | Pulse Rifle | 1 cell | Steady damage at any range | Hold to aim, LMB fires precision shots (3 cells) |
| 3 | Siege Launcher | 1 rocket | Groups. Blasts close to you hurt a little and throw you | Bursts shells in flight |

All three deal roughly 100 to 130 damage a second to one target; they differ in range, ammo and crowds. A gun
recovers while it is put away, and `SWITCH_GAP` in `src/weapons/defs.js` limits what fast switching adds.

## Arena
A round pit 92 m across. The inner court has a dais, four lava pools, four ledges and four high perches with launch pads.
Around it: four bastions, each with a bridge to its ledge (cross it or pass underneath), ruins for cover and four more lava pools.

## Enemies
Enemies appear in open spots 11 to 28 m from the player, never in fixed places. On MEDIUM and HIGH they burn into being inside
a column of fire; on MICROWAVE and LOW they climb out of glowing ground. Both take 1.1 s, during which they can't act or be hurt.

| Enemy | Threat | Counter |
|---|---|---|
| Husk | Shambles in and claws | Keep moving, or execute it for health |
| Spitter | Fireballs from range, claws up close. Circles, leaps aside, and runs on all fours when far away | Strafe, use cover |
| Bellows | Floats overhead, spits brimstone that bends after you and leaves a burning pool, dives to bite | Stick one bomb on it (SCATTERGUN, hold RMB): it chokes and sinks for 5 s, ready to execute |
| Brute | Fist slam with a ground shockwave, long charge, leap onto ledges | Jump the shockwave; sidestep the charge so it hits a wall and stuns itself |

A run is 8 waves. Brutes arrive in wave IV and bellows in wave V, with at most two of each alive at once.

## Quality levels
Settings, Video. The first visit picks a level from the graphics chip; the player's own choice is kept after that.

| Level | For | What it does |
|---|---|---|
| MICROWAVE | No graphics card, or a very old one | At most about 800 x 450, 256 px textures, light baked into the arena, simple models, few effects, no title character |
| LOW | Older laptops, basic chips | 75% resolution, 512 px textures, simple lighting, soft patches instead of shadows |
| MEDIUM | Built-in graphics | 85% resolution, full materials, shadows |
| HIGH | A real graphics card | Full resolution, sharper soft shadows, lantern light, dense effects |

**Levels change the picture only.** Walls, lava, spawn rules, timing, damage and enemy behaviour are the same on all four, so
players on different levels can share a fight. Keep it that way: never let `level()` or a random number decide
anything in `solid()`, `nav.js`, `director.js` or enemy AI timing that others would have to agree on without being told.

Presets are `PRESETS` in `src/core/settings.js`. Materials, texture size and anti-aliasing change after a reload.

## Project layout
```
index.html            page shell + HUD markup
assets/
  models/weapons/     glTF viewmodels (see assets/CREDITS.md)
  models/player/      first-person arms and the marine, rigged and animated (built by scripts/blender/)
  models/enemies/     rigged, animated enemies (built by scripts/blender/)
serve.js              zero-dependency local server: files and co-op rooms
server/
  room.mjs            the rules of a room: codes, 4 places, passing messages on (knows nothing about the game)
  websocket.js        WebSockets for serve.js
  worker.mjs          the same rooms on Cloudflare
wrangler.jsonc        Cloudflare settings
styles/
  main.css            base page, main menu, pause overlay, color tokens
  menu.css            settings and customize drawers
  hud.css             in-game HUD
  coop.css            lobby screen, team list, names above heads
src/
  main.js             renderer, game loop, state flow (menu/playing/paused/dead/won)
  core/               state.js (shared context G + math helpers), input.js, audio.js (synthesized SFX, 3D placement),
                      music.js (adaptive combat music),
                      assets.js (glTF loading, incl. legacy spec/gloss material support),
                      quality.js (what each level builds), lod.js (fewer triangles for shadows and distance),
                      textures-memory.js (frees picture copies the game no longer needs)
  world/              arena.js (builds the Crucible), textures.js (procedural surface maps),
                      geometry.js (rock, paving, merging), molten.js (lava, glow),
                      collision.js (AABBs, rays, lava, radial wall),
                      nav.js (walking grid: paths to each player, open spots to appear in)
  player/             player.js (movement), climb.js (ledge climbing), hands.js (free hands posed by code),
                      character.js (arms that work the guns), avatar.js (the marine and its moves),
                      figure.js (your own marine: on the menu, and as your shadow), look.js (mask pieces and colors), preview.js (the ?player mode),
                      abilities.js (execution, ripper, ember burst, melee)
  weapons/            defs.js (tuning), models.js (viewmodels), stage.js (viewmodel camera + lights),
                      forge.js (guns built in code), weapons.js (firing, stickies, shells, zoom),
                      gear.js (the Ripper chainsaw)
  enemies/            defs.js (tuning + hit spheres), models.js (fallback rigs), rigged.js (glTF rigs + clip blending),
                      enemies.js (AI, damage), brute.js (Brute model, animation, AI),
                      attacks.js (what monsters attack with: shots, claw marks, shockwaves, patches on the ground)
  pickups/            pickups.js (health / armor / ammo drops, all drawn together)
  fx/                 effects.js (particles, tracers, light flashes, explosions), blobs.js (contact shadows when real ones are off),
                      entrance.js (how enemies arrive: fire, or out of the ground)
  net/                link.js (the connection), coop.js (the room, teammates, events, down and revive),
                      world.js (packs the host's enemies and follows them on the other side)
  ui/                 hud.js (segmented bars, prompts, feedback), coop-ui.js (lobby screen, team list, names),
                      settings-panel.js, customize.js (the drawer that changes your marine)
  encounter/          waves.js (wave data), director.js (spawning, wave flow, stats)
scripts/check.js      module/import checker
scripts/slim_guns.py  shrinks downloaded gun models (drops hidden parts, WebP textures)
```

## Extending
- **New material in code:** use `surfaceMaterial()` from `src/core/quality.js` instead of `new MeshStandardMaterial`, so the lower levels get their cheaper version.
- **New weapon:** add tuning to `src/weapons/defs.js` and its `ORDER`, a `weapon<n>` key in `src/core/settings.js`, a model (a builder in `BUILD` in `src/weapons/forge.js`, or a .glb as below), and a fire branch in `Weapons.fire()` if no existing one fits (`pellets` and `shell` are ready to use).
- **Weapon model (.glb):** put the file in `assets/models/weapons/` and add a `model` block to its entry in `defs.js` (`url`, `forward` axis, `length`, `hide`, `muzzle`; the fields are documented at the top of that file). The procedural model shows until the file loads, and stays if loading fails. Credit the asset in `assets/CREDITS.md`.
- **Hand animations:** each weapon's `clips` prefix in `defs.js` picks `<prefix>_idle / _fire / _reload` from `slayer_arms.glb`. `hand_punch` and `hand_saw` (right-hand punch, chainsaw) play while the gun is away, timed by `PUNCH` and `RIP` in `abilities.js`; `SAW` in the clip script must match `RIP`. Grips and timing live in `scripts/blender/slayer_clips.py`; keep `RELOAD` in `weapons.js` in step with it.
- **Co-op:** `G.net` is null when alone. The host decides about waves, enemy movement and enemy health; each player decides what hits them and owns their own pickups. Everyone sends one message 15 times a second: a `snapshotOf()` plus the events since the last one (`tell()` in `coop.js`; new events go in the table there). The host adds the enemies. Raise `PROTOCOL` in both `server/room.mjs` and `src/net/link.js` when old and new versions can't play together.
- **New enemy attack:** `src/enemies/attacks.js` has the parts, and its header shows how to use them. A new thing to throw is one line in `SHOTS` (colors, size, speed, damage, and optionally an arc, homing, or a pool it leaves). `fire` is in use; `acid` and `hex` are ready for monsters to come. Shots reach the other players by themselves.
- **New enemy attack in co-op:** aim at `e.target`, not `G.player`; it may be a teammate. Announce it with a cue (`CUES` in `enemies.js`) so the others see it, and let only the player who is hit take the damage.
- **How players look:** `src/player/avatar.js` shows this project's own marine, `marine_player.glb`. Build it with `blender -b --factory-startup --python scripts/blender/build_marine.py -- scripts/blender/marine rig_export`: body in `build_marine.py`, masks in `marine_masks.py`, skeleton, moves and baked textures in `marine_rig.py` (it reads the moves from `scripts/blender/marine/moves.blend`). The textures hold no paint: the vertex attribute `_SLOT` says which paint a spot has (armor, stripes, mask, mouthpiece, headband) and the shader adds its color. Colors and mask sets are in `src/player/look.js`; a new mask piece goes into `marine_masks.py` and `STYLES`. Look at the moves with `?player`.
- **Hands that touch the world:** `src/player/hands.js` poses a separate copy of the same arms by code, with IK and per-finger curls (`CURLS`). Give each hand a target in the arena every frame; `ClimbHands` in `climb.js` is the example. No Blender needed. Climb reach and speed are the constants at the top of `climb.js`.
- **Husk, spitter and bellows models:** built from nothing by `scripts/blender/build_husk.py`, `build_spitter.py` and `build_bellows.py`, which share `monster.py` (sculpting with blended shapes, baking onto a light mesh, skeleton, moves). Run `blender -b --factory-startup --python scripts/blender/build_husk.py -- <folder for pictures> look`, then `moves` to see the moves and `export` to write the game's file. A new monster is one more file like these. Clips called `run2`, `death3` and so on are picked at random as variations. `SPEED` in the script must match `speed` in `defs.js`, or the feet slide.
- **New enemy:** add tuning to `src/enemies/defs.js`, a rig builder in `src/enemies/models.js`, and an AI method in `Enemies.update()`. For a bigger one built in code, follow `src/enemies/brute.js` and set `procedural: true`.
- **New sound:** add a method to `src/core/audio.js`; `voice()` there makes throats for monsters; wrap it in `this.at(pos, ...)` to place it in the arena.
- **Music:** riffs, drum patterns and tempo are at the top of `src/core/music.js`; `mood()` decides how intense it gets.
- **Arena layout:** `solid()` calls in `src/world/arena.js` make both the block and its collision; `ARENA_R` in `collision.js` is the radius. The walking grid builds itself from them. Leave gaps of 2 m or more so a Brute fits through.
- **How enemies arrive:** `ENTRANCE` in `src/enemies/defs.js` is the time, `SPAWN_RANGE` in `waves.js` the distance, `src/fx/entrance.js` the look.
- **New wave or encounter:** edit `src/encounter/waves.js` (counts per type, alive cap, optional hint; `TYPE_CAP` limits a type).
- **HUD bar sizes:** each vitals segment is 10 points, and raising `maxHealth` / `maxArmor` adds segments automatically.

## Next milestones
4: Warden / Tyrant enemies · 5: swing bars, art pass · 6: menus, difficulty, tuning
