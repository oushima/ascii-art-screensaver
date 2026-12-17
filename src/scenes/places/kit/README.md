# Places kit

Shared building blocks for the place scenes in `src/scenes/places/<id>/`: a letter canvas with depth, a camera
with a built-in wide and portrait policy, a time-of-day cycle, sky, atmosphere, terrain, water, Chinese
architecture, generic solids for modern towers, plants and a moving cast. It is pure TypeScript, with no DOM
and no Node built-ins, so scenes also run in the browser preview worker. Every function is a pure function of
loop time.

Three pilots use all of it and are the worked examples:
- `china-li-river`: terrain, water, mist, flora and boats.
- `china-forbidden-city`: architecture, lanterns and snow.
- `china-lujiazui`: towers, LED shows, beacons and river traffic.

Read one of them next to this file.

## Build a place in 10 steps

1. **Research first.** Write the facts you encode (sizes in metres, counts, colours) as the comment at the top
   of `index.ts`. Work in real metres: x is east, y is up, z is north, or whatever axis your view needs.
2. **Choose the loop and the moods.** Use 60-120 s and a `Timeline` of `MOODS`, biased to dusk and night.
   ```ts
   const tod = new Timeline([{ at: 0, mood: MOODS.golden }, { at: 0.3, mood: MOODS.dusk }, { at: 0.55, mood: MOODS.night }], L, sunAz, moonAz);
   ```
3. **Set up the camera and its framing.**
   ```ts
   new Camera(cols, rows, { vfov: 36, minHFov: 46 })
   ```
   `vfov` is for 16:9. `minHFov` keeps your subject whole on portrait screens (540x960 is about 81x96 cells).
   Wider than 2.2:1 switches to a cylindrical panorama, capped at `maxHFov` (default 150 degrees; 2880x540 is
   about 768x96 cells). `minVFov` keeps tall subjects whole there (the horizontal view may then grow to 175).
   Do not branch on the grid shape for projection. For composition, use `byAspect(cam.aspect, portrait,
   landscape)` to blend the aim, the sway width or a step back (Lujiazui steps back onto the Bund in
   portrait).
4. **Move the camera on a closed track.** Use `LoopPath` (a closed spline walked at constant speed) or
   `orbit`, aim it with `cam.lookAt(...)`, and add `sway(tt, L, k1, k2)` to the target. Never use an
   out-and-back move: it rests at the turn. The target must wander on screen. A look-at point fixed at screen
   centre leaves the centre cells static.
5. **Build static geometry in `create()`.** That means a `Heightfield` (generators, then `paint`), a `Mesh`
   (with `hall`, `terrace`, `hipRoof`, `extrude`, `sphere` and so on), and a `Flora`. Bake everything there,
   never at module top level: 50 scenes share one bundle.
6. **Draw in this order in `render(t)`.**
   ```ts
   const tt = loopTime(t, L);                    // use tt everywhere, never t
   cv.begin(g); const s = tod.at(tt); camera pose
   lights.clear(); lanterns / floodlights (add lights before meshes so they light them)
   boats, figures, meshes, flora, drawTerrain    // the z-buffer makes their order free
   atmosphere(cv, cam, s, tt, L, fog, false)     // fog solid things first, so reflections mirror the fogged scene
   water.draw(cv, cam, s, tt, L, rings)          // reflects whatever is above each shore line
   sky.draw(cv, cam, s, tt)                      // fills only the cells still empty
   birds, beacons, fireworks (things in the sky)
   atmosphere(cv, cam, s, tt, L, fog)            // fogs the water and the sky mist (each cell once)
   cv.outline(rim, 1, ratio, minTag, [skipTags]) // crisp silhouettes; skip flora and water tags
   precip(...)                                   // rain or snow on top
   ```
7. **Give the place life.** Every loop needs something happening at every moment: a cast that moves
   (`flock`, boats with `wake` rings, `lantern` sway, `lightTrail`, `fireworks`, `drones`, `smoke`,
   `precip`), lights that change (`ledShow`, `windowGrid`, `beacon`), mist that drifts, and one memorable
   moment per loop.
8. **Write the test.** `test/places-<id>.test.ts` is three lines:
   ```ts
   import test from 'node:test'; import assert from 'node:assert/strict';
   import { placeChecks } from '../src/scenes/places/kit/checks.js';
   import { scene } from '../src/scenes/places/<id>/index.js';
   placeChecks(scene, '<id>', '<Name>', test, assert);
   ```
   It covers valid output at four sizes, the 8-90% lit share, purity, loop closure, the seam, frame time and
   burn-in.
9. **Iterate fast with stills.** `node --import tsx tools/places_still.mts <id> 5,40,70 190 106 /tmp/x.png 6`
   renders an exact time with the wash and an approximate bloom. `node --import tsx tools/places_check.mts
   <id> [--static]` reports the lit share per size, ms at 190, 480 and 768 columns, and the worst static
   cell with its position.
10. **Pass the scene quality gate.** Enroll the scene and its tagged subject in `test/ascii-quality-scenes.ts`,
    then follow the [ASCII scene quality workflow](../../../../docs/guide.md#ascii-scene-quality). The real pipeline
    captures the six standard moments after WebGL paint acknowledgement. Acceptance requires 18 correct blind
    reads per scene and a recorded portrait, ultrawide and look-alike review.

## Files and API

**`core.ts`**
- `PALETTES` holds restrained 4-hue sets (imperial, ink, jade, neon, desert, snow). `mixRgb(a, b, t, out)`.
- `loopTime(t, L)`: snapped loop time. Use it everywhere.
- `cyc(hz, L)`: an angular speed that closes the loop. `phase(tt, L, k)`.
- `ihash(a, b, c)`: an integer hash. `rng(seed)`: mulberry32.
- `noise` and `fbm`: value noise. `noiseP` and `fbmP`: noise periodic in x, so a drift closes the loop.
- `smooth`, `clamp`, `lerp`, `hex`, `glyphOf`, `luma`.

**`canvas.ts`, `Canvas(paint)`**
- `begin(g)`: allocates and clears glyph, ink, wash, depth `z`, `tag` and `fogged`.
- `put(c, r, depth, glyph, R, G, B)` and `putF(sx, sy, ...)`: depth-tested writes. `fillRect` and `hatch`
  are screen-space panels and hatching. Phase-shift `hatch` by an object-anchored value.
- `set(i, ...)`: an unconditional write.
- Wash writers: `washSet`, `washAdd`, `washMix` and `washGlow(cx, cy, radius, rgb)`. Each applies washScale
  once, so you write display values.
- `tone(R, G, B, exposure)` sets `tr tg tb tl`. Highlights roll off and bleed to white; they do not all
  become `$`.
- `shadePut(...)`: tone plus a ramp glyph with dither keyed to object coordinates.
- `outline(rim, k, ratio, minTag, skipTags)`: the silhouette pass. Top edges keep their material glyph.
- `RAMP.*`: glyph families from light to heavy. They are generic, stone, marble, plaster, brick, tile, timber,
  water, foliage, grass, metal, glass, mist, cloud and rock.
- `rampGlyph(ramp, l, dither)`, `lineGlyph(dx, dy)` (gives `| - / \` by screen direction),
  `thinGlyph(g, a)` (lighter, symbols only), and `GL.*` named glyphs.

**`camera.ts`**
- `Camera(cols, rows, framing)`.
  - `set(ex, ey, ez, yaw, pitch, roll)` and `lookAt(eye, target)`.
  - `project(x, y, z)` sets `sx sy` (fractional cells), `sd` (depth) and `ppm` (rows per metre).
  - `ray(c, r)` sets `dx dy dz`, scaled so that depth equals the parameter. It agrees with `project`, and
    that agreement is tested.
  - `colA`, `colB` and `rowY` are ray tables you can inline in hot loops.
  - Also `columnDir(c)`, `horizonRow()` and `scaleAt(d)`.
- `LoopPath(points)` with `.at(phase, out)` (position and unit tangent).
- `orbit(phase, cx, cz, r, out)`, `travel(tt, L, distance)`, `sway(tt, L, k1, k2, ph)` and
  `byAspect(aspect, portrait, landscape)`.

**`tod.ts`**
- `MOODS`: dawn, mist, morning, day, golden, sunset, dusk, blue and night. Each is a plain object, so you can
  spread and override it.
- `Timeline(keys, L, sunAz, moonAz, moonElev, blend)`.
  - `.at(tt)` returns a reused `Tod`. It holds the sky zenith, horizon and glow colours, key / ambient / rim
    light, fog colour and density, the clouds, and `stars`, `moon`, `lights` (0..1, for windows and
    lanterns), `night` and `exposure`.
  - It also holds the unit vectors `sun`, `moonDir` and `keyDir`.
- `skyColor(tod, dir, out)`.

**`sky.ts`**
- `Sky(L, { clouds: [{ alt, scale, cover, drift, glyphs, gain }], starDensity, moonSize, sun })`.
  - `.draw(cv, cam, tod, tt)` paints the gradient and clouds into the wash, with sparse cloud letters.
  - It also draws stars that live and fade on a clock, and the moon and sun discs with halos.
  - `lightX` and `lightY` give the light's screen position.
- `atmosphere(cv, cam, tod, tt, L, { density, height, base, mist, mistLo, mistHi, mistScale, mistDrift, thin,
  drop }, doSky)`.
  - It applies aerial perspective (dimmer, towards the fog colour, lighter glyphs, glyphs dropped past
    `drop`) and a drifting mist band.
  - Each cell is fogged once per frame, so call it before the water and again after the sky.
- `rays(cv, sx, sy, tt, L, strength, rgb, reach)`: light shafts in the wash.

**`terrain.ts`**
- `Heightfield(N, cell, x0, z0)` is toroidal: it repeats every `N * cell` metres.
  - Generators: `karst` (conical towers), `pillar` (Zhangjiajie), `ridges`, `hills`, `dunes`, `terraces`,
    `flatten`, `stamp` (any radial shape) and `each` (any function).
  - `paint(mats, fn)` assigns materials per texel and bakes the normals.
- `drawTerrain(cv, cam, hf, tod, { near, far, grow, waterLevel, tag, gain, wave, tt })` is a column marcher.
  Its cost is columns × steps, and it stops early once the highest point can no longer show. `wave` (cloud
  shadows) needs `tt`. `shimmer` (with `tt` and `L`) re-picks the grain letters against burn-in.
- `TerrainMat.streak` (0..1) adds vertical weathering streaks on steep faces, for karst and limestone cliffs.
- The field wraps. Place its origin (x0, z0) so the camera's area lies inside one period: a camera outside
  `[z0, z0 + N * cell)` samples the far side of the field and can end up inside a hill.
- `TERRAIN_MATS`: rock, limestone, forest, grass, sand, redstone, snow and earth.
- `scatter(...)`.

**`water.ts`**
- `Water({ level, body, reflect, reflectDown, ripple, scale, speed, streak, glitter, mask })` with
  `.draw(cv, cam, tod, tt, L, rings)`.
  - `glitterPath: true` draws the sun or moon path as a narrow band of broken crest streaks; the default is a
    round patch.
  - The reflection mirrors each column about its shore row, with flipped glyphs, ripple breaks and vertical
    streaks for lights. Each new stretch of water below a boat or pier mirrors about that object.
  - Empty reflections take the sky colour. The sun or moon makes a glitter path, and crests catch the light.
- `makeRings(n)`, `addRing(rings, x, z, age, amp)`, and `wake(...)` in `cast.ts`.

**`mesh.ts`**
- `Mesh` holds flat faces: `quad(p0, p1, p2, p3|null, material, tag, uv?)` (corners counter-clockwise seen
  from outside: bottom-left, bottom-right, top-right, top-left) and `box(...)`.
  - `.draw(cv, cam, tod, tt, lights, ox, oy, oz, yaw, seed, gain)` draws a moved copy. Faces are cast exactly
    per cell, in both projections.
  - `mesh.wave = [amp, cycles, wavelength, L]` sets a slow light wave (cloud shadows, lamplight breathing).
  - `mesh.loop = L` is required for animated materials (the lattice glow) to close the loop.
  - `mesh.shimmer = k` makes each texel re-pick its dithered letter k times per loop, staggered. It is
    invisible as motion but breaks long static runs on big plain faces; the Forbidden City uses 20 per 100 s.
- `Material { albedo, ramp, gloss, wash, emit, shade(f, cv), twoSided, dither }`. `shade` receives a `Frag`:
  - Inputs: `u v` (metres on the face), `x y z`, `cpm` (columns per metre there), `uGlyph` and `vGlyph`
    (line glyphs that follow the face's axes on screen), `lum`, `tt`, `lights`, `night`, `face` and `seed`.
  - Outputs: `glyph`, `oR oG oB`, `wash` and `discard`.
- `Lights` is a list of point lights: `add(x, y, z, r, g, b, range)`.
- Solids: `extrude` (a plan with scale and twist per height, for twisted or tapering towers), `sphere`,
  `cylinder` and `tube`.
- `mat(albedo, ramp, opts)`, `windowGrid(f, w, h, on, col)` (lit windows; at a distance, lit floors),
  `ledShow(base, colours, height, bands, speed, L, k)` (colour waves running up a facade). `speed` is whole
  passes per loop; the colour index shifts by `colours.length * speed`, so it closes for any colour count.

**`arch.ts`**
- Materials: `glazedTile(TILE_COLORS.yellow | green | blue | grey | black)`, `ridgeTile`, `vermilion`,
  `columnRed`, `lattice` (glows at night), `marble`, `balustrade`, `paving`, `greyBrick`, `brackets`
  (dougong), `timber`, `whitewash`, `concrete`, `metal`, `curtainWall` and `moonGateWall` (a cut-out
  circle).
- Builders:
  - `hall({ bays, bayW, depth, colH, roof: 'hip' | 'hipGable' | 'pyramid', eaves: 1 | 2, roofH, overhang,
    chiwen, beasts, ... })` returns the ridge height.
  - `hipRoof(spec, gable)` (concave slopes, upturned corners, ridge, chiwen, hip beasts), `skirt` (lower
    eaves, pagoda tiers), `roundRoof` (Temple of Heaven) and `bracketBand`.
  - `gableRoof(..., upturn, horseHead)` (houses; upturned ridge ends; stepped Huizhou fire walls),
    `house(mesh, x, z, y0, w, d, h, yaw, 'south' | 'north' | 'timber')` (walls, roof, lit windows) and
    `polyRoofRing`.
  - `pagodaN` (an octagonal or any n-sided pagoda), next to the square `pagoda`.
  - `terrace({ tiers, stairW, rampW, railH })` (Xumizuo with balustrades and a carved ramp), `wall(...,
    coping, merlons)`, `gateBase` (arched passages), `pagoda`, `archBridge`, `pavilion`.

**`flora.ts`**
- `Flora` with `.add(kind, x, y, z, height, lean, seed)`.
  - Kinds: pine, broadleaf, willow, bamboo, cypress, palm, reed, grass and lotus.
  - `.draw(cv, cam, tod, tt, L, far, light, wrapX, wrapZ)` sways everything with the shared `wind(x, z, tt,
    L)`. The level of detail follows screen size.

**`cast.ts`**
- Boat meshes: `raftMesh`, `cruiseMesh`, `bargeMesh`, `junkMesh`, `canopyBoatMesh` and `ferryMesh` (bow at +z,
  waterline at y = 0). `wake(rings, posAt, tt)`.
- Figures: `figure` (a faceless silhouette with hat and pole) and `cormorant`.
- `flock` (birds), `lantern` (glows and adds a point light), `lightTrail` (cars), `beacon` (aircraft
  warning lights).
- `fireworks`, `drones` (formations), `kite`, `smoke`, `trafficLight`, and `precip` ('rain' | 'snow' |
  'petals' | 'leaves', world-anchored).
- `wake(rings, posAt, tt, n, every)` drops a ring every `every` seconds. `L / every` must be a whole number.
  The rings age forwards and fade before they are retired.

**`draw.ts`**
- `line`, `stroke` (a world-space stroke with the slash that follows it), `glowPoint`, `blob` (a lit sphere
  impostor) and `sprite`.

**`checks.ts`**
- `placeChecks(scene, id, name, test, assert, opts)`, `staticRun(scene, cols, rows)`, and
  `heroHeightCheck` for landmarks with a dedicated canvas tag.

## Rules learned building the pilots

**Purity and the seam**
- Call `loopTime(t, L)` once and pass `tt` everywhere. Everything periodic needs integer cycles per loop.
- Any `Math.floor(time * k)` counter must be taken modulo its period (`% k`), or it jumps at the seam. Stagger
  it per cell (`+ ihash(c, r)`) so the whole screen does not flip at once.
- Event ages must grow with time and fade before they are retired (see `wake`).
- Noise drifts only along its periodic x axis (`noiseP` / `fbmP`), never along y.
- `placeChecks` compares 1e-4 s on either side of the seam with mid-loop moments. It caught a backwards wake,
  an unwrapped flicker counter and a flock that teleported back to its start.
- Noise that drifts must be `noiseP` / `fbmP` with a whole number of periods per loop.
- Caches are allowed only if built in `create()`. Nothing may carry over between frames: heavy scenes render
  out of order on workers.

**Burn-in, the hardest rule**
- Key every texture, dither and far-distance pattern to object coordinates: the face's `u, v`, or
  `Math.floor(u * f.cpm)` at the cell scale. Never key them to the screen cell (`f.c`, `f.r`). A
  screen-keyed pattern stays put while the scene moves; the pilots' worst static cell (78 s) was exactly
  that.
- Large uniform surfaces need a rhythm along their length: ridge tiles, wall panels, rails. As the camera
  moves, a different letter then passes through each cell.
- A look-at point fixed at screen centre freezes the centre. Sway the target by tens of metres, and add a
  crane (height) move so long horizontal edges change rows.
- Use `mesh.wave` or the terrain `wave` (a slow travelling light) where large bright areas still hold.
- Check with `tools/places_check.mts <id> --static`. The place tests require a run shorter than 15 s at 190x106.
- For fixed bright strokes that survive the light wave, use `Canvas.shiftGrain` on the affected material tags
  after outlines and stippling.

**No readable text**
- Avoid letters that can spell. `thinGlyph` maps only to symbols.
- Windows use `#`, `=` and `-`.
- Lattice and window patterns smaller than a cell alias into letter-like blotches. Every pattern checks
  `p * f.cpm >= ~2` and falls back to a plain or linear texture (see `res()` in `arch.ts`).

**Every moment must read**
- Judge the darkest and the brightest capture of your loop. A dim sky is required; a black scene is a failure.
- The Li River rework uses scene-local moods: a pale ink-wash morning, golden back light, and a luminous
  moonlit blue night with the moon ahead and its path on the water.

**OLED and the lit share**
- Keep skies in the wash with sparse letters; clouds only letter their dense parts. Day moods are dim on
  purpose.
- Fog drops glyphs past `drop`, so far layers become wash only. This also keeps the lit share under 90% on
  wide grids.
- The test needs 8-90% lit at 60x40 through 480x106.

**Readability**
- Recognition comes from silhouette and proportion.
  - Put the subject at 35-60% of the screen height.
  - Keep generic filler (city blocks, extra peaks) darker, lower and sparser than the heroes; real filler
    towers are much lower than supertalls.
  - Push peaks back until there is sky between them.
- `outline` gives crisp edges. Skip it for flora and water (`skipTags`), or bamboo turns into roofs.
- The camera must look slightly down on roofs to show them. From ground level, Chinese roofs foreshorten
  into thin bands. The pilots use a 10-14 m eye height and steep roofs (`roofH` about the column height).

**Water**
- Run `atmosphere(..., false)` before `water.draw`, or reflections of far hills stay sharp and bright while
  the hills are fogged.

**Performance** (warm medians on this machine with a quiet load; under heavy load from other builds they
doubled)
- At 190x106: Li River about 8-12 ms, Forbidden City 8-10 ms, Lujiazui 7.5-8 ms, and the kit test's typical
  scene 6.6 ms.
- At 480x106 the pilots take 24-38 ms; at 768x96, 36-57 ms.
- Terrain cost scales with columns.
- Mesh cost is the sum of the screen bounds of its faces. Faces partly behind the eye are bounded by
  sampling their edges; a full-screen fallback cost 90 ms. Keep big ground quads few.
- Under `tsx`, imported constants are getters, so copy hot imports into locals.
- Measure warm with `places_check`. The still tool reports cold first frames, which are 3-5 times slower.

## Not validated in the real pipeline

These were rendered once in a gallery through `tools/places_still.mts`, which takes a module path as well as an
id. Geometry and winding are correct, but they were not tuned as a pilot's subject:
- `pagoda`, `pagodaN`, `archBridge`, `moonGateWall`, `pavilion`, `roundRoof`, `gateBase`, `gableRoof` and
  `house`.
- `junkMesh`, `ferryMesh` and `canopyBoatMesh`.
- `fireworks`, `drones`, `kite`, `smoke`, `trafficLight` and `rays`; `precip` rain, petals and leaves.
- Terrain generators `pillar`, `dunes`, `ridges` and `terraces`.
- The flora kinds willow, pine, palm and lotus.

Missing from the kit: a corner-tower roof (crossed hip-and-gable), carved figures (Buddhas, warriors: build
them with `blob` and `stroke`, as the dragon scenes do), animals other than birds and cormorants, and a road
network beyond `lightTrail`.

Expect to tune proportions and colours when you use them. If you fix a kit function in a general way, add a new
file named after your scene rather than editing kit files, and report it.
