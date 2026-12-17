# ASCII Art Screensaver guide

[Back to the overview](../README.md) · [Run locally](#install-and-run) · [Scene checks](#ascii-scene-quality)

The app uses Electron and TypeScript. It draws its built-in scenes on a grid of glowing characters.

## Gallery

| Collection | Scenes |
| --- | --- |
| Under the sea | Clownfish reef, violet anemones, four jellyfish compositions and microscopic plankton |
| Sky and night | Northern lights, twin-tailed comet, plasma globe and black hole |
| Gardens and seasons | Fireflies, dew on a spiderweb, cherry blossoms, butterflies, goldfish, clover, roses and snow |
| Fireworks | Rainbow fireworks over a lake and golden willow fireworks over a city |
| Places and weather | Seoul Tower, rain on glass and a volcanic eruption |
| Treasures and hearts | Diamond, money rain and heartbeat |
| Chinese zodiac | All twelve animals in five elements |
| Places of China | Fifty panoramas in seven groups |

## Places of China

Each place is a panorama the camera travels along on a closed loop (60 to 120 s), with a day and night cycle that favours golden hour, blue hour and night, and a lit silhouette in every frame. They share a kit (`src/scenes/places/kit/`: camera, terrain, water, mesh, architecture, flora, sky, time of day) and are registered from the folders in `src/scenes/places/` by `scripts/gen-places.mjs`. The scenes are written to avoid readable text, recognisable people and emblems (people are small unlit silhouettes; Tiananmen Square is architecture only). This was reviewed by eye on captures, not by an automated check. Private build with a few places: `node scripts/build.mjs --out=/tmp/x --places=china-li-river`.

## Import a file as ASCII

In **Settings → Scenes → Import as ASCII**, choose a local video or image, then select **Preview ASCII**
or **Use as screensaver**. The app fits the picture to the display, preserves colour, and loops it.
Turn on **Play sound** to hear the imported file's soundtrack in the preview and screensaver.
Use **Colors** to keep the source colors, map the glyphs to two custom colors, or animate the gradient.
**Animated gradient** also works on a still image, with the colors moving over fixed glyphs.
Supported formats include JPEG, PNG, WebP, AVIF and HEIC images, GIF, animated WebP, APNG, and
video containers such as MP4, MOV, WebM, MKV and AVI. Exact support depends on the installed decoder.
Screensaver looks at the file contents, so a different
filename extension can still work. Media import requires [FFmpeg](https://ffmpeg.org/download.html)
on the system PATH. Use a recent build with animated WebP decoding for that format.

The converted copy stays in Screensaver's local app data, with a 512 MiB storage limit. The app keeps
one import at a time. **Replace file** and **Remove** manage the converted copy. The source stays where
you chose it.

## Chinese zodiac

Open **Settings → Scenes** and choose **Show All (5)** beside an animal to compare its five elements.
Select **Only one scene**, then type a name such as **Tiger of Water** in the scene menu and press Enter.
Each of the 60 scenes has its own rotation switch.

The four flying dragons chase a pearl through clouds. **All four flying dragons in turn** cycles through
Wood, Fire, Water and Metal at the configured scene interval. The Dragon of Earth walks through rocky
mountains. Saved jade, crimson, azure and gold choices map to Wood, Fire, Water and Metal respectively.

The other eleven animals keep their original element and action. Their four new versions use the
same articulated animal with different pacing, lighting and surroundings. A landing, stamp or call
triggers a response such as a shower of leaves, embers or spray.

## ASCII scene quality

Every new or redesigned scene must meet the [repository quality standard](../AGENTS.md). Enroll the registered scene, its tagged subject and at least one plausible look-alike in `test/ascii-quality-scenes.ts`. After adding a place folder, regenerate its registry with `node scripts/gen-places.mjs`. Ordinary `npm test` checks new entries offline.

```sh
npm run ascii:quality -- capture scene-id /tmp/scene-audit
node tools/check_capture_frames.mjs /tmp/scene-audit/captures
npm run ascii:quality -- judge scene-id /tmp/scene-audit
npm run ascii:quality -- verify scene-id /tmp/scene-audit
```

Use comma-separated IDs to audit a batch of scenes. `capture` runs TypeScript and the test suites, then creates one frozen set of real-pipeline frames. Check that every capture contains visible pixels before judging. Inspect the portrait and ultrawide montages and the 320×180 comparisons. Record the actual review in `review.json` using `review.template.json`. Set `passed` to true for each scene only after checking the art restrictions, both alternate sizes and every declared look-alike, and record what you saw in `notes`.

`judge` uses the Claude CLI with pinned Opus 5.5 and the complete frozen picker list. Each scene needs **18/18 correct individual reads** across its six frames. `verify` checks the visual review record, named captures, anonymous PNGs and the score. Keep the evidence directory with the handoff. Use a fresh directory after an art or renderer change, and retain reports of failed rounds.

## Highlights

- **One picture across all displays.** The scene is simulated once for the union of every display
  and each window paints its own slice, so the picture flows across the gaps between monitors.
  Wide canvases are supported by every scene (the dragon sweeps across the whole width).
- **Parallel rendering.** The simulation prepares expensive scenes such as Goldfish and Money rain on worker threads. Lower the detail setting to reduce CPU use.
- **OLED friendly.** The background is pure black; nothing stays still (clouds, stars and the
  dragon move, the whole picture drifts a few pixels over minutes); brightness ceiling and frame
  rate are settings; the display can be turned off after a while.
- **Preview before you choose.** Settings → Scenes shows every scene as a live thumbnail in sections, a large preview on top, and a full-window viewer (arrow keys move between scenes), laid out like the system screen saver sheet.
- **Everything is a setting.** One typed table (`src/shared/settings.ts`) drives the defaults,
  validation, persistence and the generated Settings window, so no behaviour is decided in code.
- **Works with AI computer use.** See below.
- **Native look.** Menu bar / tray app, vibrancy on macOS, Mica on Windows, system fonts and colours,
  light and dark mode, Windows `.scr` arguments (`/s`, `/c`, `/p`).

## Install and run

Pick an [installer for your computer](../README.md#downloads). The built-in scenes run without Node.js, npm or FFmpeg. Only [importing your own media](#import-a-file-as-ascii) needs FFmpeg.

- **macOS** — Choose Apple silicon for a Mac with an M-series chip, or Intel for an Intel Mac. Open the DMG, drag **Screensaver** to **Applications**, eject the disk image and open the app. The app has an ad hoc signature and has not been notarized by Apple. macOS may block it on first launch. Read [Apple’s guidance for downloaded apps](https://support.apple.com/en-us/102445).
- **Windows** — On a 64-bit Intel or AMD PC, run the EXE installer. Open **Screensaver** from the Start menu. This installer has no publisher certificate. [Microsoft SmartScreen](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) may show an unrecognized app warning.
- **Linux** — Open the DEB or RPM in your system’s software installer. Choose x64 for Intel or AMD and ARM64 for 64-bit Arm. On an X11 desktop, launch **Screensaver** from the applications menu or run `ascii-art-screensaver`. A tray extension may be needed on GNOME.

Use the [checksums](https://github.com/oushima/ascii-art-screensaver/releases/latest/download/SHA256SUMS.txt) from the same release as your download. Stop if the hash differs. Keep system security protections enabled.

### Build from source

Use Node.js 24 and npm. The [credit guide](attribution.md) explains how to share recordings and adaptations.

```sh
npm ci
npm run start          # build and run (opens Settings; the saver starts after the idle time)
npm run make           # installers for the current platform (Forge)
npm run check:credit   # verify the required notices in the project
node --test tools/publication.test.mjs  # check ignore rules and source links in a Git checkout
node --test tools/release.test.mjs       # check installer names and release configuration
npm test               # unit tests
```

Development helpers (small self-closing windows, never a full-screen cover):

```sh
npx electron . --dev-window=960x540 --exit-after=20            # one scene window
npx electron . --dev-window=640x720x2 --shots=/tmp/shots@6,11  # two windows faking two displays, with captures
node --import tsx tools/still.mts dragon 24 190 106 out.png    # one frame of a scene as a PNG
```

### Per platform

- **macOS** – menu bar app (no Dock icon). Set the system screen saver to a longer time than
  "Start after" here, or to "Never". "Require my password" uses the display sleep + the system
  password setting.
- **Windows** – The tray app runs its own idle timer. Keep the executable with its installed resources.
- **Linux** – tray app with an XDG autostart entry (enable "Start when I sign in"). Linux has no
  universal screensaver API, so the app runs its own idle timer.

### Publish a release

Run **Build installers** from the Actions tab to test a branch without publishing. To distribute a new version, publish a GitHub release from a numeric tag such as `v1.0.1`. The workflow uses the tag for the packaged app version, builds five platform and architecture combinations, and attaches seven installers and `SHA256SUMS.txt` after the checks pass. The README follows the latest stable release.

For a local release build, use `npm run make` on macOS and Linux. The Linux builders need `rpm`, `fakeroot` and `zip`. On Windows x64, install NSIS 3, run `npm run package`, then run `node scripts/windows-installer.mjs`. On each platform, `node scripts/release.mjs collect` verifies the packaged notices and puts the installers in `out/release` with the names used in the README.

For a release prepared offline, attach the full set and its checksum file to the draft before publishing. The workflow skips builds when the checksum file is already present. Keep the separate `license-v1.0` tag pointing at the original terms.

## Computer use (Claude and Codex)

Claude's and Codex's computer use drives the real screen: screenshots, mouse and keyboard. A
screensaver in the way would blind or interrupt them, so by default:

1. **The saver windows are click-through, never focusable and shown without activation.** The app
   that was in front stays in front and input reaches the real apps.
2. **No native fullscreen / kiosk.** On macOS that opens a new Space and would pull the target app
   away; the windows are borderless, sized to the display, at the screen-saver window level.
3. **Excluded from screen capture** where Electron/the OS supports it (`setContentProtection`:
   macOS and Windows), so screenshots show the real desktop underneath. Linux has no switch.
4. **The idle timer cannot tell an agent from you.** Measured on macOS: a synthetic mouse event
   resets `HIDIdleTime` to 0.04 s exactly like a real one. If an agent is detected (settings:
   process names and lock files) the saver can stay up until its wake shortcut is used; the default
   is to wake on input so you can never be locked out.

### Verified on macOS (23 November 2026)

Using a small test window with the production flags (`npm run` equivalent: `electron . --dev-window=700x420 --probe`) and Claude's own computer-use tools:

- Starting the saver **does not change the frontmost app** (checked with System Events before and after).
- **Full-screen capture:** with "Leave the saver out of screenshots" on (default) the saver window is absent from a full-screen screenshot and the apps underneath are visible; with it off, the same window is in the screenshot and covers them. So the exclusion works for that capture path.
- **Background (accessibility) typing** into TextEdit under the saver works and does not end the saver.
- **Real mouse and keyboard events** (full-screen control) reach the app underneath the click-through window; they end the saver, because to the system they are indistinguishable from you (the default wake is any input).

### Not verified

Codex's own capture path (its helper uses ScreenCaptureKit; whether it honours the exclusion was not tested), Windows and Linux (not run at all), and agent detection: the only candidate helper found, Codex's `SkyComputerUseService`, runs all the time, so it is not used and detection is off until you add process names or lock files in Settings. Two-minute check on another machine: start the saver (tray, "Start screensaver now"), ask Claude or Codex for a screenshot and a click on a visible control; if the screenshot is black or shows the saver, report the platform and OS version.

## Layout

```
src/shared/      settings table (single source of truth), preload API types
src/main/        Electron main: tray, idle timer, saver windows, layout of displays, system helpers
src/sim/         simulation process: scene director (rotation, fades) and the per-window slicer
src/scenes/      scene contract, kit, and the scenes (clownfish, jellyfish, dragon)
src/renderer/    saver (WebGL2 glyph painter with bloom) and settings window
test/            scene quality, timing, layout and integration tests
tools/           render benchmarks, stills and the blind review workflow
```
