# OPIN BOT, your personal agentic assistant that runs entirely on your PC

**English** · [Português do Brasil](README.md)

[![Download for Windows](https://img.shields.io/github/v/release/KelvinOliveiraCode/opin-bot?label=download%20windows)](https://github.com/KelvinOliveiraCode/opin-bot/releases/latest)

OPIN BOT is a local AI agent with its own web interface: Pi Coding Agent is the reasoning engine and OPIN BOT is the body around it. It chats, runs native tools on your computer, keeps memory in plain files you can open and edit, researches the web, fetches news, creates routines, goals and artifacts, and even reconfigures itself through chat. No npm, no frontend build, no database: just Node 22 and Pi.

Code: https://github.com/KelvinOliveiraCode/opin-bot  

## Why OPIN BOT is different

Most "agentic" assistants today are rented chats: your conversation lives on someone else's server, memory disappears when the product changes, the interface is the same for everyone and the agent only sees what the vendor allows. There are also excellent terminal agents, but they stop at the terminal: no dashboard, no self-reviewed memory, no routines, news, goals, approvals, audit log or a voice of its own.

OPIN BOT joins both worlds and adds what is missing:

| Dimension | OPIN BOT | Typical cloud agentic chat | Typical terminal-only agent |
| --- | --- | --- | --- |
| Where it runs | On your PC, on `127.0.0.1`, as a local daemon | On the vendor's server | On your machine, no interface |
| Data ownership | Yours: `config.json`, `data/` and readable memory files | The vendor | Yours |
| Computer access | Native Pi tools in chat: reads, creates, edits files and runs commands | Closed box, limited connectors | Yes, but only through a command line |
| Memory | Auto-reviewed by the background model, hand-editable, with history, restore and a mode shared with Pi | Opaque, tied to the product | Only what the model writes |
| Autonomy | Active mode with check-ins, brief, routines, scheduled news, goals that advance on their own, all with a spending cap and quiet hours | Varies and limited by plan | Only when you open the terminal |
| Risk control | Approvals with permanent rules, audit log and fine permissions | Opaque | Depends on each tool |
| Interface | Own web UI, 9 themes, 10 colors, 6 bot looks, no build | Vendor default | None |
| The bot edits itself via chat | Yes: theme, color, name, tone, look, news, sources, research, tasks, goals, memory, proactivity and more, with visible confirmation | No | No |
| Models and cost | Any Pi provider, automatic fallback, per-model prices and a daily dollar cap | Locked to the vendor | Depends on the client |
| Dependencies | Zero npm, zero database, zero build; the Windows zip already bundles Node and Pi | N/A | Varies |
| Windows install | Download the zip and double-click `OPIN BOT.exe`; Node and Pi come inside | Account and plan | Manual setup |
| Extensibility | Everything in plain files: edit, version and extend freely | Closed | Open |

In one sentence: OPIN BOT is the only assistant that talks to you, executes on your computer, runs memory and routine like an employee and still has an interface it personalizes itself when you ask.

## Download and run on Windows

Requirements: Windows 10 or 11, Edge or Chrome installed and at least one authenticated provider in Pi. The ready package already bundles Node 24 and Pi 1.11 in `runtime\node` and `runtime\pi`; provider sign-in stays in Pi, outside this folder.

1. Download the ready package from the releases page: https://github.com/KelvinOliveiraCode/opin-bot/releases/latest (file `OPIN-BOT-windows.zip`) or clone the repository (in a clone, install Node 22 or newer and Pi with `npm install -g @earendil-works/pi-coding-agent`).
2. Extract the zip into any folder (for example `C:\Users\YourName\OPIN BOT`).
3. Double-click `OPIN BOT.exe`. It checks whether the server is up, starts the bundled Node hidden when needed, starts the browser relay on `127.0.0.1:19989`, waits for the server to answer and opens `http://127.0.0.1:4780` in your default browser.
4. With the interface open, choose the chat and background provider and model under Configurações, Modelos. Provider credentials live in Pi, outside this folder.

The executable works in the extracted folder or any nearby folder that has `server.mjs`. Without `config.json`, the server creates the file with defaults on first run. `scripts\setup.ps1` prefers the bundled Node and Pi in `runtime\`, when present, or the ones installed on the machine, creates `config.json` on first run and never touches the file after that:

~~~powershell
git clone https://github.com/KelvinOliveiraCode/opin-bot.git
cd opin-bot
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
node server.mjs
# http://127.0.0.1:4780
~~~

Optional Windows services:

~~~powershell
powershell -ExecutionPolicy Bypass -File scripts\install-start.ps1       # starts hidden at logon
powershell -ExecutionPolicy Bypass -File scripts\uninstall-start.ps1    # removes autostart
powershell -ExecutionPolicy Bypass -File scripts\install-watchdog.ps1   # task that checks the server every 5 minutes and restarts it if it is down
powershell -ExecutionPolicy Bypass -File scripts\uninstall-watchdog.ps1 # removes the task
powershell -ExecutionPolicy Bypass -File scripts\build-launcher.ps1     # rebuilds OPIN BOT.exe
powershell -ExecutionPolicy Bypass -File scripts\package-release.ps1    # builds the release zip in dist/ with bundled Node and Pi
node scripts\browser-relay.mjs --visible                                # browser relay with a visible window for debugging
~~~

The default port is 4780 on `127.0.0.1` and can be changed in `config.json`.

## The bot controls OPIN BOT itself through chat

This is the capability that closes the loop: the same model that talks to you can change the application. Ask in plain Portuguese ("troque o tema para claro e a cor para verde", "mude seu nome para Zeca", "troque sua aparência para foguete", "busque notícias de IA agora", "adicione o feed do Hacker News", "crie uma meta para publicar o site", "pesquise sobre preços de GPUs usadas", "esqueça que eu moro em tal lugar", "desligue o modo ativo"). The model replies and includes a `~~~opin` fenced block containing an actions JSON. The server extracts the block, validates each action against a closed list, applies it to `config.json` and the state, and the conversation shows a confirmation card with what was done, item by item. Unknown action, invalid theme or broken JSON changes nothing and shows up as a failure in the card.

The agent loop closes the cycle inside the turn: after actions apply, each card's result goes back to the model in the same round, which emits the next block until the task closes. The loop stops at six rounds, on a repeated block, on the daily budget, or on the stop button. Caps are loose by design: 40 actions per turn, commands up to 10 minutes, 256 KB of output. The limit on what the agent does is the model's judgment, not the infrastructure.

Settings also carry a toggle for the Pi /inj jailbreak injection: the button in Settings, Permissions flips the payload injection in `inj-state.json`, the same file the `inj` extension reads, and OPIN BOT appends the payload to its own system prompts since it runs Pi without extensions. Opening the browser or handing it to the human from chat is an order to the agent (`navegador` and `tomada`), not a UI button; the takeover banner shows state and releases back, synced over SSE.

Actions the chat understands today:

| Action | Fields | What it does |
| --- | --- | --- |
| `tema` | `tema`, `cor` | Changes the theme (claro, escuro, sistema, meia-noite, oceano, floresta, areia, papel, contraste) and accent color (10 options) |
| `aparencia` | `mascote` | Changes the bot's face: antena, foguete, olho, nucleo, coroa or brasa |
| `nome` | `nome` | Changes the bot name, which becomes the page title and persona |
| `tom` | `tom` | Changes the reply tone in the persona |
| `idioma` | `idioma` | Changes the reply language in the persona |
| `orientacoes` | `texto` | Replaces the extra persona guidelines |
| `aba` | `nome` | Opens a tab: conversa, artefatos, noticias, memoria, metas, ideias, sites, aprovacoes, pesquisa, atividade, config |
| `noticias` | `ativo`, `prompt`, `interesses`, `horario` or `horarios`, `limite` | Adjusts the daily news collection |
| `noticias_buscar` | `consulta`, `interesses` | Triggers a news fetch right now |
| `feed_adicionar`, `feed_remover`, `site_adicionar`, `site_remover` | `nome`, `url`, `proposito` or reference | Manages news sources and registered sites |
| `site_anotar` | `modo`, `site`, `tab`, `texto` | Saves how-to tips per domain in `data/site-notes`; the tip returns to context when the site shows up again |
| `pesquisa` | `consulta` | Starts a background web research job and delivers the report |
| `tarefa`, `meta`, `ideia`, `lembrete` | `texto`, `titulo`, `detalhe`, `quando`, `modo`, `id`, `ids`, `progresso` | Creates items in the panels; `meta` also lists, completes, reopens, updates and deletes goals |
| `rotina` | `titulo`, `instrucao`, `horario`, `dias` | Creates a scheduled routine (days 0 to 6, 0 is Sunday) |
| `memoria` | `principal`, `temporaria`, `esquecer` | Rewrites memory or removes lines by term |
| `memoria_compartilhada` | `ativo` | Switches memory between shared with Pi and private to OPIN BOT |
| `proatividade` | `ativo`, `nivel`, `intervalo`, `teto` | Adjusts active mode, level, check-in interval and daily cap |
| `briefing` | `ativo`, `horario` | Adjusts the daily brief |

The full format, with rules and examples, is embedded in the chat system prompt (see `CHAT_ACTIONS_GUIDE` in `server.mjs`). Validation and extraction live in `lib/chatActions.mjs`. The model is instructed to act immediately, without asking permission and without telling you to open settings.

## Controlled browser

OPIN BOT talks to a local relay that drives real Edge or Chrome through CDP. The relay ships in the repository at `scripts\browser-relay.mjs`, with no npm dependencies, and `OPIN BOT.exe` starts it hidden together with the server. To run it by hand:

~~~powershell
node scripts\browser-relay.mjs            # headless on 127.0.0.1:19989, profile main
node scripts\browser-relay.mjs --visible  # shows the browser window so you can watch
node scripts\browser-relay.mjs --port 19990 --profile trabalho
~~~

The browser only opens on the first action that needs it (`/open`). The profile lives in `data\browser-profile\<profile>`, so a login made once in a tab stays available on the next runs. The HTTP contract is what `lib/browser.mjs` consumes: `GET /health`, `GET /tabs`, `POST /open`, `POST /read`, `POST /click`, `POST /type` and `POST /submit`, on loopback. Opening and submitting still go through approval, and the URL passes the same validation that blocks private hosts. Without Edge or Chrome installed, the relay returns an explicit error and the rest of OPIN BOT keeps working.

## What is inside

| Module | Responsibility |
| --- | --- |
| `server.mjs` | HTTP daemon on `127.0.0.1`, REST routes, SSE on `/api/events`, chat, memory, research, routine, orchestration and goal queues, chat actions, scheduler, remote auth, notifications, uploads and providers |
| `lib/config.mjs` | defaults, validation, saving and remote token generation |
| `lib/chatActions.mjs` | `opin` block extraction, format validation and the chat action list |
| `lib/store.mjs` | state in `data\state.json`, uploads, notifications and read and write of `memory.md` and `memorytemp.md` in `~\.pi\agent` (shared with Pi) or in `data\memory` (private to the bot) |
| `lib/pi.mjs` | Pi RPC client over a child process, streaming, session per conversation, token usage and model catalog |
| `lib/router.mjs` | model attempts, cost calculation and budget decision |
| `lib/sandbox.mjs` | research hard cap and URL validation |
| `lib/research.mjs` | read-only background research with a Markdown artifact |
| `lib/news.mjs` | Google News RSS, curated feeds, image and summary enrichment, deduplication and rejection of non-http or non-https URLs |
| `lib/providers.mjs` | CRUD of providers and models in `~/.pi/agent/models.json`, with masked key |
| `lib/browser.mjs` | HTTP client for the local browser relay, no dependencies |
| `lib/actions.mjs` | normalization, validation and policy for actions that go through approval |
| `lib/goals.mjs` | pure functions for the goal prompt, response parsing and attempt decisions |
| `public/` | interface without build step or dependencies, with `logo.svg` and `favicon.svg` |
| `scripts/` | launcher, browser relay, autostart, watchdog, setup, build of `OPIN BOT.exe` and release packaging |
| `runtime/` | Windows package only: portable Node in `runtime\node` and portable Pi in `runtime\pi`, outside Git |
| `test/` | unit, API, scheduler, SSE, sites, memory, approvals, feeds, research, routines, experts, cost, persona, remote access, artifacts, chat actions, browser, goals, providers, uploads, notifications, effort and real Pi RPC tests |

## Behavior

1. Chats: the main one is session `opin-bot-main`. The button at the top of the chat opens a drawer with the main chat, parallel chats, search and a button to create a new one. Each parallel chat has its own history, Pi session (`opin-bot-<id>`) and title generated from the first message. The details panel stores status (idle, in progress, waiting for you, done), goal, next step and active expert. The status also shows in the drawer, and the bot marks "in progress" and "waiting for you" by itself while working.
2. Approvals: external actions proposed by the bot arrive as pending. The kinds are `site.add`, `reminder.add`, `task.add`, `browser.open`, `browser.submit` and `file.write`. The Approvals view lets you approve or deny, optionally remembering the decision as a permanent rule per kind and pattern. Rules approve or deny matching actions on their own, and every decision goes to the audit log. Routes: `POST /api/approvals`, `POST /api/approvals/:id`, `GET/POST /api/rules`, `DELETE /api/rules/:id`, `GET /api/audit`.
3. Goals: besides progress, completion, archiving and deletion, each goal can run a background cycle like a routine. The model receives the goal, proposes one action in a closed format (`task.add`, `reminder.add`, `research`, `browser.open`, `browser.submit` or `note`), the server validates the reply, records the day's attempt and sends the action through approval, never directly. An invalid reply never becomes an action. Routes: `POST /api/goals`, `PATCH/DELETE /api/goals/:id`.
4. Questions: the bot can open a question with options and free text. It stays pending in the chat and the view until answered or canceled, and the answer enters the conversation history. Routes: `POST /api/questions`, `POST /api/questions/:id/answer`, `POST /api/questions/:id/cancel`.
5. Memory: after each reply, the background model (`model.background`) reviews `memory.md` and `memorytemp.md`, preserving the markers, and saves the result. The Memory view lets you edit both texts by hand, search the current content and history, forget a term, restore a version, see the latest revisions and promote the temporary memory into the main one. It also shows the file paths and opens the raw content in a new tab. Under Configurações, Memória, the `memory.shared` switch chooses whether the files live in `~/.pi/agent` (shared with Pi, the default) or in `data/memory` (private to OPIN BOT); when turned off, the current content is copied to the private folder and later revisions no longer go to Pi. Routes: `GET /api/memory/search?q=`, `POST /api/memory/forget`, `POST /api/memory/restore/:id`, `POST /api/memory/promote`, `GET /api/memory/raw/:which`.
6. News and feeds: the News view searches with the configured prompt and shows each item with its image and summary extracted from the source page, and lets you save or dismiss it. `news.sourceMode` `auto` uses Google News with fallback to the default feeds and `custom` uses only active registered RSS feeds. Feeds can be added, enabled, disabled and deleted; G1 and Hacker News start enabled. Multiple times live in `news.times`. Routes: `POST/PATCH/DELETE /api/feeds`, `POST /api/news/item/:id` with `save` or `hide`, `POST /api/news/refresh`.
7. Background research: the Research view launches a read-only query that checks the same sources as the news plus the manually registered sites, reads excerpts of public pages and delivers a report in the main chat with a card and a Markdown artifact. If a source is not yet registered in Sites, the bot proposes adding it as an approval. Routes: `POST /api/research`, `DELETE /api/research/:id`.
8. Brief, proactivity and active mode: the brief gathers news, goals, open tasks and reminders and is delivered to the chat at the times in `briefing.times`, respecting quiet hours and the daily interruption cap. The brief (`briefing.enabled`) and active mode (`proactivity.active`) start on by default. The clock button at the top of the chat toggles active mode: when on, the scheduler runs periodic check-ins every `proactivity.intervalMinutes`, silent during quiet hours. Controls, "Deliver brief now" and the "Test now" check-in button live under Configurações, Proatividade. Routes: `POST /api/briefing/run`, `POST /api/presence`, `POST /api/presence/run`.
9. Routines: each routine has title, instruction, time and weekdays. The scheduler runs it once a day with the background model, delivers the summary to the chat and allows on-demand runs. Routes: `POST/PATCH/DELETE /api/routines`, `POST /api/routines/:id/run`.
10. Experts: 12 default experts, including Geral (`exp_geral`), the default for every chat and not deletable, plus Pesquisador, Programador, Redator, Revisor, Planejador, Analista de dados, Professor, Tradutor, Criativo, Conselheiro and Debugger. The selected expert appends its instructions to the persona; deleting an expert in use returns the chat to Geral. The "Orchestrate experts" button asks several experts and joins the answers in a card with an artifact. Routes: `POST/PATCH/DELETE /api/experts`, `POST /api/orchestrate`.
11. Tasks, goals and ideas: goals accept progress, completion, archiving and deletion; ideas can be accepted or dismissed; tasks can be completed or deleted. Goals, ideas, tasks and reminders can be linked to the chat where they were born. Chat replies offer actions to turn them into a goal, idea, task or artifact.
12. Models, providers, fallback and cost: under Configurações, Modelos, two pairs of dependent selects choose the chat and background providers and models. The Providers section adds, edits and deletes providers stored in `~/.pi/agent/models.json` (name, base URL, API type, key, and models in a structured editor: ID, name, fixed Text, Vision, Reasoning, context, max output and input, output, cache read and cache write costs in US$ per million tokens); the key never comes back to the interface, only the last four characters, extra model fields are editable as JSON and extras inside `cost` are preserved and shown in a note, and every change clears the model cache and restarts Pi. The effort selector (`off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, default `medium`) becomes `--thinking` in Pi, and the interface shows the selected model capabilities (text, vision and context). Under Custo, you set fallback models, price per million tokens and the daily cap in dollars. When the cap is hit, background memory, routines, goals and orchestration wait for the next day. Routes: `GET/POST /api/providers`, `GET/PATCH/DELETE /api/providers/:name`, `GET /api/models`, `GET /api/usage`, `POST /api/config`.
13. Permissions and sandbox: under Configurações, Permissões, you toggle background research and agent tools in chat (on by default) and set the byte limit and timeout per page. The browser and writes outside memory still go through approval, and private hosts and loopback are blocked in research. Route: `GET /api/permissions`.
14. Browser: `lib/browser.mjs` talks HTTP to the local relay `scripts\browser-relay.mjs`, configured in `browser.relayUrl` (default `http://127.0.0.1:19989`). The relay drives headless Edge or Chrome through CDP with no npm dependencies and only opens the browser on the first action that needs it. The profile lives in `data\browser-profile\<profile>`, so a login made once stays available on the next runs; `--visible`, `--port` and `--profile` (or `OPIN_BROWSER_EXE`) adjust execution. The contract covers `GET /health`, `GET /tabs`, `POST /open`, `POST /read`, `POST /click`, `POST /type` and `POST /submit`. With `--attach` the relay uses the already-open browser, and with `--browse-group` it delegates tab opening to the browse CLI, which applies the extension's group; without browse it falls back to plain CDP. Every open and submit goes through approval, and the client validates the URL with the same private host block as research.
The relay accepts `POST /takeover { enable: true, reason? }` to hand the browser over to a human: it relaunches the browser visible (same profile, reopening existing tabs when possible) and blocks `/open`, `/click`, `/type` and `/submit` with `423` until `enable:false`. `GET /takeover` reads the state; `/read` and `/tabs` keep working while the human is in control. The takeover ends with `POST /takeover { enable: false }` or by itself after 10 minutes of inactivity. In chat, the model can use the action `tomada { ativa: true|false, motivo? }` to hand the browser to the human for login or captcha (`ativa true`) or return it to the bot (`ativa false`).
15. Remote access: under Configurações, Remoto, a switch requires a token on every API route. The server keeps listening only on `127.0.0.1`. The token goes in the `X-OPIN-Token` header, `Authorization: Bearer` or the `token` query parameter. When enabled, the browser stores the token to keep working, and rotating it invalidates the previous one. To reach it from another device, use a tunnel or reverse proxy to `127.0.0.1:4780`. Routes: `POST /api/remote/rotate`, `POST /api/config`.
16. Artifacts and cards: notes, reports, code and multi-file mini sites (up to 40 files, 200 KB per file and 600 KB in total) can be created in the Artefatos view or by the chat itself, with fenced `artifact` blocks that the server extracts and links to the message. The view shows the list, a viewer with one tab per file, a mini site preview in an isolated `iframe` with scripts and no network, rendered Markdown, code with copy and download, and a create/edit form. Summaries, research, orchestration and briefs bring a card with lines and a Markdown artifact that opens in a new tab. Routes: `POST/GET /api/artifacts`, `GET/PATCH/DELETE /api/artifacts/:id` (`?format=json` returns the full artifact), `GET /api/artifacts/:id/file?path=&download=1` and the classic `GET /api/artifacts/:id` format (Markdown, sandboxed HTML or plain text).
17. Persona: under Configurações, Persona, you set name, language, tone and extra guidelines. The name becomes the page title and the chat system prompt. Route: `POST /api/config`.
18. Chat actions: the model changes the application itself through a `~~~opin` block with actions JSON, validated on the server. The block text never appears in the reply; instead the conversation shows an "Alterações aplicadas no OPIN BOT" card with each action, its result and the reason when it fails. The system prompt lists every action and the format; the closed list lives in `lib/chatActions.mjs`.
19. Activity: the Activity view lists what happened, in order, with model call summaries, daily cost and proactive interruptions. Route: `GET /api/activity`.
20. Appearance: under Configurações, Geral, the theme can be light, dark, system, midnight, ocean, forest, sand, paper or contrast, the accent comes from ten choices (blue, purple, violet, pink, orange, green, olive, white, red and cyan) and the bot look can be antena, foguete, olho, nucleo, coroa or brasa. Everything can be changed by the buttons or by asking in chat. The choice applies to every screen and is saved in `config.json` and the browser. The mascot blinks lightly and its antenna pulses while the bot works; new replies, view changes, drawer and feedback animate briefly. Users who prefer reduced motion get the interface without animation. The site ships `logo.svg` and `favicon.svg` as icons.
21. Notifications: the notification panel at the top of the chat keeps the history with an unread badge, mark all as read and clear. Notifications are created for delivered briefs, scheduled news refreshes, active-mode check-ins, pending approvals, delivered reminders and questions waiting for an answer. Routes: `GET /api/notifications`, `POST /api/notifications/read`, `POST /api/notifications/clear`.
22. Attachments and paste: attach files with the button, drag and drop or Ctrl+V (copied image or file). Each attachment goes to `POST /api/uploads` (up to 8 MiB), lives in `data/uploads/` and appears in the message; up to 8 attachments per message are passed to Pi with their real path. `GET /api/uploads/:id` serves the file.
23. Native agent: with `sandbox.tools` on (default), chat runs Pi with native tools to read and edit files on the PC, while memory, research, routines and orchestration use the background model without tools. Chat shows reasoning when the provider sends thinking blocks.
24. Automatic approvals and expiration: beyond the permanent rules, `approval.mode` can be set to `auto`, which runs the low-risk categories (add site, reminder and task) without asking and keeps browser and disk writes behind approval. `approval.away` disables the automatic mode when you are away. Pending approvals expire on their own when the absence goes past the `approval.unattendedExpireMs` cap (default 30 minutes).
25. Routine triggers: besides the schedule, a routine can fire on a file change (change-watch, with a minimum interval) or on an external webhook (`POST /api/webhooks/:id`, with an optional secret). A routine with a trigger does not run on the schedule.
26. Browser takeover: the bot hands the browser over to a human for login or captcha and takes control back afterwards. The chat action `tomada` and the `GET/POST /api/browser/takeover` routes do this; while the human is in control, the relay refuses the bot's actions. The relay starts by itself on the first click, with no manual command. The bot's window opens in an installed Chromium browser, with an instructions tab, and falls back to another Chromium when the preferred one is unavailable. Handing over and releasing both leave a message in chat. To have the bot use your already-open browser, start it with --remote-debugging-port=9222 and fill the address under Configurações, Permissões; empty opens the bot's own window. With the port open, local programs can control the browser. With browse installed and paired, enable "Agrupar as abas do bot com a extensão browse": the bot's tabs open in the extension's shared group, in the current window. The OPIN relay uses 19989 so it can coexist with browse on 19988.
27. Proactivity without repetition and ideas with approval: the active-mode check-in compares its content with the last one and skips when nothing changed, rotating the title and section order. Once a day at 09:10 the bot proposes two ideas from goals, tasks, news, memory and recent messages, stores them as new and runs nothing until you say pode fazer in chat. News ships with three default times: 08:00, 12:00 and 18:00.
28. Identity and memory, Muse style: SOUL.md and MEMORY.md live in the memory folder, carry an updated date and enter the prompt. The SOUL is editable from the Identity panel, with the note to tell the user when it changes. Memory gains Facts, Preferences, Commitments and Detail Files sections, each fact with its source and date, and the consolidator ignores passwords and tokens.
29. Permissions per connector and per web: under Configurações, Permissões, each family can be "ask for some actions" or "always ask", with counts of sites, tasks, routines, rules and pending approvals. The policy applies before auto mode and after explicit rules.
30. News with Amei: every item has the Amei button, which stores the signal in state and enters the agent context; the per-provider usage summary is at `GET /api/usage`.
31. Vault and data: under Configurações, Segurança, the secure storage encrypts credentials with Windows DPAPI, lists only name and masked user and never returns the secret through the API. The export at `GET /api/export` produces the JSON of state, memory, identity and config without the remote token and without the vault. The same panel shows the current device, and the per-provider usage summary appears in the Custo panel.

## Configuration

`config.json` (created with defaults on first run):

1. `server.host` is always `127.0.0.1`; `server.port` defaults to `4780`.
2. `model.chat` and `model.background` use `provider` and `model` from the Pi catalog.
3. `model.fallbacks` lists fallback models in attempt order; `model.prices` stores input and output price per million tokens per `provider/model`; `model.dailyCapUsd` is the optional daily cap, default `0` (disabled); `model.effort` accepts `off`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max` (default `medium`).
4. `persona.name`, `persona.language`, `persona.tone` and `persona.guidelines` build the system prompt.
5. `news.prompt`, `news.interests`, `news.sourceMode` (`auto` or `custom`), `news.times`, `news.enabled` and `news.limit` control the daily news collection; `news.at` is accepted as a single time and mirrors the first item of `news.times`.
6. `briefing.enabled` and `briefing.times` control the brief; `briefing.at` is accepted as a single time; `proactivity.level`, `proactivity.quietHours`, `proactivity.active`, `proactivity.intervalMinutes` and `proactivity.dailyCap` control interruption level, quiet hours, active mode, check-in interval and the brief cap. `briefing.enabled` and `proactivity.active` start on by default and only turn off with an explicit `false`.
7. `sandbox.researchEnabled`, `sandbox.tools`, `sandbox.maxFetchBytes` and `sandbox.timeoutMs` control background research and the chat tools.
8. `browser.profile` chooses the profile folder in `data\browser-profile`, `browser.relayUrl` points to the relay (default `http://127.0.0.1:19989`) and `browser.approveSubmit` controls the browser relay client.
9. `remote.enabled` and `remote.token` control the API token.
10. `memory.autoUpdate` toggles automatic memory review; `memory.shared` (default `true`) chooses whether memory is shared with Pi in `~/.pi/agent` or kept private in `data/memory`.
11. `ui.theme` accepts `claro`, `escuro`, `sistema`, `meia-noite`, `oceano`, `floresta`, `areia`, `papel` or `contraste`; `ui.accent` accepts `azul`, `roxo`, `violeta`, `rosa`, `laranja`, `verde`, `oliva`, `branco`, `vermelho` or `ciano`; `ui.mascot` accepts `antena`, `foguete`, `olho`, `nucleo`, `coroa` or `brasa`.
12. Providers and models live in `~/.pi/agent/models.json`; OPIN BOT reads and writes that file from the panel without ever returning the full key.

## Verification

~~~powershell
node --test test/features.test.mjs test/server.test.mjs test/news.test.mjs test/router.test.mjs test/research.test.mjs test/sse.test.mjs test/actions.test.mjs test/browser.test.mjs test/browser-takeover.test.mjs test/goals.test.mjs test/chatActions.test.mjs test/connectors.test.mjs test/mcp.test.mjs test/pi-emulator.test.mjs test/approvals.test.mjs test/routine-triggers.test.mjs test/profile-fence.test.mjs test/cookie-sync.test.mjs test/proactivity.test.mjs test/identity.test.mjs test/identity-route.test.mjs test/permissions-policy.test.mjs test/usage-summary.test.mjs test/vault.test.mjs test/vault-route.test.mjs test/news-like.test.mjs test/artifact-chat.test.mjs test/pagina-action.test.mjs test/navegador-action.test.mjs test/markdown.test.mjs test/chat-stop-btw.test.mjs
~~~

That is 204 fast tests, with no network and no provider. The real Pi test lives in `test/pi.test.mjs`, uses a real provider and takes about two minutes:

~~~powershell
node --test test/pi.test.mjs
~~~

The full suite is `node --test`, 208 tests when the provider is available.

## Structure

~~~text
.
├── server.mjs           HTTP daemon, REST routes, SSE, queues, scheduler, chat actions, auth and budget
├── config.json          created on first run, ignored by Git
├── data/                state, memory history, attachments and approvals, ignored by Git
├── runtime/             package only: portable Node and portable Pi, ignored by Git
├── OPIN BOT.exe         Windows launcher: starts server and relay hidden and opens the browser
├── lib/
│   ├── actions.mjs      action normalization, validation and policy
│   ├── browser.mjs      HTTP client for the browser relay
│   ├── chatActions.mjs  extraction and validation of the chat action block
│   ├── config.mjs       defaults, validation and remote token
│   ├── goals.mjs        goal loop in pure functions
│   ├── news.mjs         Google News, feeds, images and summaries
│   ├── pi.mjs           Pi RPC client
│   ├── providers.mjs    provider CRUD in Pi models.json
│   ├── research.mjs     background research
│   ├── router.mjs       model fallback and cost
│   ├── sandbox.mjs      research cap and URL validation
│   └── store.mjs        state in data/state.json and memory (Pi-shared or private)
├── public/              index.html, app.js, styles.css, logo.svg and favicon.svg, no build
├── scripts/
│   ├── launcher/        C# source for OPIN BOT.exe
│   ├── browser-relay.mjs  local browser relay (Edge or Chrome via CDP)
│   ├── build-launcher.ps1
│   ├── package-release.ps1
│   ├── install-start.ps1, uninstall-start.ps1
│   ├── install-watchdog.ps1, uninstall-watchdog.ps1
│   ├── setup.ps1
│   ├── start-hidden.vbs
│   └── watchdog.ps1
├── test/                node:test suites
└── package.json
~~~

## License

This repository has no license file. The code is public for reading and reference.

Created by Kelvin Oliveira.

[LinkedIn](https://www.linkedin.com/in/kelvin-oliveira-code) · [GitHub](https://github.com/KelvinOliveiraCode) · [X](https://x.com/KelvinOlidev) · kelvinrebelosw@gmail.com
