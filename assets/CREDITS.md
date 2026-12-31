# Asset credits

Third-party assets used in this project. CC-BY-4.0 requires attribution wherever the project is shown or shared.

| File | Title | Author | License | Source |
|---|---|---|---|---|
| `models/weapons/combat_shotgun.glb` | DOOM eternal combat shotgun | DJ_Nugget (https://sketchfab.com/DJ_Nugget) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/doom-eternal-combat-shotgun-3f2702f13997447cac374ad7f1b89a49 |
| `models/weapons/plasma_rifle.glb` | DOOM eternal plasma rifle | DJ_Nugget (https://sketchfab.com/DJ_Nugget) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/doom-eternal-plasma-rifle-9f5692813f4645c3832bb8469f4dc32e |
| `models/player/slayer_arms.glb`, `models/player/slayer_body.glb`, `models/player/slayer_player.glb` | Doom Slayer | irons3th (https://sketchfab.com/irons3th) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/doom-slayer-e3de321869744c70bd7971be7c6a6fee |

Made for this project, no credit needed: `models/player/marine_player.glb` (the marine on the menu and in co-op, built from
nothing by `scripts/blender/build_marine.py`), and `models/enemies/husk.glb`, `spitter.glb` and `bellows.glb` (built from nothing by
`scripts/blender/build_husk.py`, `build_spitter.py` and `build_bellows.py`). `slayer_player.glb` and `slayer_body.glb`, which it replaced, are no longer loaded by the game.

Changes: files renamed; alternate attachment meshes removed and textures stored as WebP with
`scripts/slim_guns.py`. At load time the legacy
spec/gloss materials are converted to metal/rough (see `src/core/assets.js`).

Player changes: skeleton and animations added, split into first-person arms and a whole body (hidden
parts removed, triangles reduced), materials converted to metal/rough, textures resized. Rebuild with
`scripts/blender/build_slayer.py` from the original download.

Note: these are fan models of weapons and characters designed by id Software. The CC-BY license covers the
modeler's work, not the underlying designs, which belong to id Software. The owner of this game chose on
2026-12-31 to publish with them; if id Software objects, remove them. Players see these credits in
`credits.html`, linked from the title menu: keep both lists the same.
