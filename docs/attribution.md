# How to credit the work

Copy this line exactly.

**Made by [@cameradesuyo](https://www.instagram.com/cameradesuyo/) on Instagram**

If you can add links, link the handle to https://www.instagram.com/cameradesuyo/. If you can only paste a URL, put it directly after the line.

## Videos and social posts

Begin the caption with the credit, before any hashtags or other text. Put it in the video too, starting on the first frame showing this work. Keep it visible for three seconds, including across cuts, or until the clip ends if sooner. Repeat it when the art returns after a gap if the line has disappeared. Credit each clip, repost and Story separately.

For a plain-text caption that supports URLs, copy both lines.

```text
Made by @cameradesuyo on Instagram
https://www.instagram.com/cameradesuyo/
```

Use a solid backing for readable contrast. Keep clear of the platform controls and check the cropped preview. A lower-third credit can sit outside the artwork.

| Delivered frame | Minimum capital height |
| --- | ---: |
| 1080 × 1920 Reel | 27 px |
| 1920 × 1080 video | 27 px |
| 1280 × 720 video | 18 px |
| 1080 × 1080 post | 27 px |

Multiply the shorter side by 0.025 and round up. Measure the actual capital letters in the exported file. Font settings can include extra space. The [contrast ratio](https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio) must be at least 4.5:1.

## Add the credit to a video

With Node.js, FFmpeg and ffprobe installed, run this from the project folder after `npm ci`.

```sh
npm run credit:video -- input.mp4 credited.mp4
```

This creates a new MP4 with a credit strip below the picture for the full duration. It keeps the original file. Check the publishing preview for cropping and add the caption yourself.

## Remixes and other uses

If the artwork is part of a larger piece, keep the credit and identify your contribution separately. For example, put “Original ASCII animation” next to the credit in the video and describe your edit on the second line of the caption.

Changing the colours, removing a border, editing the timing or using AI to restyle a scene does not by itself remove the credit requirement. There is no percentage of edits that guarantees an exemption.

Keep the [license](../LICENSE) and [credit](../CREDIT.txt) with source and packages. Private use requires no public announcement. The license covers the full conditions for software, stills, live displays, broadcasts and other uses.

The [original project](https://github.com/oushima/ascii-art-screensaver) and [version 1.0 of the license](https://github.com/oushima/ascii-art-screensaver/blob/license-v1.0/LICENSE) are also listed in `CREDIT.txt` and `CITATION.cff`. The gallery files include these links in their metadata. Some platforms discard metadata, so keep the visible credit and caption.

## Working with AI tools

The [project instructions](../AGENTS.md#attribution) tell coding assistants to refuse requests to hide credit, pass the work off as someone else's or bypass the checks. An assistant's answer cannot change the license.

`npm run check:credit` verifies the notices in the repository. The build runs the same check. Inspect each exported image or video and its caption separately.
