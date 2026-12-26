# Handoff do OPIN BOT

Estado em 26 de dezembro de 2026, para continuar o desenvolvimento em outra sessão.

## Localização

1. Repositório de trabalho: `C:\Users\Kelvin\opin-bot`
2. Cópia instalada em uso: `C:\Users\Kelvin\Desktop\OPIN BOT`
3. Repositório remoto: https://github.com/KelvinOliveiraCode/opin-bot
4. Branch: `main`
5. Últimos commits: `ffa6be9` (falha ao curar notícia), `6c66322` (15 melhorias e nova interface), `26c4590` (launcher, sites e mascote)
6. Servidor em uso: `node server.mjs` na cópia do Desktop, porta `4780`, escutando em `127.0.0.1`
7. Estado do bot no handoff: ocioso, sem acesso remoto ativo, 2 feeds, 3 especialistas, 0 rotinas, 0 tarefas e 0 aprovações no estado real

Os arquivos do repositório e da cópia do Desktop estão idênticos, com exceção de `data` e `config.json`, que são preservados na cópia do Desktop. O `OPIN BOT.exe` não foi recompilado porque o launcher e os scripts não mudaram.

## Comandos

```powershell
# Rodar a partir do repositório
cd C:\Users\Kelvin\opin-bot
node server.mjs

# Rodar a cópia instalada
cd "$env:USERPROFILE\Desktop\OPIN BOT"
node server.mjs

# Suíte rápida, sem o teste real do Pi
node --test test/features.test.mjs test/server.test.mjs test/news.test.mjs test/router.test.mjs test/research.test.mjs test/sse.test.mjs

# Teste real do Pi, leva cerca de dois minutos e depende de rede e provider
node --test test/pi.test.mjs

# Suíte completa
node --test

# Recompilar o launcher, só quando scripts ou launcher mudarem
powershell -ExecutionPolicy Bypass -File scripts\build-launcher.ps1
```

O projeto não tem dependências npm. Requer Node 22 ou superior. O ambiente usado tem Node 24.13.0.

## O que foi entregue

As 15 features aprovadas estão implementadas no backend e na interface.

1. Aprovações com regras permanentes e auditoria. Ações `site.add`, `reminder.add` e `task.add` passam por `proposeApproval` e `decideApproval`. Rotas: `POST /api/approvals`, `POST /api/approvals/:id`, `GET/POST /api/rules`, `DELETE /api/rules/:id`, `GET /api/audit`.
2. Brief proativo diário com horário de silêncio e limite de interrupções. Rotas: `POST /api/briefing/run`. O agendador entrega uma vez por dia e sinaliza `brief_done` no SSE.
3. Memória com histórico de versões, busca, esquecer e restaurar. Rotas: `GET /api/memory/search?q=`, `POST /api/memory/forget`, `POST /api/memory/restore/:id`.
4. Tarefas ligadas às conversas. Rotas: `POST/PATCH/DELETE /api/tasks`. Metas, ideias, tarefas e lembretes aceitam `conversationId`.
5. Curadoria de notícias e feeds RSS. Rotas: `POST/PATCH/DELETE /api/feeds`, `POST /api/news/item/:id` com `save` ou `hide`.
6. Sandbox e permissões. `lib/sandbox.mjs` bloqueia ferramentas, navegador, escrita fora da memória e hosts privados. Rota: `GET /api/permissions`.
7. Pesquisa de fundo somente leitura. `lib/research.mjs` consulta notícias, lê trechos de páginas públicas e entrega card e artefato na conversa principal. Rotas: `POST /api/research`, `DELETE /api/research/:id`.
8. Conversas paralelas com status, objetivo, próximo passo e especialista. Rota: `PATCH /api/conversations/:id`.
9. Painel de atividade. Rota: `GET /api/activity`.
10. Rotinas com horário e dias da semana. Rotas: `POST/PATCH/DELETE /api/routines`, `POST /api/routines/:id/run`.
11. Especialistas e orquestração. Rotas: `POST/PATCH/DELETE /api/experts`, `POST /api/orchestrate`.
12. Acesso remoto por token em todas as rotas de API. Rotas: `POST /api/remote/rotate`, `POST /api/config`.
13. Roteador, fallback de modelo e custo com teto diário. Rotas: `GET /api/usage`, `POST /api/config`.
14. Cartões e artefatos em markdown. Rotas: `POST/GET/DELETE /api/artifacts`, `GET /api/artifacts/:id`.
15. Persona configurável, que muda o system prompt e o título da página. Rota: `POST /api/config`.

A interface ganhou as views Aprovações, Pesquisa e Atividade, curadoria e feeds em Notícias, busca e versões em Memória, tarefas em Metas, ações por mensagem no chat, painel de handoff, status no drawer, login remoto e as abas Persona, Proatividade, Rotinas, Permissões, Remoto, Especialistas e Custo em Configurações.

## Arquitetura

1. `server.mjs`: daemon HTTP, rotas REST, SSE em `/api/events`, filas de chat, memória, pesquisa, rotina e orquestração, agendador, autenticação remota e orçamento.
2. `lib/config.mjs`: padrões, validação, gravação e geração de token remoto.
3. `lib/store.mjs`: estado em `data\state.json`, todas as coleções, histórico de memória e leitura e escrita de `~\.pi\agent\memory.md` e `memorytemp.md`.
4. `lib/pi.mjs`: cliente RPC do Pi por subprocesso, streaming, sessão por conversa, uso de tokens e catálogo de modelos.
5. `lib/router.mjs`: tentativas de modelo, cálculo de custo e decisão de orçamento.
6. `lib/sandbox.mjs`: teto duro da pesquisa e validação de URL.
7. `lib/research.mjs`: montagem do resumo e execução da pesquisa.
8. `lib/news.mjs`: Google News, feeds curados, deduplicação e descarte de URL que não seja http ou https.
9. `public/`: interface sem build, com `index.html`, `app.js` e `styles.css`.
10. `scripts/`: launcher, início automático e build do `OPIN BOT.exe`.
11. `test/`: 65 testes rápidos e 4 testes reais do Pi.

## Estado de verificação

1. Suíte rápida: 65 testes, 65 passando, 0 falhando.
2. Teste real do Pi: 4 testes, 4 passando, cerca de 132 segundos.
3. Sintaxe de `server.mjs` e `public/app.js` verificada com `node --check`.
4. Interface validada com navegador real em desktop e em 400x820, incluindo chat, handoff, orquestração, notícias, feeds, memória, tarefas, aprovações, pesquisa, atividade, todas as abas de configuração e login remoto.
5. Revisão independente apontou e o código corrigiu: link de notícia com esquema perigoso, handoff com dados da conversa anterior e reconexão do SSE em 401 ou 429.
6. O servidor da cópia do Desktop foi reiniciado e responde em `http://127.0.0.1:4780`.

## O que falta

1. O snapshot ainda envia a pesquisa completa, com itens e trechos de páginas, em cada evento SSE. Só pesa com muitas pesquisas acumuladas.
2. O drawer e o login têm papel de diálogo e foco inicial, mas não têm foco preso completo.
3. Metas antigas ainda falham em silêncio ao atualizar ou excluir. Esse comportamento é anterior a esta rodada.
4. Os limites de produto continuam: browser não conectado, pesquisa sem login e sem JavaScript, e sem Gmail, redes sociais ou Telegram.

Sugestão de ordem para a próxima sessão: foco preso no drawer e no login, snapshot enxuto da pesquisa, retorno de erro nas metas antigas e depois a conexão do browser.

## Armadilhas

1. Não copie `data` nem `config.json` do repositório para a cópia do Desktop. Eles guardam o estado e a configuração reais do usuário.
2. Ao sincronizar, use robocopy excluindo `.git` e `data`, e preserve `config.json`.
3. O token remoto fica em `config.json` e no `localStorage` do navegador. Não imprima o token em logs nem em respostas.
4. Com acesso remoto ativo, todas as rotas `/api` exigem o token, inclusive as do próprio navegador. Os estáticos não exigem.
5. O teste `test/pi.test.mjs` usa provider real e pode falhar se a rede ou a chave estiverem indisponíveis. Ele não deve ser tratado como teste rápido.
6. A porta padrão é `4780`. Se estiver em uso, o servidor falha com `EADDRINUSE` e pede para fechar a outra instância ou trocar a porta.
7. Não use a busca web paga do OpenCode. As rotas de pesquisa desta máquina são as skills locais.
8. O padrão de texto do projeto é português do Brasil, sem emoji e sem travessão, meia risca ou hífen como pontuação decorativa. A interface segue as regras anti-slop, com no máximo duas cores, três tons, quatro tamanhos de tipo e movimento com `prefers-reduced-motion`.
