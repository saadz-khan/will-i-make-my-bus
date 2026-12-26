// Turns the recording into docs/demo.gif and a sharper demo.mp4.   usage: node docs/demo/make.mjs RECORDING_FOLDER      Needs ffmpeg.
import { chromium } from "playwright-core"; import { execFileSync } from "node:child_process"; import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
const dir = process.argv[2], root = new URL("../..", import.meta.url).pathname, FPS = 10, frames = dir + "/frames"; rmSync(frames, { recursive: true, force: true }); mkdirSync(frames);
const data = { steps: JSON.parse(readFileSync(dir + "/record.json", "utf8")).steps, ...JSON.parse(readFileSync(root + "load/results/r-demo-2026-12-25.json", "utf8")) }; copyFileSync(root + "docs/demo/stage.html", dir + "/stage.html");
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1000, height: 600 }, deviceScaleFactor: 2 }); p.on("pageerror", e => { throw e; });
await p.goto("file://" + dir + "/stage.html"); const total = await p.evaluate(d => begin(d), data), n = Math.round(total * FPS);
for (let i = 0; i < n; i++) { await p.evaluate(t => draw(t), i / FPS); await p.screenshot({ path: `${frames}/${String(i).padStart(4, "0")}.png` }); }
await b.close(); const ff = (...a) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", frames + "/%04d.png", ...a]);
ff("-vf", "scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", root + "docs/demo.gif");
ff("-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", dir + "/demo.mp4"); console.log(total.toFixed(1), "s", n, "frames");
