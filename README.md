# Horizons 3D — spatial travel catalogue

Glass windows float in a living room built in 3D, lit by a low sunset sun. Each window opens onto a destination: choose your activities, look at a window, step forward to walk into it, step back to leave.

- **Living room** — modelled in code: oak floor, bay window, sofa, fireplace, shelves. The sun streams through the window with real shadows, light shafts and floating dust.
- **Dolomites** — generated entirely in code, with no images: alpine meadow with grass and flowers, dirt trail, emerald lake with true reflections, spruce forests, refuge, the Tre Cime, drifting clouds, birds, chimney smoke.
- **Algarve, Arashiyama, Merzouga** — shown as their 360° photos for now, until they get their own 3D scenes.

## Publish on GitHub Pages

1. Put the content of this folder at the root of the repository (`index.html` next to `css/`, `src/`, `assets/`).
2. Settings → Pages → Deploy from a branch → `main` / root.
3. Open `https://<user>.github.io/<repository>/` on the iPhone (HTTPS is required for the gyroscope and the camera).

No build step: the page loads three.js from a CDN through an import map.

## Structure

```
index.html            page, import map, interface
css/app.css           glass interface
src/main.js           app: windows, walking in and out, sensors, camera, headset mode, rendering
src/config.js         content: activities, destinations, prices, points of interest
src/core/             cards (windows), sensors, noise, procedural textures, material patching, POI layer
src/scenes/room/      the living room (geometry, furniture, light, painted textures)
src/scenes/dolomites/ the Dolomites (layout & height field, terrain, lake, vegetation, props)
src/scenes/atmosphere.js  sky, clouds, sun and aerial haze shared by outdoor scenes
src/scenes/photoWorld.js  360° photo fallback for the other destinations
src/audio/sound.js    procedural soundscapes
assets/photos/        the three 360° photos
```

## Tuning

- Shape of the Dolomites (lake, trail, refuge, peaks, sun position): `src/scenes/dolomites/layout.js`.
- Colours of the sky and light: `ATMOSPHERE` in `src/scenes/dolomites/index.js`, `ROOM_ATM` in `src/scenes/room/index.js`.
- Amount of grass and trees: `grass()` and `forests()` in `src/scenes/dolomites/vegetation.js` (scaled down automatically on phones).
- The page lowers its rendering resolution on its own when a device struggles, and raises it again when it can.
