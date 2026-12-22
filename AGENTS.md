# Working on this repo

To make someone's recap, follow `SKILL.md`. This file is for changing the tool.

No dependencies, no build step. Node 22.13 or newer.

```
npm test                        # about ten seconds
node bin/recap.mjs --demo --open
```

| Where | What |
|---|---|
| `bin/recap.mjs` | command line |
| `src/run.mjs` | the whole path, from the apps' data to files |
| `src/sources/` | one reader per app; `index.mjs` lists them and joins the results, `common.mjs` has what they share |
| `src/extract.mjs`, `jobs.mjs`, `worker.mjs` | T3 Code: reads `statev2.sqlite` in parallel, read-only |
| `src/legacy.mjs` | T3 Code: reads the older `state.sqlite` into the same shape |
| `src/native.mjs` | tokens of built-in subagents, from T3 Code's usage cache or the transcripts |
| `src/pricing.mjs`, `data/rates.json` | list prices; T3 Code's own copy is preferred |
| `src/analyze.mjs`, `stats.mjs` | all the counting. Pure functions |
| `src/topics.mjs` | the map: TF-IDF, Louvain, a seeded layout |
| `src/story.mjs`, `persona.mjs`, `words.mjs` | picks what is shown, applies `story.json`, strips the share version |
| `src/demo.mjs` | the made-up year |
| `src/film.mjs` | the video: steps the page's clock frame by frame in a hidden browser, and pipes the pictures to ffmpeg |
| `web/sound.js` | every sound, made on the spot with Web Audio: the instruments, the tune, what each slide sounds like |
| `web/` | the page. `cloth.js` draws knitting in WebGL, `stage.js` runs the slides, `slides.js` and `sweater.js` hold them, `workroom.js` is the data room |

## Rules

- Open everything read-only. The apps are running while you read. No network, ever, in the tool or the page.
- Anything new that comes from titles, messages, paths or `story.json` must be left out when `share` is true. `test/page.test.mjs` checks this; extend it.
- Nobody's real data in this repo. Tests and pictures use `src/demo.mjs` and `test/computer.mjs`. Tests set `RECAP_HOME`, so they never look at the computer they run on.
- Every mark on a slide stands for something real. No decoration that looks like data.
- Colours in `DYED` and `LIGHT` were checked for colour-blind readers. Keep a model on its own colour everywhere.
- Look at your change with `--demo` at desktop and phone size, and with `?still`.

## Adding an app

Add `src/sources/<id>.mjs` and put it in `SOURCES` in `index.mjs`. It exports:

- `id` and `name`.
- `find()`: where the history is, or `null`. Use `HOME()` and `setting()` from `common.mjs`, never `os.homedir()` or `process.env`.
- `read(found, { claimed, log })`: skip every session whose own id is in `claimed`, because T3 Code ran it. Fill a `book()` with `thread`, `run`, `usage`, `say`, `sub` and `count`, and return `B.raw`.

`usage` takes tokens as `fresh`, `cached`, `write` and `output`, with thinking inside `output`. Check which of these an app adds together, and check that a reply is not written down twice. A thread that has lost its work gets `only: 'messages'` or `only: 'title'`; one that kept only a total gets `tokens`. Say with `log` what could not be read. Then write a small history for it in `test/computer.mjs`, give it a colour in `APP` in `web/slides.js`, and add it to the table in `README.md`.

## The video

The page knows it is being filmed: `FILM` in the code, `html.film` in the styles. Hide controls there, wrap hints like “drag to move” in `asks()`, and keep text out of the top and bottom 84 px, where apps put their buttons. Take time from `performance.now()` and `requestAnimationFrame` only, or the video will not see it move. How long a slide stays is in `PLAN`; what happens while it is up is in `BEATS`.

## The sound

No audio files. `CUES` in `web/sound.js` has one function per slide. It gets the moment the slide starts to show, and places sounds at the moments things land on screen; `when.inOut` and `when.out` give the time an eased animation reaches a point. Change a slide's timing and you must change its cue. `LEVEL` says how much of the band plays. The page and the video use the same functions, so nothing may depend on `Math.random` or the clock. Everything stays in D major pentatonic, so any two sounds fit together. In the video, `soundtrack()` in `src/film.mjs` sets it to -14 LUFS.

## Adding a slide

Call `slide('id', { name, ground, loop, when, number, build(s) })` in `web/slides.js`. `when` decides if there is enough data. `build` returns any of `layout`, `draw`, `enter`, `hover`, `tap`. Must work with `CALM` (no motion). Then give it a cue in `web/sound.js`, add the id to the list in `SKILL.md`, and to `PLAN` if it belongs in the video.
