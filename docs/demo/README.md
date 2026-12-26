# How the film is made

Nothing in it is drawn by hand. Every screen is a picture of the real page, and every number comes from a recorded run.

| Step | Command | What it does |
|---|---|---|
| 1 | `scripts/lab.sh up`, then `node docs/demo/record.mjs FOLDER` | Finds a bus trip the city is tracking right now, walks through the page, then cuts the power to the leading server at 20,000 requests a second |
| 2 | `scripts/k8s.sh up`, `scripts/k8s.sh scaling`, then `load/scale.sh film` | Overloads the cluster twice, with scaling off and on, and counts the answers in every second. `node docs/demo/counts.mjs` gathers both runs into one file |
| 3 | `node docs/demo/make.mjs FOLDER` | Draws [`stage.html`](stage.html) frame by frame from [the counts](../../load/results/r-demo-2026-12-25.json) and writes the GIF and an MP4. Needs `ffmpeg` |

Both load scenes run 8 times faster than real. The figures on the last card come from the longer tests in [`load/results/`](../../load/results).
