# Handoff do OPIN BOT

Estado em 27 de dezembro de 2026, para continuar o desenvolvimento em outra sessão.

## Localização

1. Repositório de trabalho: `C:\Users\Kelvin\opin-bot`
2. Cópia instalada em uso: `C:\Users\Kelvin\Desktop\OPIN BOT`
3. Repositório remoto: https://github.com/KelvinOliveiraCode/opin-bot
4. Branch: `main`
5. Últimos commits: `091e3db` (pacote do Windows com Node e Pi embutidos, relay de navegador no repositório e READMEs atualizados), `30d0f5d` (handoff com ações do chat, release e último commit), `ec49d13` (bot controla o próprio OPIN BOT pelo chat, aparência configurável, README e release do Windows), `84ff322` (handoff com watchdog e último commit), `5e096b0` (memória compartilhada com o Pi como opção e bot proativo e ativo por padrão), `0080a89` (artefatos completos com mini sites, promoção de memória e foco preso), `4746924` (notícias com imagem e resumo, provedores, anexos, notificações, effort e temas), `ce6ae4c` (READMEs sem limites conhecidos), `1040ada` (enriquecimento de página, modo ativo/ocioso e ferramentas no chat), `414e2f7` (handoff) e `6220cd3` (editor estruturado de modelos de provedor e preservação de campos extras)
6. Servidor em uso: `node server.mjs` na cópia do Desktop, porta `4780`, escutando em `127.0.0.1`
7. Memória do bot: `C:\Users\Kelvin\.pi\agent\memory.md` e `memorytemp.md` quando `memory.shared` está ligado (padrão), fora do repositório e compartilhada entre o repositório, a cópia do Desktop e o Pi; com `memory.shared` desligado, fica privada em `data\memory\` dentro de cada instalação
8. Dossiê local do perfil: `C:\Users\Kelvin\opin-bot\data\perfil-kelvin.md`, fora do Git

## Comandos

```powershell
# Preparar a máquina (confere Node 22 ou superior e Pi, gera config.json sem sobrescrever)
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1

# Rodar a partir do repositório
cd C:\Users\Kelvin\opin-bot
node server.mjs

# Rodar a cópia instalada
cd "$env:USERPROFILE\Desktop\OPIN BOT"
node server.mjs

# Suíte rápida, sem o teste real do Pi (138 testes)
node --test test/features.test.mjs test/server.test.mjs test/news.test.mjs test/router.test.mjs test/research.test.mjs test/sse.test.mjs test/actions.test.mjs test/browser.test.mjs test/goals.test.mjs test/chatActions.test.mjs

# Teste real do Pi, leva cerca de dois minutos e depende de rede e provider (4 testes)
node --test test/pi.test.mjs

# Suíte completa (142 testes com provider disponível)
node --test

# Início automático, watchdog e launcher
powershell -ExecutionPolicy Bypass -File scripts\install-start.ps1
powershell -ExecutionPolicy Bypass -File scripts\uninstall-start.ps1
powershell -ExecutionPolicy Bypass -File scripts\install-watchdog.ps1
powershell -ExecutionPolicy Bypass -File scripts\uninstall-watchdog.ps1
powershell -ExecutionPolicy Bypass -File scripts\build-launcher.ps1

# Empacotar a release do Windows em dist\OPIN-BOT-windows.zip
powershell -ExecutionPolicy Bypass -File scripts\package-release.ps1

# Relay do navegador (o launcher já sobe escondido quando falta)
node scripts\browser-relay.mjs            # headless em 127.0.0.1:19988, perfil main
node scripts\browser-relay.mjs --visible  # janela visível para depurar
node scripts\browser-relay.mjs --port 19990 --profile trabalho
```

O projeto não tem dependências npm. Requer Node 22 ou superior. O ambiente usado tem Node 24.13.0.

## O que foi entregue

1. Aprovações com regras permanentes e auditoria. Tipos `site.add`, `reminder.add`, `task.add`, `browser.open`, `browser.submit` e `file.write`. Rotas: `POST /api/approvals`, `POST /api/approvals/:id`, `GET/POST /api/rules`, `DELETE /api/rules/:id`, `GET /api/audit`.
2. Brief proativo diário com horário de silêncio e limite de interrupções. Rota: `POST /api/briefing/run`.
3. Memória com histórico de versões, busca, esquecer, restaurar e leitura bruta. Rotas: `GET /api/memory/search?q=`, `POST /api/memory/forget`, `POST /api/memory/restore/:id`, `GET /api/memory/raw/:which`.
4. Tarefas ligadas às conversas. Rotas: `POST/PATCH/DELETE /api/tasks`.
5. Curadoria de notícias e feeds RSS. Rotas: `POST/PATCH/DELETE /api/feeds`, `POST /api/news/item/:id` com `save` ou `hide`.
6. Sandbox e permissões. `lib/sandbox.mjs` ganhou o modelo de capabilities (browser, ferramentas, escrita em disco e hosts privados) sem quebrar o contrato legado. Rota: `GET /api/permissions`.
7. Pesquisa de fundo somente leitura. Rotas: `POST /api/research`, `DELETE /api/research/:id`.
8. Conversas paralelas com status, objetivo, próximo passo e especialista. Rota: `PATCH /api/conversations/:id`.
9. Painel de atividade. Rota: `GET /api/activity`.
10. Rotinas com horário e dias da semana. Rotas: `POST/PATCH/DELETE /api/routines`, `POST /api/routines/:id/run`.
11. Especialistas e orquestração. Rotas: `POST/PATCH/DELETE /api/experts`, `POST /api/orchestrate`.
12. Acesso remoto por token em todas as rotas de API. Rotas: `POST /api/remote/rotate`, `POST /api/config`.
13. Roteador, fallback de modelo e custo com teto diário. Rotas: `GET /api/usage`, `POST /api/config`.
14. Cartões e artefatos em markdown. Rotas: `POST/GET/DELETE /api/artifacts`, `GET /api/artifacts/:id`.
15. Persona configurável, que muda o system prompt e o título da página. Rota: `POST /api/config`.
16. Perguntas do bot ao usuário com opções e texto. Rotas: `POST /api/questions`, `POST /api/questions/:id/answer`, `POST /api/questions/:id/cancel`. A pergunta fica pendente no chat e na view até ser respondida, e a resposta entra no histórico.
17. Laço de metas em background. `lib/goals.mjs` monta o prompt, faz o parse fechado da ação (`task.add`, `reminder.add`, `research`, `browser.open`, `browser.submit`, `note`) e decide a tentativa do dia. O servidor valida, registra e manda a ação pelo caminho de aprovação, nunca direto. Resposta inválida não vira ação.
18. Cliente HTTP do relay de navegador em `lib/browser.mjs`, sem dependências, com contrato de health, tabs, open, read, click, type e submit. Abertura e envio passam por aprovação e pela mesma validação de URL da pesquisa.
19. Normalização, validação e política de ações em `lib/actions.mjs`, usado por aprovações e metas.
20. Raciocínio do modelo. `lib/pi.mjs` separa blocos de pensamento (`thinking`, `reasoning`, `redacted_thinking`) do texto normal e o chat exibe o raciocínio quando o provider manda.
21. Painel de trabalho no chat (Metas, Em andamento, Concluído e Atividade) com botão para abrir e fechar.
22. Portabilidade. `scripts/setup.ps1` confere Node e Pi, gera `config.json` só se não existir e mostra o próximo passo. `scripts/install-start.ps1` chama `scripts/start-hidden.vbs`, que resolve o node sozinho e grava o log em `data\server.log`. Watchdog em `scripts/watchdog.ps1`, registrado por `scripts/install-watchdog.ps1` como tarefa no logon e a cada 5 minutos, sem admin.
23. Memória do Muse aplicada em `~\.pi\agent\memory.md` (perfil consolidado, 3492 caracteres) e `memorytemp.md` com os marcadores padrão. Dossiê completo local em `data\perfil-kelvin.md`, fora do Git.
24. README.md reescrito e README.en.md criado no padrão dos outros projetos do Kelvin, sem caminhos da máquina.
25. Notícias com enriquecimento de página: resolução de links do Google News para a URL da publisher, resumo e imagem extraídos (og/twitter/description, og:image, primeiro parágrafo), com prazo e concorrência limitados. `lib/news.mjs` expõe `extractPageMeta`, `enrichNewsItems`, `resolveGoogleNewsLink`, `isGoogleNewsArticleUrl`.
26. Modo ativo/ocioso (proatividade): `proactivity.active` (padrão true, só desliga com `false` explícito), `briefing.enabled` (padrão true) e `proactivity.intervalMinutes` (padrão 30, clamp 1..1440), check-in periódico no agendador respeitando horário de silêncio, rota `POST /api/presence`, botão de alternar no cabeçalho do chat e campos no painel de Proatividade.
27. Ferramentas de agente nativo no chat por padrão: `sandbox.tools` = true (`clampConfig` usa `!== false`), `buildPersona(cfg, { tools })` adapta o system prompt, `/api/permissions` expõe `caps.tools.enabled`. Chat em segundo plano/ephemeral segue com `--no-tools`.
28. Provedores: `lib/providers.mjs` faz CRUD em `~/.pi/agent/models.json` (fonte de verdade do Pi). A chave nunca volta ao cliente, só `hasKey` e `apiKeyLast4`; cadastro exige nome válido, URL http/https, `api` conhecida e ao menos 1 modelo. Toda mudança limpa o cache de modelos e chama `resetPi()`. Rotas: `GET/POST /api/providers`, `GET/PATCH/DELETE /api/providers/:name` (400, 404, 409).
29. Editor estruturado de modelos no painel Provedores: uma linha por modelo com ID, nome, Texto fixo, Visão, Raciocínio, contexto, saída máxima e custos de entrada, saída, cache de leitura e cache de escrita (US$/1M), botões Adicionar/Remover modelo e validação de linhas vazias e números. `normalizeModel` preserva campos extras do modelo e de `cost`, descartando só `__proto__`, `prototype` e `constructor`; extras aparecem em nota na linha.
30. Anexos e colagem: `POST /api/uploads` aceita data URL ou base64 puro até 8 MiB, `GET /api/uploads/:id` devolve o arquivo, índice em `data/uploads/index.json`. `POST /api/chat` aceita `attachments` (até 8 ids), valida cada id, guarda na mensagem do usuário e injeta os caminhos reais no prompt do Pi. Interface suporta botão, arrastar e soltar e Ctrl+V.
31. Notificações: `store.notifications` (limite 100), evento SSE `notification`, rotas `GET /api/notifications`, `POST /api/notifications/read` e `POST /api/notifications/clear`. São criadas em brief, notícias agendadas, check-in de presença, aprovação pendente, lembrete entregue e pergunta aberta; o painel fica no topo do chat com badge de não lidas.
32. Múltiplos horários: `news.times` e `briefing.times` aceitam até 12 horários `HH:MM`; `news.at` e `briefing.at` continuam aceitos como horário único (compatibilidade no `clampConfig` e no POST `/api/config`). O agendador usa slot `${data}|${hora}` para disparar uma vez por horário.
33. Notícias: `news.sourceMode` alterna entre `auto` (Google News com fallback para feeds padrão) e `custom` (usa só os feeds RSS ativos cadastrados), padrão `auto`. Feeds G1 e Hacker News já vêm ativos. A coleta enriquece cada item com imagem e resumo da página de origem.
34. Especialistas: 12 padrão, incluindo Geral (`exp_geral`), que é o padrão da conversa e não pode ser excluído (DELETE retorna 400). Ao excluir um especialista em uso, a conversa volta para `exp_geral`.
35. Effort e capacidades: `model.effort` (`off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, padrão `medium`) vira `--thinking` no Pi e invalidar o effort reseta o Pi. A UI mostra as capacidades do modelo (texto, visão e contexto) e permite trocar o effort.
36. Temas e identidade visual: 9 temas (`claro`, `escuro`, `sistema`, `meia-noite`, `oceano`, `floresta`, `areia`, `papel`, `contraste`) e 10 acentos (inclui `vermelho` e `ciano`). `public/logo.svg` e `public/favicon.svg` são servidos como favicon e apple-touch-icon.
37. Testes em `test/features.test.mjs`: provedores (CRUD, máscara, cache, preservação de `maxTokens`, `reasoning`, custos e campos extras), anexos (upload, rejeição, caminho no prompt), notificações, agendador multi-slot, effort e `sourceMode`. Total rápido 128 e completo 132.
38. Artefatos completos com vários arquivos: `kind` em `nota`, `relatorio`, `codigo` e `site`; `files[]` com `{path, content}`, `entry`, `language` e `updatedAt`. Limites: 40 arquivos, 200 KB por arquivo, 600 KB no total, 100 artefatos. Caminhos validados por `cleanArtifactPath` (rejeita `..`, absolutos, unidade, caracteres proibidos e ponto/espaço no fim); duplicatas e o entry de site (precisa ser `.html`/`.htm`) são conferidos. `POST /api/artifacts`, `GET /api/artifacts/:id` (markdown para nota e relatório, HTML isento em sandbox para site, texto plano para código; `?format=json` devolve o artefato completo), `GET /api/artifacts/:id/file?path=&download=1`, `PATCH` e `DELETE /api/artifacts/:id`.
39. Mini sites na interface: nova view Artefatos no rail, com lista, visualizador por abas de arquivo, prévia de site em `iframe` isolado (`sandbox="allow-scripts"` e CSP sem rede) montada no cliente por `buildSiteDocument` (inlina CSS, JS, imagens e fontes locais em `srcdoc`), código com copiar e baixar, markdown renderizado, formulário de criação e edição com editor de arquivos por linha. O `buildPersona` ensina o bloco cercado `~~~artifact` ou ```artifact com cabeçalhos `title/kind/entry/language` e arquivos precedidos por `@@@ caminho`; `handleChat` extrai até 5 blocos, salva via `store.addArtifact`, remove o bloco do texto e vincula `artifactId` e `card` à mensagem.
40. Foco preso no login e no drawer, com retorno ao botão que abriu o drawer ao fechar ou sair com Escape. Metas mostram feedback ao criar, atualizar e excluir. Botão para promover a memória temporária à principal grava os dois textos e chama `POST /api/memory/promote`. Excluir conversa paralela apaga só as sessões Pi dela (`*_opin-bot-<convId>.jsonl`, até 3 níveis). A pesquisa lê sites cadastrados manualmente como fonte e item quando o termo casa. Provedores ganharam editor de campos extras do modelo em JSON (objeto, chaves reservadas barradas e validade conferida), mantendo a nota dos extras dentro de `cost`.
41. Memória compartilhada com o Pi como escolha do usuário: `memory.shared` (padrão true) em Configurações, Memória. Ligado, `memory.md` e `memorytemp.md` ficam em `~/.pi/agent`; desligado, ficam em `data/memory/` dentro do OPIN BOT. `Store.setMemoryDir` troca a pasta em execução e `applyMemorySharing` no `POST /api/config` alterna os caminhos; ao desligar, copia o conteúdo atual para a pasta privada se ela estiver vazia; ao religar, volta para a memória do Pi sem sobrescrever nem apagar a cópia privada. A view Memória indica o modo ativo e os caminhos reais. O bot passou a vir proativo e ativo por padrão (`proactivity.active` e `briefing.enabled` = true, ausentes ou `true` valem ligado, só `false` explícito desliga).
42. O bot controla o próprio OPIN BOT pelo chat: `lib/chatActions.mjs` extrai blocos cercados `~~~opin` (ou crase) com JSON `{"acoes":[...]}` e valida contra lista fechada (`tema`, `aparencia`, `nome`, `tom`, `idioma`, `orientacoes`, `aba`, `noticias`, `noticias_buscar`, `feed_adicionar`, `feed_remover`, `site_adicionar`, `site_remover`, `pesquisa`, `tarefa`, `meta`, `ideia`, `lembrete`, `rotina`, `memoria`, `memoria_compartilhada`, `proatividade`, `briefing`), no máximo 12 por bloco. O servidor (`applyChatActions`) aplica no config e no store, remove o bloco do texto, grava `chatActions` na mensagem (até 20 itens) e transmite o cartão de confirmação; ação inválida aparece como falha e não altera nada. `buildPersona` recebe `CHAT_ACTIONS_GUIDE` com o formato e a ordem de executar na hora.
43. Aparência do bot e interface mais guiada: `ui.mascot` (`antena`, `foguete`, `olho`, `nucleo`, `coroa`, `brasa`) em `lib/config.mjs` e no seletor de Configurações, Geral; o mascote do rail e do chat muda de forma e o título da página segue o nome do bot. Chips de pedidos rápidos no chat vazio (enviam mensagens prontas), painel "Tudo pelo chat" em Configurações, evento SSE `ui_command` para abrir aba pedida pelo chat e cartão de ações na conversa.
44. README.md e README.en.md reescritos com tabela de diferenciais contra chats agênticos em nuvem e agentes só de terminal, seção de download do Windows, tabela de ações do chat e lista atualizada de recursos e configuração. `scripts/package-release.ps1` recompila o `OPIN BOT.exe` e monta `dist/OPIN-BOT-windows.zip` plano (fora `.git`, `data/`, `config.json`, `test/`), publicado no GitHub Releases (`v1.0.0`).
45. Testes em `test/chatActions.test.mjs` (8 testes): extração de bloco com til e crase, objeto único, bloco inválido, passthrough, limite de 12 e descarte de item sem ação, dias de rotina com número e nome acentuado, integração completa no chat (config, persona, store, cartão) e falha de ação desconhecida ou tema inválido. Total rápido 138 e completo 142.
46. Pacote do Windows autossuficiente: `scripts/package-release.ps1` embute Node portátil em `runtime\node\node.exe` e Pi portátil em `runtime\pi` (`dist\bundle\cli.js`, `dist`, `node_modules` e `package.json`; fora `docs`, `examples`, `schemas` e `CHANGELOG.md`). O stage é conferido contra `OPIN BOT.exe`, `server.mjs`, `lib\pi.mjs`, `scripts\browser-relay.mjs`, `runtime\node\node.exe`, `runtime\pi\dist\bundle\cli.js` e `runtime\pi\package.json`, e o zip usa `%WINDIR%\System32\tar.exe -a -c -f` (bsdtar) com `Compress-Archive` como reserva. `runtime/` entrou no `.gitignore`.
47. Runtimes preferenciais: `lib/pi.mjs` procura `PI_BIN`, depois `runtime/pi/dist/bundle/cli.js` (Pacote), depois o Pi global em `%APPDATA%\npm` e o shim `pi.cmd`. O launcher (`FindNode`), `start-hidden.vbs`, `setup.ps1` e `watchdog.ps1` preferem `runtime\node\node.exe` e depois Node do PATH ou Program Files; o `OPIN BOT.exe` foi recompilado.
48. Relay de navegador no repositório: `scripts/browser-relay.mjs`, Node 22+, zero dependências npm, HTTP em `127.0.0.1` no contrato de `lib/browser.mjs` (`/health`, `/tabs`, `/open`, `/read`, `/click`, `/type`, `/submit`). Navegador Edge/Chrome em CDP com WebSocket global, lançado na primeira ação que precisa dele, perfil em `data\browser-profile\<profile>` descoberto por `DevToolsActivePort`, `--remote-allow-origins=*`, `Target.createTarget`, `Runtime.evaluate`, corpo de 256 KB, `Content-Type` obrigatório, URL só http/https, seletor até 500, texto até 20000, erros em JSON `{error}` e opções `--port`, `--visible`, `--profile` e env `OPIN_RELAY_PORT`, `OPIN_RELAY_VISIBLE`, `OPIN_RELAY_PROFILE`, `OPIN_BROWSER_EXE`. Sem Edge/Chrome, responde erro explícito e o resto do OPIN BOT segue.
49. Launcher inicia o relay: `EnsureRelay` lê `browser.relayUrl` do `config.json` (padrão `http://127.0.0.1:19988`, só loopback), checa `/health` e sobe `node scripts\browser-relay.mjs --port <porta>` escondido quando falta; falha do relay nunca bloqueia a interface.

## Arquitetura

1. `server.mjs`: daemon HTTP, rotas REST, SSE em `/api/events`, filas de chat, memória, pesquisa, rotina, metas e orquestração, agendador, autenticação remota, orçamento e execução de ações aprovadas.
2. `lib/config.mjs`: padrões, validação, gravação e geração de token remoto.
3. `lib/store.mjs`: estado em `data\state.json`, todas as coleções (incluindo perguntas), histórico de memória e leitura e escrita de `memory.md` e `memorytemp.md` em `~\.pi\agent` (compartilhada) ou em `data\memory` (privada), com troca de pasta por `setMemoryDir`.
4. `lib/pi.mjs`: cliente RPC do Pi por subprocesso, streaming de texto e raciocínio, sessão por conversa, uso de tokens e catálogo de modelos.
5. `lib/router.mjs`: tentativas de modelo, cálculo de custo e decisão de orçamento.
6. `lib/sandbox.mjs`: teto duro da pesquisa, capabilities de execução e validação de URL.
7. `lib/research.mjs`: montagem do resumo e execução da pesquisa.
8. `lib/news.mjs`: Google News, feeds curados, deduplicação e descarte de URL que não seja http ou https.
9. `lib/actions.mjs`: normalização, validação e política das ações aprovadas.
10. `lib/browser.mjs`: cliente HTTP do relay de navegador.
11. `lib/goals.mjs`: prompt, parse e decisão do laço de metas.
12. `lib/providers.mjs`: CRUD de provedores e modelos em `models.json` do Pi, com chave mascarada.
13. `public/`: interface sem build, com `index.html`, `app.js`, `styles.css`, `logo.svg` e `favicon.svg`.
14. `scripts/`: launcher, relay do navegador (`browser-relay.mjs`), setup, início automático, watchdog e build do `OPIN BOT.exe`.
15. `runtime/`: só no pacote do Windows, Node portátil em `runtime\node` e Pi portátil em `runtime\pi`; fora do Git.
16. `test/`: 138 testes rápidos e 4 testes reais do Pi.

## Decisões desta rodada

1. Teto diário de custo ficou opcional e desligado por padrão (`model.dailyCapUsd` = 0 em `lib/config.mjs`). Para ligar, basta preencher um valor > 0 em Configurações, Custo, ou no `config.json`.
2. Watchdog registrado na cópia do Desktop como tarefa agendada "OPINBOT Watchdog": roda no logon e a cada 5 minutos, checa `GET http://127.0.0.1:4780/api/state` e, se não responder 200, sobe `node server.mjs` escondido com o diretório da cópia do Desktop. Grava tentativas em `data\watchdog.log`, não duplica instância e não precisa de admin. Remover com `scripts\uninstall-watchdog.ps1`.
3. O evento SSE `state` agora leva a pesquisa leve (só contagens de fontes e itens), não os trechos de página. `GET /api/state` continua com a pesquisa completa.
4. `models.json` do Pi é a fonte de verdade dos provedores; o OPIN BOT só lê e grava esse arquivo. `apiKey` nunca volta em respostas: só `hasKey` e `apiKeyLast4`. `PATCH` só troca a chave se `apiKey` vier string não vazia; `clearKey: true` remove.
5. Anexos ficam em `data/uploads/` com metadados em `data/uploads/index.json`; o chat só aceita ids existentes e grava os anexos na mensagem do usuário. O prompt recebe os caminhos absolutos para o Pi abrir com as ferramentas nativas.
6. Compatibilidade de horários: corpo antigo com `news.at` ou `briefing.at` sem `times` vira lista de um item; `clampConfig` deriva `times` do `at` quando `times` está ausente. O `at` passa a refletir o primeiro horário da lista ordenada.
7. Notificações são geradas pelo servidor em eventos agendados e de fluxo (pergunta, aprovação, brief, notícias, presença, lembrete). Check-in manual (`POST /api/presence/run`) e brief manual não disparam aviso de silêncio; o brief manual ainda registra notificação `brief` por ser entrega explícita.
8. O rótulo Ativo/Ocioso do modo presença continua visível no mobile; a topbar compacta ícones, chip de modelo e status em telas até 719 px em vez de esconder o texto.
9. O cadastro de modelos do provedor deixou de ser textarea `id | nome | capacidades | contexto` e virou editor estruturado em linhas; campos extras do `models.json` (inclusive extras dentro de `cost`) são preservados e mostrados em nota, sem editor dedicado para eles.
10. `[hidden] { display: none !important; }` no CSS global corrigiu elementos com display próprio que ignoravam o atributo `hidden`, como o checkbox de remover chave e o painel de notificações.
11. Artefatos de vários arquivos guardam `files[]` no estado e `content` legado é aceito nos endpoints antigos. Site abre em `iframe` sandboxed via `srcdoc` sem rede; o `GET` direto do site recebe CSP com sandbox. `PATCH` de artefato `kind=site` exige entry HTML. O formulário da UI só troca o caminho padrão quando a linha ainda está no padrão do tipo anterior.
12. Excluir conversa paralela apaga os arquivos de sessão do Pi daquela conversa (`*_opin-bot-<convId>.jsonl`) até 3 níveis abaixo de `~/.pi/agent/sessions`; a principal não pode ser excluída pela rota.
13. A pesquisa agora inclui os sites cadastrados manualmente em `sites` na coleta de fontes e itens, além das notícias.
14. Extras de modelo em provedores: campos extras de topo são editados em textarea JSON por modelo; extras dentro de `cost` não têm editor e continuam preservados, exibidos em nota. Chaves reservadas e `__proto__`/`prototype`/`constructor` são recusadas com mensagem própria.
15. Compartilhamento da memória: `memory.shared` vem ligado por padrão para manter o comportamento com o Pi. Desligar copia o conteúdo atual para `data/memory` se a pasta privada estiver vazia, sem modificar `~/.pi/agent`; religar usa a memória do Pi como está e preserva a cópia privada. Proatividade e brief passaram a vir ligados por padrão; `false` explícito continua desligando, inclusive nos `config.json` existentes.
16. Node e Pi viajam dentro do zip em `runtime\`, fora do Git; o clone do repositório continua usando Node e Pi da máquina. O login do provider continua em `~/.pi/agent`, que não dá para embutir no pacote.
17. O relay do navegador só é iniciado pelo launcher ou à mão; o servidor HTTP não o sobe sozinho. A porta e o perfil do relay vêm de `browser.relayUrl` em `config.json` (e de `browser.profile` para o perfil quando `--profile` não é passado). O primeiro uso de `/open` abre o navegador; sem Edge/Chrome instalado, o relay devolve 503 com mensagem clara.
18. As releases `v1.0.0` (zip mínimo, sem runtime) e `v1.0.1` (zip com Node e Pi embutidos e relay no repositório) coexistem; o asset de ambas é `OPIN-BOT-windows.zip` e `releases/latest` aponta para a `v1.0.1`.

## Estado de verificação

1. Suíte rápida: 138 testes, 138 passando, 0 falhando (sem o teste real do Pi).
2. Suíte completa `node --test`: 142 testes, 142 passando, 0 falhando, cerca de 133 s (rodada de 27/12/2026; os testes rápidos rodaram de novo em 27/12/2026 com 138 passando).
3. Teste real do Pi: 4 testes, passando na última rodada completa.
4. Sintaxe de `server.mjs` e `public/app.js` conferida com `node --check`.
5. Interface validada com navegador real em 27/12/2026, servidor temporário na porta 4799 com `models.json` falso e dados falsos: view Artefatos em desktop e 400x820 (mini site com iframe sandboxed e script executando, abas de arquivo, markdown, código, criação com validação, edição via PATCH, exclusão com confirmação, download e cópia), feedbacks de metas (criar, +10 e excluir), promoção de memória temporária, extras JSON de modelo (inválido blocked e válido gravado preservando `cost.extraCost`), foco preso no login e no drawer e retorno de foco ao botão ao fechar com Escape.
6. Compartilhamento de memória e padrões proativos validados em 27/12/2026 no servidor temporário 4799: `memory.shared` marcado por padrão; desmarcar e salvar copiou `memory.md`/`memorytemp.md` para `data/memory`, mudou os caminhos do estado e da view Memória e manteve `~/.pi/agent` intacto; edição pela view gravou só na pasta privada; remarcar voltou aos caminhos do Pi sem apagar a cópia privada; checklist de Proatividade mostrou brief e modo ativo ligados por padrão e o botão do cabeçalho já apareceu como ativo.
7. O servidor da cópia do Desktop foi sincronizado e reiniciado e responde em `http://127.0.0.1:4780`.
8. A tarefa "OPINBOT Watchdog" da cópia do Desktop estava apontando para `scripts\watchdog-hidden.vbs` (arquivo inexistente) e mostrava o erro do Windows Script Host a cada execução; foi reregistrada com `scripts\install-watchdog.ps1` (ação `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "...\scripts\watchdog.ps1"`), executada à mão com `LastTaskResult` 0 e o servidor seguiu respondendo 200 em 4780.
9. Ações do chat e nova interface validadas em 27/12/2026 com navegador real (`agent-browser`) em servidor temporário na porta 4798 com Pi falso: chip de pedido rápido enviou mensagem, o modelo respondeu com bloco `~~~opin`, o tema foi para claro, o acento para verde, o nome para Zeca (título `Zeca · OPIN BOT`), o mascote para foguete e o cartão "Alterações aplicadas no OPIN BOT" listou Tema atualizado, Aparência atualizada e Nome atualizado. Em Configurações, Geral, o seletor de aparência mostrou os seis mascotes, Foguete marcado após o chat e o clique em Núcleo aplicou e gravou `ui.mascot` no estado.
10. `scripts/package-release.ps1` recompilou `OPIN BOT.exe` e gerou `dist/OPIN-BOT-windows.zip` (174 KB) com `OPIN BOT.exe` e `server.mjs` na raiz, sem `data/`, `config.json` nem `.git`; o zip foi extraído, configurado na porta 4795 e o servidor extraído respondeu 200 em `/api/state` e `/` com o seletor de aparência e os chips no app.

11. Relay do navegador validado em 27/12/2026 com Edge real em `scripts\browser-relay.mjs` (porta 19991, perfil `relaytest`, removido depois): 14 verificações passando, incluindo `/health`, `/tabs` vazio antes do navegador, `/open`, listagem da aba, `/read`, `/type` + `/submit` pelo formulário e pelo botão, `/click` em link navegando, seletor inexistente e aba inexistente com erro claro, URL `file://` rejeitada com 400 e leitura de `https://example.com`; nenhum processo ou perfil sobrou.
12. Launcher recompilado e testado por reflexão em 27/12/2026 sobre o stage extraído: `FindNode` devolveu `runtime\node\node.exe` do stage, `ReadRelayUrl` devolveu `http://127.0.0.1:19993` e `EnsureRelay` subiu o relay, respondendo 200 em `/health` (processo encerrado depois).
13. Pacote extraído (`tar.exe -xf`, 14,9 s) com `runtime\node\node.exe` v24.13.0, Pi embutido `--version` 1.11.0, `defaultPiCommand()` resolvendo para `runtime\node\node.exe` + `runtime\pi\dist\bundle\cli.js` do stage e servidor subido com o Node embutido respondendo 200 em `/api/state`, `/` e `/api/permissions` na porta 4795.
14. Teste real do Pi com o runtime embutido: `runtime\node\node.exe --test test\pi.test.mjs` com `PI_BIN` no `cli.js` do stage, 4 testes passando, 0 falhando, cerca de 131 s, exit 0.
15. Suíte rápida rodada de novo em 27/12/2026: 138 passando, 0 falhando; `node --check` ok em `server.mjs`, `lib\pi.mjs` e `scripts\browser-relay.mjs`; `build-launcher.ps1` exit 0 e os `.ps1` alterados com parse ok.
16. `scripts\package-release.ps1` passou a usar bsdtar (`%WINDIR%\System32\tar.exe -a -c -f`), que gerou o zip em cerca de 154 s contra 448 s do `Compress-Archive`; o zip do pacote ficou com 65.172.733 bytes, 16.113 entradas, 199,6 MB descompactados, com os arquivos obrigatórios e zero entradas proibidas. O pacote final com os READMEs novos foi gerado de novo e conferido antes da release `v1.0.1`.

## O que falta

1. Gmail, redes sociais, Telegram e compras não estão conectados: faltam credenciais.
2. Pendências do Muse (publicação dos textos do Evolith e acompanhamentos pessoais) não foram tocadas; ficam a critério do usuário.
3. Extras dentro de `cost` em provedores são preservados e exibidos em nota, mas não têm editor dedicado; só os extras de topo do modelo são editáveis em JSON.
4. Excluir uma conversa paralela apaga as sessões Pi daquela conversa até 3 níveis abaixo de `~/.pi/agent/sessions`; sessões fora dessa profundidade não são alcançadas.
5. O login do provider Pi continua em `~/.pi/agent` e não vai dentro do zip; quem baixar o pacote precisa autenticar ao menos um provider no Pi uma vez.
6. O relay do navegador depende de Edge ou Chrome instalados; sem nenhum dos dois, as ações de navegador falham com erro explícito e o resto do OPIN BOT funciona.

## Armadilhas

1. Não copie `data` nem `config.json` do repositório para a cópia do Desktop. Eles guardam o estado e a configuração reais do usuário.
2. Ao sincronizar, use robocopy excluindo `.git` e `data`, e preserve `config.json`.
3. O token remoto fica em `config.json` e no `localStorage` do navegador. Não imprima o token em logs nem em respostas.
4. Com acesso remoto ativo, todas as rotas `/api` exigem o token, inclusive as do próprio navegador. Os estáticos não exigem.
5. O teste `test/pi.test.mjs` usa provider real e pode falhar se a rede ou a chave estiverem indisponíveis. Ele não deve ser tratado como teste rápido.
6. A porta padrão é `4780`. Se estiver em uso, o servidor falha com `EADDRINUSE` e pede para fechar a outra instância ou trocar a porta.
7. Não use a busca web paga do OpenCode. As rotas de pesquisa desta máquina são as skills locais.
8. O padrão de texto do projeto é português do Brasil, sem emoji e sem travessão, meia risca ou hífen como pontuação decorativa. A interface segue as regras anti-slop, com no máximo duas cores, três tons, quatro tamanhos de tipo e movimento com `prefers-reduced-motion`.
9. Com `memory.shared` ligado (padrão), `memory.md` e `memorytemp.md` ficam em `C:\Users\Kelvin\.pi\agent`, fora do repositório, e são compartilhados entre o repositório, a cópia do Desktop e o Pi. Com `memory.shared` desligado, ficam em `data\memory\` de cada instalação, fora do Git. O perfil pessoal não vai para o GitHub.
10. A tarefa do watchdog deve ser registrada por `scripts\install-watchdog.ps1`; ela aponta para `scripts\watchdog.ps1` via `powershell.exe`. Não aponte a tarefa para `watchdog-hidden.vbs`, que não existe no projeto e faz o Windows Script Host mostrar erro a cada 5 minutos.
11. A release publicada precisa usar o asset `OPIN-BOT-windows.zip` em `https://github.com/KelvinOliveiraCode/opin-bot/releases/latest`; é o nome que os READMEs linkam.
12. O modelo só altera o OPIN BOT pelo bloco `~~~opin`; nada fora da lista fechada de `lib/chatActions.mjs` é aceito. Ao adicionar ação nova, atualize `CHAT_ACTION_NAMES`, `CHAT_ACTIONS_GUIDE` e `applyChatActions` juntos.
13. `runtime/` é só do pacote do Windows e fica fora do Git; nunca versione Node ou Pi em `runtime\`. O `package-release.ps1` escolhe `OPIN_NODE_EXE`/`OPIN_PI_DIR`, depois `runtime\` do repositório, depois Node em Program Files e Pi em `%APPDATA%\npm`. No clone, rode a suíte com o Node do sistema; no pacote extraído, com `runtime\node\node.exe`.
14. A porta do relay vem de `browser.relayUrl` em `config.json` e o perfil de `browser.profile`; testes do relay usam porta alternativa (19991, 19993) e perfil descartável para não colidir com o relay real em 19988 nem sujar `data\browser-profile\main`. O relay só abre o navegador no primeiro `/open`; encerrar o relay com `taskkill /T` mata o Edge filho.
15. O zip da release leva `config.json` fora e `runtime/` dentro; não copie `runtime/` do pacote de volta para o repositório (já está no `.gitignore`). Ao sincronizar o Desktop, exclua `.git`, `data` e `dist` e preserve `config.json`, sem copiar `runtime/` da máquina de desenvolvimento.
16. A porta 4780 é do servidor do Desktop; os testes do pacote extraído usaram a porta 4795 em `config.json` temporário, depois removido.
