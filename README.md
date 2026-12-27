# OPIN BOT, assistente pessoal local

[English](README.en.md) · **Português do Brasil**

Daemon local com interface web própria que usa o Pi Coding Agent como motor de raciocínio. Tem conversa principal e conversas paralelas, memória em arquivos, aprovações com regras, metas que avançam sozinhas com limites, perguntas ao usuário, pesquisa de fundo, rotinas, especialistas, notícias diárias com imagens e resumo, notificações, anexos e colagem de arquivos, cadastro de provedores, tarefas, ideias e um registro dos sites que o bot usa. O Pi no terminal continua sendo o agente de código; o OPIN BOT é a camada em volta.

Código: https://github.com/KelvinOliveiraCode/opin-bot

Estado atual, decisões e o que falta ficam em `HANDOFF.md`.

## Acesse

Requisitos: Windows 10 ou 11, Node 22 ou superior e o Pi Coding Agent instalado com pelo menos um provider configurado. O OPIN BOT não tem dependências npm.

~~~powershell
git clone https://github.com/KelvinOliveiraCode/opin-bot.git
cd opin-bot
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
node server.mjs
# http://127.0.0.1:4780
~~~

O `setup.ps1` confere Node e Pi, gera `config.json` com os padrões na primeira vez e não mexe no arquivo depois. Sem `config.json`, o próprio servidor cria o arquivo com os padrões de `lib/config.mjs`. Com a interface aberta, escolha provider e modelo do chat e do fundo em Configurações, Modelos. A autenticação do provider fica no Pi, fora desta pasta.

Na pasta do projeto, `OPIN BOT.exe` verifica se o servidor está no ar, inicia o Node escondido quando precisa e abre o endereço no navegador padrão. Funciona na pasta do projeto ou no Desktop, desde que encontre `server.mjs` por perto.

~~~powershell
powershell -ExecutionPolicy Bypass -File scripts\install-start.ps1       # inicia escondido no logon
powershell -ExecutionPolicy Bypass -File scripts\uninstall-start.ps1    # remove o início automático
powershell -ExecutionPolicy Bypass -File scripts\install-watchdog.ps1   # tarefa que confere o servidor a cada 5 minutos e sobe de novo se ele cair
powershell -ExecutionPolicy Bypass -File scripts\uninstall-watchdog.ps1 # remove a tarefa
powershell -ExecutionPolicy Bypass -File scripts\build-launcher.ps1     # recompila OPIN BOT.exe
~~~

A porta padrão é 4780 em `127.0.0.1` e muda em `config.json`.

## O que tem dentro

| Módulo | Responsabilidade |
| --- | --- |
| `server.mjs` | daemon HTTP em 127.0.0.1, rotas REST, SSE em `/api/events`, filas de chat, memória, pesquisa, rotina, orquestração e metas, agendador, autenticação remota, notificações, anexos e provedores |
| `lib/config.mjs` | padrões, validação, gravação e geração de token remoto |
| `lib/store.mjs` | estado em `data\state.json`, anexos, notificações e leitura e escrita de `memory.md` e `memorytemp.md` em `~\.pi\agent` (compartilhados com o Pi) ou em `data\memory` (privados do bot) |
| `lib/pi.mjs` | cliente RPC do Pi por subprocesso, streaming, sessão por conversa, uso de tokens e catálogo de modelos |
| `lib/router.mjs` | tentativas de modelo, cálculo de custo e decisão de orçamento |
| `lib/sandbox.mjs` | teto duro da pesquisa e validação de URL |
| `lib/research.mjs` | pesquisa de fundo somente leitura com resumo em artefato |
| `lib/news.mjs` | Google News RSS, feeds curados, enriquecimento com imagem e resumo, deduplicação e descarte de URL que não seja http ou https |
| `lib/providers.mjs` | CRUD de provedores e modelos em `~/.pi/agent/models.json`, com chave mascarada |
| `lib/browser.mjs` | cliente HTTP do relay de navegador local, sem dependências |
| `lib/actions.mjs` | normalização, validação e política das ações que passam por aprovação |
| `lib/goals.mjs` | prompt, parse e decisão do laço de metas, em funções puras |
| `public/` | interface sem build, sem dependências, com `logo.svg` e `favicon.svg` |
| `scripts/` | launcher, início automático, watchdog, setup e build do `OPIN BOT.exe` |
| `test/` | testes de unidade, API, agendador, SSE, sites, memória, aprovações, feeds, pesquisa, rotinas, especialistas, custo, persona, acesso remoto, artefatos, ações, navegador, metas, provedores, anexos, notificações, esforço e RPC real do Pi |

## Comportamento

1. Conversas: a principal é a sessão `opin-bot-main`. O botão no topo do chat abre o drawer com a principal, as paralelas, busca e o botão de criar uma nova. Cada paralela tem histórico próprio, sessão própria do Pi (`opin-bot-<id>`) e título gerado pela primeira mensagem. O painel de detalhes guarda status (ociosa, em andamento, aguardando você, concluída), objetivo, próximo passo e especialista ativo. O status também aparece no drawer, e o bot marca sozinho "em andamento" e "aguardando você" durante o trabalho.
2. Aprovações: ações externas propostas pelo bot entram como pendentes. Os tipos são `site.add`, `reminder.add`, `task.add`, `browser.open`, `browser.submit` e `file.write`. A view Aprovações permite aprovar ou negar, com a opção de lembrar a decisão como regra permanente por tipo e padrão. Regras aprovam ou negam sozinhas as próximas ações iguais, e toda decisão fica na auditoria. Rotas: `POST /api/approvals`, `POST /api/approvals/:id`, `GET/POST /api/rules`, `DELETE /api/rules/:id` e `GET /api/audit`.
3. Metas: além do progresso, conclusão, arquivamento e exclusão, cada meta pode rodar um ciclo em background parecido com uma rotina. O modelo recebe a meta, propõe uma ação no formato fechado (`task.add`, `reminder.add`, `research`, `browser.open`, `browser.submit` ou `note`), o servidor valida a resposta, registra a tentativa do dia e manda a ação pelo caminho de aprovação, nunca direto. Resposta inválida não vira ação. Rotas: `POST /api/goals`, `PATCH/DELETE /api/goals/:id`.
4. Perguntas: o bot pode abrir uma pergunta com opções e texto ao usuário. A pergunta fica pendente no chat e na view até ser respondida ou cancelada, e a resposta entra no histórico da conversa. Rotas: `POST /api/questions`, `POST /api/questions/:id/answer`, `POST /api/questions/:id/cancel`.
5. Memória: depois de cada resposta, o modelo de fundo (`model.background`) revisa `memory.md` e `memorytemp.md`, preservando os marcadores, e grava o resultado. A tela de Memória permite editar os dois textos à mão, buscar por termo no conteúdo atual e no histórico, esquecer um termo, restaurar uma versão, ver as últimas revisões e promover a memória temporária para a principal. Também mostra o caminho dos arquivos e abre o conteúdo bruto em nova aba. Em Configurações, Memória, o interruptor `memory.shared` escolhe se os arquivos ficam em `~/.pi/agent` (compartilhados com o Pi, padrão) ou em `data/memory` (privados do OPIN BOT); ao desligar, o conteúdo atual é copiado para a pasta privada e as revisões seguintes não vão para o Pi. Rotas: `GET /api/memory/search?q=`, `POST /api/memory/forget`, `POST /api/memory/restore/:id`, `POST /api/memory/promote`, `GET /api/memory/raw/:which`.
6. Notícias e feeds: a view Notícias busca pelo prompt configurado e mostra cada item com imagem e resumo extraídos da página de origem, e permite salvar ou dispensar. Em `news.sourceMode`, `auto` usa Google News com fallback para os feeds padrão e `custom` usa só os feeds RSS ativos cadastrados. Feeds podem ser cadastrados, ligados, desligados e excluídos; G1 e Hacker News já vêm ativos. Horários múltiplos ficam em `news.times`. Rotas: `POST/PATCH/DELETE /api/feeds`, `POST /api/news/item/:id` com `save` ou `hide`, `POST /api/news/refresh`.
7. Pesquisa de fundo: a view Pesquisa dispara uma consulta somente leitura, que consulta as mesmas fontes das notícias e os sites cadastrados manualmente, lê trechos de páginas públicas e entrega um relatório na conversa principal, com card e artefato em markdown. Se uma fonte ainda não estiver cadastrada em Sites, o bot propõe a inclusão como aprovação. Rotas: `POST /api/research`, `DELETE /api/research/:id`.
8. Brief, proatividade e modo ativo: o brief reúne notícias, metas, tarefas abertas e lembretes e é entregue no chat nos horários de `briefing.times`, respeitando o horário de silêncio e o limite de interrupções por dia. O brief (`briefing.enabled`) e o modo ativo (`proactivity.active`) vêm ligados por padrão. O botão de relógio no topo do chat alterna o modo ativo: quando ligado, o agendador faz check-ins periódicos a cada `proactivity.intervalMinutes`, sem aviso durante o silêncio. Os controles, o botão "Entregar brief agora" e o "Testar agora" do check-in ficam em Configurações, Proatividade. Rotas: `POST /api/briefing/run`, `POST /api/presence`, `POST /api/presence/run`.
9. Rotinas: cada rotina tem título, instrução, horário e dias da semana. O agendador executa com o modelo de fundo uma vez por dia no horário, entrega o resumo no chat e permite execução sob demanda. Rotas: `POST/PATCH/DELETE /api/routines` e `POST /api/routines/:id/run`.
10. Especialistas: 12 especialistas padrão, incluindo o Geral (`exp_geral`), que é o padrão de toda conversa e não pode ser excluído, além de Pesquisador, Programador, Redator, Revisor, Planejador, Analista de dados, Professor, Tradutor, Criativo, Conselheiro e Debugger. O especialista escolhido nos detalhes da conversa soma as instruções dele à persona; excluir um especialista em uso devolve a conversa para o Geral. O botão "Orquestrar especialistas" pede a vários especialistas e junta as respostas em um card com artefato. Rotas: `POST/PATCH/DELETE /api/experts` e `POST /api/orchestrate`.
11. Tarefas, metas e ideias: metas aceitam progresso, conclusão, arquivamento e exclusão; ideias podem ser aceitas ou dispensadas; tarefas têm concluir e excluir. Metas, ideias, tarefas e lembretes podem ficar ligados à conversa em que nasceram. Respostas do chat têm ações para virar meta, ideia, tarefa ou artefato.
12. Modelos, provedores, fallback e custo: em Configurações, Modelos, dois pares de selects dependentes escolhem provider e modelo do chat e do fundo. A seção Provedores faz o cadastro, edição e exclusão de provedores gravados em `~/.pi/agent/models.json` (nome, URL base, tipo de API, chave e modelos em editor estruturado: ID, nome, Texto fixo, Visão, Raciocínio, contexto, saída máxima e custos de entrada, saída, cache de leitura e cache de escrita em US$ por milhão de tokens); a chave nunca volta para a interface, só os quatro últimos caracteres, campos extras do modelo são editáveis em JSON e os extras dentro de `cost` são preservados e exibidos em nota, e toda alteração limpa o cache de modelos e reinicia o Pi. O seletor de effort (`off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, padrão `medium`) vira `--thinking` no Pi e a interface mostra as capacidades do modelo escolhido (texto, visão e contexto). Em Custo, você define modelos de reserva, preços por milhão de tokens e o teto diário em dólares. Quando o teto estoura, a memória de fundo, as rotinas, as metas e a orquestração ficam para o dia seguinte. Rotas: `GET/POST /api/providers`, `GET/PATCH/DELETE /api/providers/:name`, `GET /api/models`, `GET /api/usage` e `POST /api/config`.
13. Permissões e sandbox: em Configurações, Permissões, você liga ou desliga a pesquisa de fundo e as ferramentas de agente no chat (ligadas por padrão), e ajusta o limite de bytes e o tempo limite por página. O navegador e a escrita fora da memória continuam passando por aprovação, e hosts privados e loopback são bloqueados na pesquisa. A rota é `GET /api/permissions`.
14. Navegador: `lib/browser.mjs` fala HTTP com um relay local configurado em `browser.relayUrl` (padrão `http://127.0.0.1:19988`). O contrato cobre `GET /health`, `GET /tabs`, `POST /open`, `POST /read`, `POST /click`, `POST /type` e `POST /submit`. Toda abertura e todo envio passam por aprovação, e o cliente valida a URL com o mesmo bloqueio de hosts privados da pesquisa. O relay não vem neste repositório; sem ele as ações de navegador falham de forma explícita.
15. Acesso remoto: em Configurações, Remoto, um interruptor exige token em todas as rotas de API. O servidor continua ouvindo só em `127.0.0.1`. O token vai no cabeçalho `X-OPIN-Token`, em `Authorization: Bearer` ou no parâmetro `token`. Ao ativar, o navegador guarda o token para continuar funcionando, e a rotação invalida o anterior. Para acessar de outro dispositivo, use um túnel ou reverse proxy para `127.0.0.1:4780`. Rotas: `POST /api/remote/rotate` e `POST /api/config`.
16. Artefatos e cartões: notas, relatórios, códigos e mini sites de vários arquivos (até 40 arquivos, 200 KB por arquivo e 600 KB no total) podem ser criados na view Artefatos ou pelo próprio chat, com blocos cercados `artifact` que o servidor extrai e vincula à mensagem. A view mostra a lista, um visualizador com abas por arquivo, prévia do mini site em `iframe` isolado com scripts e sem rede, markdown renderizado, código com copiar e baixar, e formulário de criação e edição. Respostas com resumo, pesquisa, orquestração e brief trazem um card com linhas e um artefato em markdown, que pode ser aberto em nova aba. Rotas: `POST/GET /api/artifacts`, `GET/PATCH/DELETE /api/artifacts/:id` (`?format=json` devolve o artefato completo), `GET /api/artifacts/:id/file?path=&download=1` e `GET /api/artifacts/:id` no formato clássico (markdown, HTML em sandbox ou texto plano).
17. Persona: em Configurações, Persona, você define nome, idioma, tom e orientações extras. O nome vira o título da página e o system prompt do chat. A rota é `POST /api/config`.
18. Atividade: a view Atividade mostra o que aconteceu, em ordem, com o resumo de chamadas ao modelo, custo do dia e interrupções proativas. A rota é `GET /api/activity`.
19. Aparência: em Configurações, Geral, o tema pode ser claro, escuro, sistema, meia-noite, oceano, floresta, areia, papel ou contraste, e a cor de destaque sai de dez opções (azul, roxo, violeta, rosa, laranja, verde, oliva, branco, vermelho e ciano). A escolha vale para todas as telas e fica salva no `config.json` e no navegador. O mascote pisca de leve e pulsa a antena enquanto o bot trabalha; respostas novas, troca de view, drawer e feedbacks entram com movimento curto. Quem usa redução de movimento no sistema recebe a interface sem animação. O site tem `logo.svg` e `favicon.svg` como ícones.
20. Notificações: o painel de notificações no topo do chat mostra o histórico com contador de não lidas, marcar todas como lidas e limpar. São geradas notificações para brief entregue, notícias atualizadas pela agenda, check-in do modo ativo, aprovação pendente, lembrete entregue e pergunta aberta ao usuário. Rotas: `GET /api/notifications`, `POST /api/notifications/read`, `POST /api/notifications/clear`.
21. Anexos e colagem: dá para anexar arquivos pelo botão, arrastar e soltar ou colar com Ctrl+V (imagem ou arquivo copiado). Cada anexo é enviado a `POST /api/uploads` (até 8 MiB), fica em `data/uploads/` e aparece na mensagem; até 8 anexos por mensagem são passados ao Pi com o caminho real para leitura. `GET /api/uploads/:id` devolve o arquivo.
22. Agente nativo: com `sandbox.tools` ligado (padrão), o chat roda o Pi com as ferramentas nativas para ler e editar arquivos no PC, enquanto memória, pesquisa, rotinas e orquestração usam o modelo de fundo sem ferramentas. O chat mostra o raciocínio quando o provider envia blocos de pensamento.

## Configuração

`config.json` (criado com os padrões na primeira execução):

1. `server.host` é sempre `127.0.0.1`; `server.port` padrão `4780`.
2. `model.chat` e `model.background` usam `provider` e `model` do catálogo do Pi.
3. `model.fallbacks` lista os modelos de reserva na ordem de tentativa; `model.prices` guarda o preço por milhão de tokens de entrada e saída por `provider/model`; `model.dailyCapUsd` é o teto diário opcional, com padrão `0` (desligado); `model.effort` aceita `off`, `minimal`, `low`, `medium`, `high`, `xhigh` ou `max` (padrão `medium`).
4. `persona.name`, `persona.language`, `persona.tone` e `persona.guidelines` montam o system prompt.
5. `news.prompt`, `news.interests`, `news.sourceMode` (`auto` ou `custom`), `news.times`, `news.enabled` e `news.limit` controlam a coleta diária; `news.at` é aceito como horário único e espelha o primeiro item de `news.times`.
6. `briefing.enabled` e `briefing.times` controlam o brief; `briefing.at` é aceito como horário único; `proactivity.level`, `proactivity.quietHours`, `proactivity.active`, `proactivity.intervalMinutes` e `proactivity.dailyCap` controlam nível de interrupção, silêncio, modo ativo, intervalo do check-in e limite de briefs. `briefing.enabled` e `proactivity.active` vêm ligados por padrão e só ficam desligados com `false` explícito.
7. `sandbox.researchEnabled`, `sandbox.tools`, `sandbox.maxFetchBytes` e `sandbox.timeoutMs` controlam a pesquisa de fundo e as ferramentas no chat.
8. `browser.profile`, `browser.relayUrl` e `browser.approveSubmit` controlam o cliente do relay de navegador.
9. `remote.enabled` e `remote.token` controlam o token de API.
10. `memory.autoUpdate` liga ou desliga a revisão automática da memória; `memory.shared` (padrão `true`) escolhe se ela é compartilhada com o Pi em `~/.pi/agent` ou fica privada em `data/memory`.
11. `ui.theme` aceita `claro`, `escuro`, `sistema`, `meia-noite`, `oceano`, `floresta`, `areia`, `papel` ou `contraste`; `ui.accent` aceita `azul`, `roxo`, `violeta`, `rosa`, `laranja`, `verde`, `oliva`, `branco`, `vermelho` ou `ciano`.
12. Provedores e modelos ficam em `~/.pi/agent/models.json`; o OPIN BOT lê e grava esse arquivo pelo painel, sem exibir a chave completa.

## Verificação

~~~powershell
node --test test/features.test.mjs test/server.test.mjs test/news.test.mjs test/router.test.mjs test/research.test.mjs test/sse.test.mjs test/actions.test.mjs test/browser.test.mjs test/goals.test.mjs
~~~

São 130 testes rápidos, sem rede e sem provider. O teste real do Pi fica em `test/pi.test.mjs`, usa provider real e leva cerca de dois minutos:

~~~powershell
node --test test/pi.test.mjs
~~~

A suíte completa é `node --test`, com 134 testes quando o provider está disponível.

## Estrutura

~~~text
.
├── server.mjs           daemon HTTP, rotas REST, SSE, filas, agendador, autenticação e orçamento
├── config.json          gerado na primeira execução, fora do Git
├── data/                estado, histórico de memória, anexos e fila de aprovações, fora do Git
├── lib/
│   ├── actions.mjs      normalização, validação e política das ações
│   ├── browser.mjs      cliente HTTP do relay de navegador
│   ├── config.mjs       padrões, validação e token remoto
│   ├── goals.mjs        laço de metas em funções puras
│   ├── news.mjs         Google News, feeds, imagens e resumos
│   ├── pi.mjs           cliente RPC do Pi
│   ├── providers.mjs    CRUD de provedores em models.json do Pi
│   ├── research.mjs     pesquisa de fundo
│   ├── router.mjs       fallback de modelo e custo
│   ├── sandbox.mjs      teto da pesquisa e validação de URL
│   └── store.mjs        estado em data/state.json e memória (do Pi ou privada)
├── public/              index.html, app.js, styles.css, logo.svg e favicon.svg, sem build
├── scripts/
│   ├── launcher/        fonte C# do OPIN BOT.exe
│   ├── build-launcher.ps1
│   ├── install-start.ps1, uninstall-start.ps1
│   ├── install-watchdog.ps1, uninstall-watchdog.ps1
│   ├── setup.ps1
│   ├── start-hidden.vbs
│   └── watchdog.ps1
├── test/                testes em node:test
├── HANDOFF.md           estado para a próxima sessão
└── package.json
~~~

## Licença

Este repositório não possui arquivo de licença. O código está público para leitura e referência.

Criado por Kelvin Oliveira.

[LinkedIn](https://www.linkedin.com/in/kelvin-oliveira-code) · [GitHub](https://github.com/KelvinOliveiraCode) · [X](https://x.com/KelvinOlidev) · kelvinrebelosw@gmail.com
