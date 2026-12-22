# T3 Code recap

Your year in [T3 Code](https://github.com/pingdotgg/t3code), knitted from your own threads.

![2026 in threads](docs/cover.jpg)

One stitch is one thread, one hour or one day of yours. The most subagents, the longest runs, the costliest threads, how many agents worked at once, when you were awake, what it was all about, and a sweater only your year could make.

![Slides from a made-up year](docs/slides.jpg)

Behind the story is a data room with every thread, filters, and charts that all have a table.

![The data room](docs/data.jpg)

It also makes a vertical 9:16 video, just under a minute long, ready for your phone.

![Frames from the video](docs/video.jpg)

## Make yours

Paste this to your agent:

> Make my T3 Code recap. Clone https://github.com/snapss-dev/t3code-recap, read SKILL.md and follow it.

Your agent runs it, names what your threads were about, hides what should stay private, and shows you the result.

Or without an agent, with Node 22.13 or newer:

```
git clone https://github.com/snapss-dev/t3code-recap
cd t3code-recap
node bin/recap.mjs --open
```

`--video` films it too, as a 1080 × 1920 MP4. That needs Chrome or Edge, and [ffmpeg](https://ffmpeg.org). The video is silent, so you can add a song where you post it.

`--demo` shows a made-up year first. `--help` lists everything else.

To keep it as a skill, clone it into your agent's skills folder, such as `~/.claude/skills/t3code-recap`.

## Your data stays yours

It reads T3 Code's database on your computer, read-only, and writes one HTML file. No network, no accounts, no dependencies.

That file shows your thread titles and costs. `--share` makes a second one without titles, project names or quotes, and with `--video` a second video too. Post that one.

## About the numbers

- An agent-hour is one hour of one agent running. Hour-long silences inside very long runs are left out.
- Prices are API list prices for the tokens used, not what you paid. They are a floor, because some turns leave no token count.
- Threads you deleted are gone from the database, so they are missing here.

The data room explains the rest.

## Credits

MIT licensed. Prices come from [LiteLLM](https://github.com/BerriAI/litellm) (MIT). Type is [Familjen Grotesk](https://github.com/Familjen-Sthlm/Familjen-Grotesk), and the knitted letters are drawn from Jersey and Jacquard 24, all under the SIL Open Font License; see `web/fonts`.

Not made by or affiliated with T3.
