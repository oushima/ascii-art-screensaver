<h1 align="center">ASCII Art Screensaver</h1>

<p align="center">
  <strong>137 animated scenes</strong> &nbsp;·&nbsp; macOS &nbsp;·&nbsp; Windows &nbsp;·&nbsp; Linux
</p>

<p align="center">One continuous scene across your displays, drawn in glowing ASCII characters.</p>

<p align="center">Made by <a href="https://www.instagram.com/cameradesuyo/">@cameradesuyo</a> on Instagram</p>

<p align="center">
  <a href="#downloads"><strong>Downloads</strong></a> &nbsp;·&nbsp;
  <a href="#the-four-flying-dragons">Flying dragons</a> &nbsp;·&nbsp;
  <a href="#ocean-and-sky">Ocean and sky</a> &nbsp;·&nbsp;
  <a href="docs/guide.md">User guide</a> &nbsp;·&nbsp;
  <a href="#using-the-art">Using the art</a>
</p>

## Downloads

Choose your computer below to download the latest installer. No build tools are needed.

| Platform | Download |
| :--- | :--- |
| **macOS** | [Apple silicon](https://github.com/oushima/ascii-art-screensaver/releases/latest/download/ascii-art-screensaver-macos-arm64.dmg) · [Intel](https://github.com/oushima/ascii-art-screensaver/releases/latest/download/ascii-art-screensaver-macos-x64.dmg) |
| **Windows** | [64-bit installer](https://github.com/oushima/ascii-art-screensaver/releases/latest/download/ascii-art-screensaver-windows-x64.exe) |
| **Ubuntu, Debian, Mint** | [DEB · x64](https://github.com/oushima/ascii-art-screensaver/releases/latest/download/ascii-art-screensaver-linux-x64.deb) · [DEB · ARM64](https://github.com/oushima/ascii-art-screensaver/releases/latest/download/ascii-art-screensaver-linux-arm64.deb) |
| **Fedora and RPM-based Linux** | [RPM · x64](https://github.com/oushima/ascii-art-screensaver/releases/latest/download/ascii-art-screensaver-linux-x64.rpm) · [RPM · ARM64](https://github.com/oushima/ascii-art-screensaver/releases/latest/download/ascii-art-screensaver-linux-arm64.rpm) |

Open **Screensaver** after installing. Choose a scene and click **Preview**. The app lives in the menu bar or system tray.

macOS and Windows may show an unverified publisher warning. See the [installation guide](docs/guide.md#install-and-run) for details.

[Release notes](https://github.com/oushima/ascii-art-screensaver/releases/latest) &nbsp;·&nbsp; [SHA-256 checksums](https://github.com/oushima/ascii-art-screensaver/releases/latest/download/SHA256SUMS.txt) &nbsp;·&nbsp; [Build from source](#run-locally)

<p align="center">
  <a href="docs/zodiac.mp4?raw=true">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/stills/zodiac.webp">
      <img src="docs/zodiac.webp" width="100%" alt="The twelve Chinese zodiac animals animated in Wood, Fire, Earth, Metal and Water">
    </picture>
  </a>
</p>

<p align="center">
  <a href="docs/zodiac.mp4?raw=true"><strong>▶ Watch the Chinese zodiac</strong></a> &nbsp;·&nbsp; 40 seconds
</p>

Each zodiac animal has five scenes, one for each element. The ox stamps its hoof, the monkey swings from a chain and the rabbit knocks blossoms from a branch. Choose an animal in <strong>Settings → Scenes</strong> to compare all five.

## The four flying dragons

A pearl leads each dragon through the clouds. The head turns first, a bend travels down the spine, and the whiskers and tail follow.

<p align="center">
  <a href="docs/four-dragons.mp4?raw=true">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/stills/four-dragons.webp">
      <img src="docs/four-dragons.webp" width="100%" alt="Wood and Fire dragons above Water and Metal dragons, each chasing a pearl">
    </picture>
  </a>
</p>

<p align="center">
  <a href="docs/four-dragons.mp4?raw=true"><strong>▶ Watch all four flights</strong></a> &nbsp;·&nbsp; 12 seconds
</p>

Wood and Fire fly across the top row, Water and Metal across the bottom. The fifth dragon, Earth, walks through a mountain valley.

### The Wood Dragon, before and after

<p align="center">
  <a href="docs/wood-dragon.mp4?raw=true">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/stills/wood-dragon.webp">
      <img src="docs/wood-dragon.webp" width="100%" alt="Earlier Wood Dragon on the left and redesigned Wood Dragon on the right, playing at the same speed">
    </picture>
  </a>
</p>

<p align="center">
  <a href="docs/wood-dragon.mp4?raw=true"><strong>▶ Compare the two versions</strong></a> &nbsp;·&nbsp; 12 seconds
</p>

The earlier flight is on the left. On the right, look for the branching antlers, the jaw opening as the pearl draws near and the claws curling through the turn.

## Ocean and sky

<p align="center">
  <a href="docs/ocean-and-sky.mp4?raw=true">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/stills/ocean-and-sky.webp">
      <img src="docs/ocean-and-sky.webp" width="100%" alt="Clownfish, jellyfish and anemones, followed by gardens, city lights, a comet and fireworks">
    </picture>
  </a>
</p>

<p align="center">
  <a href="docs/ocean-and-sky.mp4?raw=true"><strong>▶ Watch 18 nature scenes</strong></a> &nbsp;·&nbsp; 18 seconds
</p>

Follow a clownfish into a violet anemone garden, watch raindrops slide down a window or catch golden fireworks over the skyline. Each scene runs on a 90-second loop.

## Using the art

You can use, edit and sell this work with credit. Copy this line exactly.

> Made by [@cameradesuyo](https://www.instagram.com/cameradesuyo/) on Instagram

For a Reel or other social video, start the caption with that line **and** show it in the video from the first frame of the artwork for at least three seconds. If the clip ends sooner, keep it visible to the end. Use high contrast and keep the credit clear of platform controls.

The recordings above already carry the credit. For your own clips, [add a credit strip](docs/attribution.md#add-the-credit-to-a-video) with one command. Edits and remixes still need credit when they use protected material from the project. See the [license](LICENSE) for the full terms.

## Run locally

Install Node.js 24 and npm, then run these commands from the project folder.

```sh
npm ci
npm start
```

- **Scenes** lets you preview a scene, set a rotation or explore 50 views of China, from the Longji rice terraces to the Shanghai skyline.
- **Display** controls brightness, detail and how the scene spans multiple monitors.
- **Import as ASCII** turns a local photo, GIF or video into a screensaver using FFmpeg.

---

<p align="center">
  <a href="docs/guide.md">User guide</a> &nbsp;·&nbsp;
  <a href="docs/guide.md#ascii-scene-quality">Scene checks</a> &nbsp;·&nbsp;
  <a href="docs/guide.md#import-a-file-as-ascii">Import media</a>
</p>
