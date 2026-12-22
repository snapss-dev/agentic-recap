# Working on this repo

To make someone's recap, follow `SKILL.md`. This file is for changing the tool.

No dependencies, no build step. Node 22.13 or newer.

```
npm test                        # about five seconds
node bin/recap.mjs --demo --open
```

| Where | What |
|---|---|
| `bin/recap.mjs` | command line |
| `src/run.mjs` | the whole path, from data folder to files |
| `src/extract.mjs`, `jobs.mjs`, `worker.mjs` | reads `statev2.sqlite` in parallel, read-only |
| `src/legacy.mjs` | reads the older `state.sqlite` into the same shape |
| `src/native.mjs` | tokens of built-in subagents, from T3 Code's usage cache or the transcripts |
| `src/pricing.mjs`, `data/rates.json` | list prices; T3 Code's own copy is preferred |
| `src/analyze.mjs`, `stats.mjs` | all the counting. Pure functions |
| `src/topics.mjs` | the map: TF-IDF, Louvain, a seeded layout |
| `src/story.mjs`, `persona.mjs`, `words.mjs` | picks what is shown, applies `story.json`, strips the share version |
| `src/demo.mjs` | the made-up year |
| `src/film.mjs` | the video: steps the page's clock frame by frame in a hidden browser, and pipes the pictures to ffmpeg |
| `web/` | the page. `cloth.js` draws knitting in WebGL, `stage.js` runs the slides, `slides.js` and `sweater.js` hold them, `workroom.js` is the data room |

## Rules

- Open databases read-only. No network, ever, in the tool or the page.
- Anything new that comes from titles, messages, paths or `story.json` must be left out when `share` is true. `test/page.test.mjs` checks this; extend it.
- Nobody's real data in this repo. Tests and pictures use `src/demo.mjs`.
- Every mark on a slide stands for something real. No decoration that looks like data.
- Colours in `DYED` and `LIGHT` were checked for colour-blind readers. Keep a model on its own colour everywhere.
- Look at your change with `--demo` at desktop and phone size, and with `?still`.

## The video

The page knows it is being filmed: `FILM` in the code, `html.film` in the styles. Hide controls there, wrap hints like “drag to move” in `asks()`, and keep text out of the top and bottom 84 px, where apps put their buttons. Take time from `performance.now()` and `requestAnimationFrame` only, or the video will not see it move. How long a slide stays is in `PLAN`; what happens while it is up is in `BEATS`.

## Adding a slide

Call `slide('id', { name, ground, loop, when, number, build(s) })` in `web/slides.js`. `when` decides if there is enough data. `build` returns any of `layout`, `draw`, `enter`, `hover`, `tap`. Must work with `CALM` (no motion). Then add the id to the list in `SKILL.md`, and to `PLAN` if it belongs in the video.
