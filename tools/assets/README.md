# Decor and room art pipeline

Everything in `public/assets/decor/v2`, `public/assets/rooms/v2` and
`src/app/mypetpal/game/grid/decor-manifest.ts` is generated from here.
Needs Python 3 with `numpy` and `Pillow`.

```sh
cd tools/assets
python3 rooms.py                  # straighten public/assets/room{1,2,3}.png
python3 calibrate.py MODELS_DIR   # only if the models change
python3 render.py MODELS_DIR      # sprites + manifest
```

`MODELS_DIR` is a folder of Kenney-named `.glb` files (`bedDouble.glb`, `wall.glb`, ...).
The committed art was made from the models bundled in the npm package
`floor-plan-editor@1.0.0` (sha1 `6f3caf46cfc6aae42916a88456ca51e3c04b0edd`). Only the model
files are read, so there is no need to install it:

```sh
mkdir models && curl -s https://registry.npmjs.org/floor-plan-editor/-/floor-plan-editor-1.0.0.tgz |
  tar -xz -C models --strip-components=4 --wildcards 'package/dist/assets/models/*.glb'
```

That package is MIT licensed. The models appear to be Kenney's Furniture Kit (CC0,
https://kenney.nl/assets/furniture-kit) but the package doesn't credit it, so check against an
official download before shipping. A folder of the kit's GLB files works here as is.

| File | Purpose |
|---|---|
| `projection.py` | The grid: 28 x 26 half tiles at exactly 2:1 |
| `rooms.py` | Warps the original rooms onto that grid |
| `calibrate.py` | Checks models against the original sprites and measures their lighting |
| `render.py` | Four views per item (two for walls), footprints and depth slices |
| `bedtime.py` | Tucked-in pets on both beds (run by `render.py`; add new pets to its `PETS`) |
| `legacy-art.json` | Output of `calibrate.py` |
| `lighting.json` | The approved lighting. `calibrate.py --relight` re-measures it and recolours every sprite |

## Adding an item

1. Add it to `src/app/core/decor/decor.service.ts` with an
   `assets/decor/v2/<category>/<modelName>_SE.png` image path.
2. `calibrate.py` and `render.py` compare against original SE/SW sprites in
   `public/assets/decor/<category>/`, so put the kit's SE/SW renders there.
3. Run `render.py`.

Keep the original rooms and SE/SW sprites: they are inputs to the pipeline, and already
deployed clients still load them.
