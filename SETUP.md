# Animation toolchain setup

The cloud container resets, so reinstall with these steps (about a minute).

## What works here
- Headless Chromium can't be installed in this environment (Playwright's browser download is switched off), so
  animations are **not** recorded from a browser.
- Instead each animation is one `scene.js` file that paints a frame for any time `t` onto a 2D canvas.
  The same file runs in Node (for video export) and in a web page (for an interactive, scrubbable version).
- Frames are drawn with `@napi-rs/canvas` (Skia, prebuilt binary from npm) and piped straight into `ffmpeg`.
- Fonts: Inter is installed system-wide in the container; DejaVu Sans Mono is used for code-style text.

## Install
```bash
mkdir -p ~/anim && cd ~/anim
npm init -y
npm i @napi-rs/canvas
# already present in the image: node 22, ffmpeg (libx264), ImageMagick (montage), python3
```

## Render
```bash
cd ~/anim
cp /mnt/project-files/animations/first-sample/{scene.js,render.js,stills.js} .
node stills.js ./scene.js stills 2 6 10 14     # PNG stills at chosen times, for a quick look
node render.js scene.js out.mp4 60             # 1920x1080, 60 fps, H.264 (CRF 17)
# GIF (~5-6 MB for 20 s at 800 px wide, 15 fps)
ffmpeg -i out.mp4 -vf "fps=15,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" out.gif
```

## Scene file contract
`scene.js` exports `{ W, H, DURATION, draw(ctx, t) }` (CommonJS in Node, `window.EvalScene` in a browser).
`draw` must be a pure function of `t`, so every frame is reproducible and the web version can scrub.
The web page (`index.html`) inlines `scene.js` and adds Play/Pause/Restart and a scrubber.

## Optional extras (not needed for the current style)
- Manim (`pip install manim`) for maths-style explainers; needs no browser.
- Lottie export would need a browser or After Effects, so it's not available here.
