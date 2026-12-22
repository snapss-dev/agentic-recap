# Agentic Recap

Your year with coding agents, knitted from your own threads.

It reads every coding app it finds on your computer: [T3 Code](https://github.com/pingdotgg/t3code), Claude Code, Codex, Cursor, Antigravity and OpenCode.

![2026 in threads](docs/cover.jpg)

One stitch is one thread, one hour or one day of yours. Which app you lived in, the most subagents, the longest runs, the costliest threads, how many agents worked at once, when you were awake, what it was all about, and a sweater only your year could make.

![Slides from a made-up year](docs/slides.jpg)

Behind the story is a data room with every thread, filters, and charts that all have a table.

![The data room](docs/data.jpg)

It also makes a vertical 9:16 video, just under a minute long, ready for your phone.

![Frames from the video](docs/video.jpg)

Both have sound. The tune is your year, one note a day, higher when more happened, with needles, wood and yarn on top. On the page it starts with your first tap, and the speaker button turns it off. Long breaks are cut short, and in the video the whole year is squeezed into the minute.

## Make yours

Paste this to your agent:

> Make my agentic recap. Clone https://github.com/snapss-dev/agentic-recap, read SKILL.md and follow it.

Your agent runs it, names what your threads were about, hides what should stay private, and shows you the result.

Or without an agent, with Node 22.13 or newer:

```
git clone https://github.com/snapss-dev/agentic-recap
cd agentic-recap
node bin/recap.mjs --open
```

`--video` films it too, as a 1080 × 1920 MP4. That needs Chrome or Edge, and [ffmpeg](https://ffmpeg.org). The video has the same sound as the page. Add `--silent` if you would rather put your own song on it.

`--demo` shows a made-up year first. `--help` lists everything else.

To keep it as a skill, clone it into your agent's skills folder, such as `~/.claude/skills/agentic-recap`.

## What each app remembers

| App | Threads and messages | Hours | Tokens and prices |
|---|---|---|---|
| T3 Code | yes | yes | yes |
| Claude Code | yes | last 30 days | last 30 days |
| Codex | yes | yes | while the session files exist |
| Cursor | yes | roughly | not kept |
| Antigravity | yes; only titles for old, encrypted chats | yes | yes |
| OpenCode | yes | yes | yes |

Claude Code deletes its session files after 30 days, so older sessions only have what you typed. To keep them for next year's recap, set `"cleanupPeriodDays": 3650` in `~/.claude/settings.json`.

T3 Code runs the other apps for you. A session it started is counted once, under T3 Code. `--apps claude,codex` reads only the ones you name.

So far this has only been run on Windows. The Mac and Linux folders are in the code but untested, and so is OpenCode's newer database outside the tests. If an app is missed on your computer, open an issue.

## Your data stays yours

It reads the apps' own files on your computer, read-only, and writes one HTML file. No network, no accounts, no dependencies.

That file shows your thread titles and costs. `--share` makes a second one without titles, project names or quotes, and with `--video` a second video too. Post that one.

## About the numbers

- An agent-hour is one hour of one agent running. Hour-long silences inside very long runs are left out.
- Prices are API list prices for the tokens used, not what you paid. They are a floor, because some turns leave no token count.
- Threads you deleted are gone, so they are missing here.
- Codex's automatic safety reviews are not counted as threads.

The data room explains the rest.

## Credits

MIT licensed. Prices come from [LiteLLM](https://github.com/BerriAI/litellm) (MIT). Type is [Familjen Grotesk](https://github.com/Familjen-Sthlm/Familjen-Grotesk), and the knitted letters are drawn from Jersey and Jacquard 24, all under the SIL Open Font License; see `web/fonts`.

Not made by or affiliated with T3, Anthropic, OpenAI, Cursor, Google or OpenCode.
