# Handoff do OPIN BOT

Estado em 26 de dezembro de 2026, para continuar o desenvolvimento em outra sessão.

## Localização

1. Repositório de trabalho: `C:\Users\Kelvin\opin-bot`
2. Cópia instalada em uso: `C:\Users\Kelvin\Desktop\OPIN BOT`
3. Repositório remoto: https://github.com/KelvinOliveiraCode/opin-bot
4. Branch: `main`
5. Últimos commits: `54dd099` (documenta o estado), `ffa6be9` (falha ao curar notícia), `6c66322` (15 melhorias e nova interface)
6. Servidor em uso: `node server.mjs` na cópia do Desktop, porta `4780`, escutando em `127.0.0.1`
7. Memória do bot: `C:\Users\Kelvin\.pi\agent\memory.md` e `memorytemp.md`, fora do repositório e compartilhada entre o repositório e a cópia do Desktop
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

# Suíte rápida, sem o teste real do Pi (113 testes)
node --test test/features.test.mjs test/server.test.mjs test/news.test.mjs test/router.test.mjs test/research.test.mjs test/sse.test.mjs test/actions.test.mjs test/browser.test.mjs test/goals.test.mjs

# Teste real do Pi, leva cerca de dois minutos e depende de rede e provider (4 testes)
node --test test/pi.test.mjs

# Suíte completa (117 testes com provider disponível)
node --test

# Início automático, watchdog e launcher
powershell -ExecutionPolicy Bypass -File scripts\install-start.ps1
powershell -ExecutionPolicy Bypass -File scripts\uninstall-start.ps1
powershell -ExecutionPolicy Bypass -File scripts\install-watchdog.ps1
powershell -ExecutionPolicy Bypass -File scripts\uninstall-watchdog.ps1
powershell -ExecutionPolicy Bypass -File scripts\build-launcher.ps1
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
26. Modo ativo/ocioso (proatividade): `proactivity.active` (padrão false) e `proactivity.intervalMinutes` (padrão 30, clamp 1..1440), check-in periódico no agendador respeitando horário de silêncio, rota `POST /api/presence`, botão de alternar no cabeçalho do chat e campos no painel de Proatividade.
27. Ferramentas de agente nativo no chat por padrão: `sandbox.tools` = true (`clampConfig` usa `!== false`), `buildPersona(cfg, { tools })` adapta o system prompt, `/api/permissions` expõe `caps.tools.enabled`. Chat em segundo plano/ephemeral segue com `--no-tools`.

## Arquitetura

1. `server.mjs`: daemon HTTP, rotas REST, SSE em `/api/events`, filas de chat, memória, pesquisa, rotina, metas e orquestração, agendador, autenticação remota, orçamento e execução de ações aprovadas.
2. `lib/config.mjs`: padrões, validação, gravação e geração de token remoto.
3. `lib/store.mjs`: estado em `data\state.json`, todas as coleções (incluindo perguntas), histórico de memória e leitura e escrita de `~\.pi\agent\memory.md` e `memorytemp.md`.
4. `lib/pi.mjs`: cliente RPC do Pi por subprocesso, streaming de texto e raciocínio, sessão por conversa, uso de tokens e catálogo de modelos.
5. `lib/router.mjs`: tentativas de modelo, cálculo de custo e decisão de orçamento.
6. `lib/sandbox.mjs`: teto duro da pesquisa, capabilities de execução e validação de URL.
7. `lib/research.mjs`: montagem do resumo e execução da pesquisa.
8. `lib/news.mjs`: Google News, feeds curados, deduplicação e descarte de URL que não seja http ou https.
9. `lib/actions.mjs`: normalização, validação e política das ações aprovadas.
10. `lib/browser.mjs`: cliente HTTP do relay de navegador.
11. `lib/goals.mjs`: prompt, parse e decisão do laço de metas.
12. `public/`: interface sem build, com `index.html`, `app.js` e `styles.css`.
13. `scripts/`: launcher, setup, início automático, watchdog e build do `OPIN BOT.exe`.
14. `test/`: 117 testes rápidos e 4 testes reais do Pi.

## Decisões desta rodada

1. Teto diário de custo ficou opcional e desligado por padrão (`model.dailyCapUsd` = 0 em `lib/config.mjs`). Para ligar, basta preencher um valor > 0 em Configurações, Custo, ou no `config.json`.
2. Watchdog registrado na cópia do Desktop como tarefa agendada "OPINBOT Watchdog": roda no logon e a cada 5 minutos, checa `GET http://127.0.0.1:4780/api/state` e, se não responder 200, sobe `node server.mjs` escondido com o diretório da cópia do Desktop. Grava tentativas em `data\watchdog.log`, não duplica instância e não precisa de admin. Remover com `scripts\uninstall-watchdog.ps1`.
3. O evento SSE `state` agora leva a pesquisa leve (só contagens de fontes e itens), não os trechos de página. `GET /api/state` continua com a pesquisa completa.

## Estado de verificação

1. Suíte rápida: 117 testes, 117 passando, 0 falhando (sem o teste real do Pi).
2. Teste real do Pi: 4 testes, passando na última rodada completa, cerca de 132 segundos.
3. Smoke em cópia limpa (`opin-clean`, sem `.git`, `data` e `config.json`): `scripts\setup.ps1` detectou Node v24.13.0 e Pi e gerou `config.json` com os padrões.
4. Sintaxe de `server.mjs`, `lib/news.mjs`, `lib/config.mjs` e `public/app.js` verificada com `node --check`.
5. Interface validada com navegador real em desktop e em 400x820 antes desta rodada; as mudanças desta rodada (painel de trabalho, perguntas, raciocínio) ainda não foram conferidas em navegador real.
6. O servidor da cópia do Desktop foi reiniciado e responde em `http://127.0.0.1:4780`.

## O que falta

1. O relay de navegador não vem no repositório e não está conectado. Sem ele, as ações de navegador falham de forma explícita.
2. O drawer e o login têm papel de diálogo e foco inicial, mas não têm foco preso completo.
3. Metas antigas ainda falham em silêncio ao atualizar ou excluir. Comportamento anterior.
4. A revisão automática grava `main` e `temp`, sem promover o temporário ao principal; a curadoria é manual.
5. Excluir uma conversa paralela apaga o histórico no bot, mas não remove a sessão do Pi em `~\.pi\agent\sessions`.
6. Os sites cadastrados à mão entram como sugestão de aprovação na pesquisa; a busca ainda não usa a lista inteira como fonte.
7. Gmail, redes sociais, Telegram e compras não estão conectados.
8. Pendências do Muse (publicação dos textos do Evolith e acompanhamentos pessoais) não foram tocadas; ficam a critério do usuário.

## Armadilhas

1. Não copie `data` nem `config.json` do repositório para a cópia do Desktop. Eles guardam o estado e a configuração reais do usuário.
2. Ao sincronizar, use robocopy excluindo `.git` e `data`, e preserve `config.json`.
3. O token remoto fica em `config.json` e no `localStorage` do navegador. Não imprima o token em logs nem em respostas.
4. Com acesso remoto ativo, todas as rotas `/api` exigem o token, inclusive as do próprio navegador. Os estáticos não exigem.
5. O teste `test/pi.test.mjs` usa provider real e pode falhar se a rede ou a chave estiverem indisponíveis. Ele não deve ser tratado como teste rápido.
6. A porta padrão é `4780`. Se estiver em uso, o servidor falha com `EADDRINUSE` e pede para fechar a outra instância ou trocar a porta.
7. Não use a busca web paga do OpenCode. As rotas de pesquisa desta máquina são as skills locais.
8. O padrão de texto do projeto é português do Brasil, sem emoji e sem travessão, meia risca ou hífen como pontuação decorativa. A interface segue as regras anti-slop, com no máximo duas cores, três tons, quatro tamanhos de tipo e movimento com `prefers-reduced-motion`.
9. `memory.md` e `memorytemp.md` ficam em `C:\Users\Kelvin\.pi\agent`, fora do repositório, e são compartilhados entre o repositório e a cópia do Desktop. O perfil pessoal não vai para o GitHub.
