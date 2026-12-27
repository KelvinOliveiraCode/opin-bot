# OPIN BOT, local personal assistant

**English** · [Português do Brasil](README.md)

Local daemon with its own web interface that uses Pi Coding Agent as the reasoning engine. It has a main chat and parallel chats, file-based memory, approvals with rules, goals that can advance on their own within limits, questions to the user, background research, routines, experts, daily news, tasks, ideas and a record of the sites the bot uses. Pi in the terminal remains the coding agent; OPIN BOT is the layer around it.

Code: https://github.com/KelvinOliveiraCode/opin-bot

Current state, decisions and open work live in `HANDOFF.md` (in Portuguese).

## Access

Requirements: Windows 10 or 11, Node 22 or newer, and Pi Coding Agent installed with at least one configured provider. OPIN BOT has no npm dependencies.

~~~powershell
git clone https://github.com/KelvinOliveiraCode/opin-bot.git
cd opin-bot
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
node server.mjs
# http://127.0.0.1:4780
~~~

`setup.ps1` checks Node and Pi, creates `config.json` with the defaults on first run and never touches the file after that. Without `config.json`, the server itself creates the file from the defaults in `lib/config.mjs`. With the interface open, choose the chat and background provider and model under Configurações, Modelos. Provider credentials live in Pi, outside this folder.

In the project folder, `OPIN BOT.exe` checks whether the server is up, starts Node hidden when needed and opens the address in the default browser. It works from the project folder or the Desktop as long as it finds `server.mjs` nearby.

~~~powershell
powershell -ExecutionPolicy Bypass -File scripts\install-start.ps1       # starts hidden at logon
powershell -ExecutionPolicy Bypass -File scripts\uninstall-start.ps1    # removes autostart
powershell -ExecutionPolicy Bypass -File scripts\install-watchdog.ps1   # task that checks the server every 5 minutes and restarts it if it is down
powershell -ExecutionPolicy Bypass -File scripts\uninstall-watchdog.ps1 # removes the task
powershell -ExecutionPolicy Bypass -File scripts\build-launcher.ps1     # rebuilds OPIN BOT.exe
~~~

The default port is 4780 on `127.0.0.1` and can be changed in `config.json`.

## What is inside

| Module | Responsibility |
| --- | --- |
| `server.mjs` | HTTP daemon on 127.0.0.1, REST routes, SSE on `/api/events`, chat, memory, research, routine, orchestration and goal queues, scheduler, remote auth and daily cost cap |
| `lib/config.mjs` | defaults, validation, saving and remote token generation |
| `lib/store.mjs` | state in `data\state.json` and read and write of `~\.pi\agent\memory.md` and `memorytemp.md` |
| `lib/pi.mjs` | Pi RPC client over a child process, streaming, session per conversation, token usage and model catalog |
| `lib/router.mjs` | model attempts, cost calculation and budget decision |
| `lib/sandbox.mjs` | research hard cap and URL validation |
| `lib/research.mjs` | read-only background research with a Markdown artifact |
| `lib/news.mjs` | Google News RSS, curated feeds, deduplication and rejection of non-http or non-https URLs |
| `lib/browser.mjs` | HTTP client for the local browser relay, no dependencies |
| `lib/actions.mjs` | normalization, validation and policy for actions that go through approval |
| `lib/goals.mjs` | pure functions for the goal prompt, response parsing and attempt decisions |
| `public/` | interface without build step or dependencies |
| `scripts/` | launcher, autostart, watchdog, setup and build of `OPIN BOT.exe` |
| `test/` | unit, API, scheduler, SSE, sites, memory, approvals, feeds, research, routines, experts, cost, persona, remote access, artifacts, actions, browser, goals and real Pi RPC tests |

## Behavior

1. Chats: the main one is session `opin-bot-main`. The button at the top of the chat opens a drawer with the main chat, parallel chats, search and a button to create a new one. Each parallel chat has its own history, Pi session (`opin-bot-<id>`) and title generated from the first message. The details panel stores status, goal, next step and active expert. The bot marks "in progress" and "waiting for you" by itself while working.
2. Approvals: external actions proposed by the bot arrive as pending. The kinds are `site.add`, `reminder.add`, `task.add`, `browser.open`, `browser.submit` and `file.write`. The Approvals view lets you approve or deny, optionally remembering the decision as a permanent rule. Rules approve or deny matching actions on their own, and every decision goes to the audit log. Routes: `POST /api/approvals`, `POST /api/approvals/:id`, `GET/POST /api/rules`, `DELETE /api/rules/:id`, `GET /api/audit`.
3. Goals: besides progress, completion, archiving and deletion, each goal can run a background cycle. The model receives the goal, proposes one action in a closed format (`task.add`, `reminder.add`, `research`, `browser.open`, `browser.submit` or `note`), the server validates the reply, records the day's attempt and sends the action through approval, never directly. An invalid reply never becomes an action. Routes: `POST /api/goals`, `PATCH/DELETE /api/goals/:id`.
4. Questions: the bot can open a question with options and free text. It stays pending in the chat and the view until answered or canceled, and the answer enters the conversation history. Routes: `POST /api/questions`, `POST /api/questions/:id/answer`, `POST /api/questions/:id/cancel`.
5. Memory: after each reply, the background model (`model.background`) reviews `memory.md` and `memorytemp.md`, preserving the markers, and saves the result. The Memory view lets you edit both texts by hand, search the current content and history, forget a term, restore a version and see the latest revisions. Routes: `GET /api/memory/search?q=`, `POST /api/memory/forget`, `POST /api/memory/restore/:id`, `GET /api/memory/raw/:which`.
6. News and feeds: the News view searches with the configured prompt and lets you save or dismiss each item. The RSS Feeds section adds, disables, deletes and uses active feeds on the next search. Routes: `POST/PATCH/DELETE /api/feeds`, `POST /api/news/item/:id` with `save` or `hide`.
7. Background research: the Research view launches a read-only query that checks the news sources, reads excerpts of public pages and delivers a report in the main chat with a card and a Markdown artifact. Routes: `POST /api/research`, `DELETE /api/research/:id`.
8. Brief and proactivity: the daily brief gathers news, goals, open tasks and reminders and is delivered to the chat at the configured time, respecting quiet hours and the daily interruption cap. Routes: `POST /api/briefing/run`.
9. Routines: each routine has title, instruction, time and weekdays. The scheduler runs it once a day with the background model, delivers the summary to the chat and allows on-demand runs. Routes: `POST/PATCH/DELETE /api/routines`, `POST /api/routines/:id/run`.
10. Experts: three default experts (Researcher, Reviewer and Planner) and as many as you create. The selected expert appends its instructions to the persona. The "Orchestrate experts" button asks several experts and joins the answers in a card with an artifact. Routes: `POST/PATCH/DELETE /api/experts`, `POST /api/orchestrate`.
11. Tasks, goals and ideas: goals accept progress, completion, archiving and deletion; ideas can be accepted or dismissed; tasks can be completed or deleted. Goals, ideas, tasks and reminders can be linked to the chat where they were born. Chat replies offer actions to turn them into a goal, idea, task or artifact.
12. Models, fallback and cost: under Configurações, Modelos, two pairs of dependent selects choose the chat and background providers and models. Under Custo, you set fallback models, price per million tokens and the daily cap in dollars. When the chat model fails, the bot tries the fallbacks in order. When the cap is hit, background memory, routines, goals and orchestration wait for the next day. Routes: `GET /api/usage`, `POST /api/config`.
13. Permissions and sandbox: under Configurações, Permissões, you toggle background research and set the byte limit and timeout per page. Tools, browser and writes outside memory stay off, and private hosts and loopback are blocked. Route: `GET /api/permissions`.
14. Browser: `lib/browser.mjs` talks HTTP to a local relay configured in `browser.relayUrl` (default `http://127.0.0.1:19988`). The contract covers `GET /health`, `GET /tabs`, `POST /open`, `POST /read`, `POST /click`, `POST /type` and `POST /submit`. Every open and submit goes through approval, and the client validates the URL with the same private host block as research. The relay is not part of this repository; without it, browser actions fail explicitly.
15. Remote access: under Configurações, Remoto, a switch requires a token on every API route. The server keeps listening only on `127.0.0.1`. The token goes in the `X-OPIN-Token` header, `Authorization: Bearer` or the `token` query parameter. Rotating it invalidates the previous one. To reach it from another device, use a tunnel or reverse proxy to `127.0.0.1:4780`. Routes: `POST /api/remote/rotate`, `POST /api/config`.
16. Artifacts and cards: summaries, research, orchestration and briefs bring a card and a Markdown artifact that opens in a new tab. Routes: `POST/GET/DELETE /api/artifacts`, `GET /api/artifacts/:id`.
17. Persona: under Configurações, Persona, you set name, language, tone and extra guidelines. The name becomes the page title and the chat system prompt. Route: `POST /api/config`.
18. Activity: the Activity view lists what happened, in order, with model call summaries, daily cost and proactive interruptions. Route: `GET /api/activity`.
19. Appearance: under Configurações, Geral, the theme can be light, dark or system and the accent comes from eight choices. The choice is saved in `config.json` and the browser. The mascot blinks and pulses its antenna while the bot works; new replies, view changes, drawer and feedback animate briefly. Users who prefer reduced motion get the interface without animation.

## Configuration

`config.json` (created with defaults on first run):

1. `server.host` is always `127.0.0.1`; `server.port` defaults to `4780`.
2. `model.chat` and `model.background` use `provider` and `model` from the Pi catalog.
3. `model.fallbacks` lists fallback models in attempt order; `model.prices` stores input and output price per million tokens per `provider/model`; `model.dailyCapUsd` is the optional daily cap, default `0` (disabled).
4. `persona.name`, `persona.language`, `persona.tone` and `persona.guidelines` build the system prompt.
5. `news.prompt`, `news.interests`, `news.at`, `news.enabled` and `news.limit` control the daily news collection.
6. `briefing.enabled` and `briefing.at` control the daily brief; `proactivity.level`, `proactivity.quietHours`, `proactivity.active`, `proactivity.intervalMinutes` and `proactivity.dailyCap` control interruption level, quiet hours, active/idle mode and the brief cap.
7. `sandbox.researchEnabled`, `sandbox.tools`, `sandbox.maxFetchBytes` and `sandbox.timeoutMs` control background research and the chat tools.
8. `browser.profile`, `browser.relayUrl` and `browser.approveSubmit` control the browser relay client.
9. `remote.enabled` and `remote.token` control the API token.
10. `memory.autoUpdate` toggles automatic memory review.
11. `ui.theme` accepts `claro`, `escuro` or `sistema`; `ui.accent` accepts `azul`, `roxo`, `violeta`, `rosa`, `laranja`, `verde`, `oliva` or `branco`.

## Verification

~~~powershell
node --test test/features.test.mjs test/server.test.mjs test/news.test.mjs test/router.test.mjs test/research.test.mjs test/sse.test.mjs test/actions.test.mjs test/browser.test.mjs test/goals.test.mjs
~~~

That is 117 fast tests, with no network and no provider. The real Pi test lives in `test/pi.test.mjs`, uses a real provider and takes about two minutes:

~~~powershell
node --test test/pi.test.mjs
~~~

The full suite is `node --test`, 117 tests when the provider is available.

## Structure

~~~text
.
├── server.mjs           HTTP daemon, REST routes, SSE, queues, scheduler, auth and budget
├── config.json          created on first run, ignored by Git
├── data/                state, memory history, attachments and approvals, ignored by Git
├── lib/
│   ├── actions.mjs      action normalization, validation and policy
│   ├── browser.mjs      HTTP client for the browser relay
│   ├── config.mjs       defaults, validation and remote token
│   ├── goals.mjs        goal loop in pure functions
│   ├── news.mjs         Google News, feeds and deduplication
│   ├── pi.mjs           Pi RPC client
│   ├── research.mjs     background research
│   ├── router.mjs       model fallback and cost
│   ├── sandbox.mjs      research cap and URL validation
│   └── store.mjs        state in data/state.json and Pi memory
├── public/              index.html, app.js and styles.css, no build
├── scripts/
│   ├── launcher/        C# source for OPIN BOT.exe
│   ├── build-launcher.ps1
│   ├── install-start.ps1, uninstall-start.ps1
│   ├── install-watchdog.ps1, uninstall-watchdog.ps1
│   ├── setup.ps1
│   ├── start-hidden.vbs
│   └── watchdog.ps1
├── test/                node:test suites
├── HANDOFF.md           state for the next session
└── package.json
~~~

## Known limits

1. The browser depends on a compatible local relay at `browser.relayUrl`; the relay is not part of this repository.
2. Research reads public pages without login and without running JavaScript. Script or session dependent pages may render little text.
3. Automatic review saves `main` and `temp` without promoting temporary content to the main memory; that curation is done by hand in the Memory view.
4. Deleting a parallel chat removes the history in the bot but not the Pi session file in `~\.pi\agent\sessions`.
5. Sites added by hand are stored and become an approval suggestion when they show up in research; search does not yet use the whole list as a source.
6. Gmail, social networks, Telegram and shopping are not connected yet.
7. Remote access protects the API, but the server stays on `127.0.0.1`; another device needs a tunnel or reverse proxy.
8. Chat depends on Pi being installed with provider credentials; without that the server starts, the interface opens and chat replies with the engine failure notice.

## License

This repository has no license file. The code is public for reading and reference.

Created by Kelvin Oliveira.

[LinkedIn](https://www.linkedin.com/in/kelvin-oliveira-code) · [GitHub](https://github.com/KelvinOliveiraCode) · [X](https://x.com/KelvinOlidev) · kelvinrebelosw@gmail.com
