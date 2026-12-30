# Asset credits

Third-party assets used in this project. CC-BY-4.0 requires attribution wherever the project is shown or shared.

| File | Title | Author | License | Source |
|---|---|---|---|---|
| `models/weapons/combat_shotgun.glb` | DOOM eternal combat shotgun | DJ_Nugget (https://sketchfab.com/DJ_Nugget) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/doom-eternal-combat-shotgun-3f2702f13997447cac374ad7f1b89a49 |
| `models/weapons/plasma_rifle.glb` | DOOM eternal plasma rifle | DJ_Nugget (https://sketchfab.com/DJ_Nugget) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/doom-eternal-plasma-rifle-9f5692813f4645c3832bb8469f4dc32e |
| `models/enemies/husk.glb` | DOOM eternal zombie(earth) | DJ_Nugget (https://sketchfab.com/DJ_Nugget) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/doom-eternal-zombieearth-a75c81037d8d4cb89dd62b00efcaea3c |
| `models/enemies/spitter.glb` | Imp | irons3th (https://sketchfab.com/irons3th) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/imp-b98a2c2bbeb941aea773927d9339999d |
| `models/player/slayer_arms.glb`, `models/player/slayer_body.glb`, `models/player/slayer_player.glb` | Doom Slayer | irons3th (https://sketchfab.com/irons3th) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) | https://sketchfab.com/3d-models/doom-slayer-e3de321869744c70bd7971be7c6a6fee |

Changes: files renamed; alternate attachment meshes removed and textures stored as WebP with
`scripts/slim_guns.py`. At load time the legacy
spec/gloss materials are converted to metal/rough (see `src/core/assets.js`).

Enemy changes: rescaled, invisible wound overlays removed, materials converted to metal/rough,
textures resized, animations added; the zombie was also given a skeleton. Rebuild them with the
scripts in `scripts/blender/`.

Player changes: skeleton and animations added, split into first-person arms and a whole body (hidden
parts removed, triangles reduced), materials converted to metal/rough, textures resized. Rebuild with
`scripts/blender/build_slayer.py` from the original download.

Note: these are fan models of weapons and characters designed by id Software. The CC-BY license covers the
modeler's work, not the underlying designs, which belong to id Software. The owner of this game chose on
2026-12-31 to publish with them; if id Software objects, remove them. Players see these credits in
`credits.html`, linked from the title menu: keep both lists the same.
