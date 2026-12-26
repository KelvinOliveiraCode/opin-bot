# OPIN BOT

Assistente pessoal local que usa o Pi Coding Agent como motor de raciocínio. O Pi no terminal continua sendo o agente de código; o OPIN BOT é um daemon com interface web própria, conversa principal e conversas paralelas, memória em arquivos, aprovações, pesquisa de fundo, rotinas, especialistas, notícias diárias, metas, tarefas, ideias e um registro dos sites que o bot usa.

Código: https://github.com/KelvinOliveiraCode/opin-bot

Para continuar o desenvolvimento, leia `HANDOFF.md`, que guarda o estado, os comandos, as decisões e o que falta.

## Rodar

1. No Desktop, abra `OPIN BOT.exe`. O executável verifica se o servidor está no ar, inicia o Node escondido a partir da pasta do projeto quando precisa e abre `http://127.0.0.1:4780` no navegador padrão do sistema (Helium nesta máquina). Ele também fica dentro da pasta do projeto e funciona nas duas posições.
2. O projeto fica em `C:\Users\Kelvin\Desktop\OPIN BOT`. Para rodar direto pelo terminal:

```powershell
cd "$env:USERPROFILE\Desktop\OPIN BOT"
node server.mjs
```

3. Para recompilar o executável:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-launcher.ps1
```

4. Para subir escondido junto com o Windows:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-start.ps1
```

5. Para remover o início automático:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\uninstall-start.ps1
```

Na primeira execução sem `config.json`, o bot cria o arquivo com os padrões de `lib/config.mjs`.

## Testes

```powershell
cd "$env:USERPROFILE\Desktop\OPIN BOT"
node --test
```

A suíte cobre API, agendador, SSE, sites, memória, aprovações, feeds, pesquisa, rotinas, especialistas, custo, persona, acesso remoto, artefatos e o RPC real do Pi. O teste do Pi usa provider real e leva cerca de dois minutos.

## O que tem dentro

1. `server.mjs`: daemon HTTP em `127.0.0.1`, rotas REST, SSE em `/api/events`, filas de chat, memória, pesquisa, rotina e orquestração, agendador, autenticação remota por token e teto diário de custo.
2. `lib/config.mjs`: configuração com padrões, validação e geração de token remoto. Fica em `config.json` e pode ser editada pela tela de Configurações ou à mão.
3. `lib/store.mjs`: estado em `data\state.json` com conversas, metas, ideias, tarefas, lembretes, sites, aprovações, regras, auditoria, artefatos, pesquisa, rotinas, especialistas, feeds, notícias, uso de modelo e histórico de memória; leitura e escrita direta de `~\.pi\agent\memory.md` e `memorytemp.md`.
4. `lib/pi.mjs`: cliente RPC do Pi por subprocesso, com streaming de `text_delta`, sessão persistente por conversa, parada limpa e leitura de uso de tokens. Também lê o catálogo de modelos com `pi --list-models`.
5. `lib/router.mjs`: monta as tentativas de modelo, calcula custo por preço configurado e decide quando o orçamento diário estourou.
6. `lib/sandbox.mjs`: teto duro da pesquisa. Sem ferramentas, sem navegador, sem escrita fora da memória, com bloqueio de hosts privados, limite de bytes e tempo limite por página.
7. `lib/research.mjs`: pesquisa de fundo somente leitura, que combina notícias, trechos de páginas públicas e um resumo em artefato.
8. `lib/news.mjs`: busca notícias no Google News RSS a partir do prompt e dos interesses, combina os feeds curados ativos, descarta repetidos e informa quais fontes foram consultadas.
9. `public/`: interface sem build e sem dependências. Rail lateral no desktop que vira barra inferior no celular, mascote no lugar da letra, animações curtas com respeito a `prefers-reduced-motion`, e views de conversa, notícias, memória, metas e tarefas, ideias, sites, aprovações, pesquisa, atividade e configurações.
10. `scripts/`: launcher escondido, início automático e fonte C# mais script que compilam o `OPIN BOT.exe`.
11. `test/`: testes de unidade, API, agendador, SSE, sites, memória, aprovações, feeds, pesquisa, rotinas, especialistas, custo, persona, acesso remoto, artefatos e RPC real do Pi.

## Comportamento

1. Conversas: a principal é a sessão `opin-bot-main`. O botão no topo do chat abre o drawer com a principal, as paralelas, busca e o botão de criar uma nova. Cada paralela tem histórico próprio, sessão própria do Pi (`opin-bot-<id>`) e título gerado pela primeira mensagem. O painel de detalhes guarda status (ociosa, em andamento, aguardando você, concluída), objetivo, próximo passo e especialista ativo. O status também aparece no drawer, e o bot marca sozinho "em andamento" e "aguardando você" durante o trabalho.
2. Aprovações: ações externas propostas pelo bot, como adicionar site, lembrete ou tarefa, entram como pendentes. A view Aprovações permite aprovar ou negar, com a opção de lembrar a decisão como regra permanente por tipo e padrão. Regras aprovam ou negam sozinhas as próximas ações iguais, e toda decisão fica na auditoria. As rotas são `POST /api/approvals`, `POST /api/approvals/:id`, `GET/POST /api/rules`, `DELETE /api/rules/:id` e `GET /api/audit`.
3. Memória: depois de cada resposta, o modelo de fundo (`model.background`) revisa `memory.md` e `memorytemp.md`, preservando os marcadores, e grava o resultado. A tela de Memória permite editar os dois textos à mão, buscar por termo no conteúdo atual e nas versões anteriores, esquecer um termo, restaurar uma versão e ver as últimas revisões. Também mostra o caminho dos arquivos e abre o conteúdo bruto em nova aba. As rotas são `GET /api/memory/search?q=`, `POST /api/memory/forget` e `POST /api/memory/restore/:id`.
4. Notícias e feeds: a view Notícias busca pelo prompt configurado e permite salvar ou dispensar cada item. A seção Feeds RSS cadastra, desliga, exclui e usa os feeds ativos na próxima busca. As rotas são `POST/PATCH/DELETE /api/feeds` e `POST /api/news/item/:id` com `save` ou `hide`.
5. Pesquisa de fundo: a view Pesquisa dispara uma consulta somente leitura, que consulta as mesmas fontes das notícias, lê trechos de páginas públicas e entrega um relatório na conversa principal, com card e artefato em markdown. Se uma fonte ainda não estiver cadastrada em Sites, o bot propõe a inclusão como aprovação. A rota é `POST /api/research`, com `DELETE /api/research/:id`.
6. Brief e proatividade: o brief diário reúne notícias, metas, tarefas abertas e lembretes, e é entregue no chat no horário configurado, respeitando o horário de silêncio e o limite de interrupções por dia. O nível de proatividade e o botão "Entregar brief agora" ficam em Configurações, Proatividade. A rota é `POST /api/briefing/run`.
7. Rotinas: cada rotina tem título, instrução, horário e dias da semana. O agendador executa com o modelo de fundo uma vez por dia no horário, entrega o resumo no chat e permite execução sob demanda. As rotas são `POST/PATCH/DELETE /api/routines` e `POST /api/routines/:id/run`.
8. Especialistas: três especialistas padrão (Pesquisador, Revisor e Planejador) e quantos você criar. O especialista escolhido nos detalhes da conversa soma as instruções dele à persona. O botão "Orquestrar especialistas" pede a vários especialistas e junta as respostas em um card com artefato. As rotas são `POST/PATCH/DELETE /api/experts` e `POST /api/orchestrate`.
9. Tarefas, metas e ideias: metas aceitam progresso, conclusão, arquivamento e exclusão; ideias podem ser aceitas ou dispensadas; tarefas têm concluir e excluir. Metas, ideias, tarefas e lembretes podem ficar ligados à conversa em que nasceram. Respostas do chat têm ações para virar meta, ideia, tarefa ou artefato.
10. Modelos, fallback e custo: em Configurações, Modelos, dois pares de selects dependentes escolhem provider e modelo do chat e do fundo. Em Custo, você define modelos de reserva, preços por milhão de tokens e o teto diário em dólares. Se o modelo do chat falhar, o bot tenta os reservas na ordem. Quando o teto estoura, a memória de fundo, as rotinas e a orquestração ficam para o dia seguinte. As rotas são `GET /api/usage` e `POST /api/config`.
11. Permissões e sandbox: em Configurações, Permissões, você liga ou desliga a pesquisa de fundo e ajusta o limite de bytes e o tempo limite por página. Ferramentas, navegador e escrita fora da memória ficam sempre desligados, e hosts privados e loopback são bloqueados. A rota é `GET /api/permissions`.
12. Acesso remoto: em Configurações, Remoto, um interruptor exige token em todas as rotas de API. O servidor continua ouvindo só em `127.0.0.1`. O token vai no cabeçalho `X-OPIN-Token`, em `Authorization: Bearer` ou no parâmetro `token`. Ao ativar, o navegador guarda o token para continuar funcionando, e a rotação invalida o anterior. Para acessar de outro dispositivo, use um túnel ou reverse proxy para `127.0.0.1:4780`. As rotas são `POST /api/remote/rotate` e `POST /api/config`.
13. Artefatos e cartões: respostas com resumo, pesquisa, orquestração e brief trazem um card com linhas e um artefato em markdown, que pode ser aberto em nova aba. As rotas são `POST/GET/DELETE /api/artifacts` e `GET /api/artifacts/:id`.
14. Persona: em Configurações, Persona, você define nome, idioma, tom e orientações extras. O nome vira o título da página e o system prompt do chat. A rota é `POST /api/config`.
15. Atividade: a view Atividade mostra o que aconteceu, em ordem, com o resumo de chamadas ao modelo, custo do dia e interrupções proativas. A rota é `GET /api/activity`.
16. Aparência: em Configurações, Geral, o tema pode ser claro, escuro ou sistema e a cor de destaque sai de oito opções. A escolha vale para todas as telas e fica salva no `config.json` e no navegador. O mascote pisca de leve e pulsa a antena enquanto o bot trabalha; respostas novas, troca de view, drawer e feedbacks entram com movimento curto. Quem usa redução de movimento no sistema recebe a interface sem animação.

## Configuração

`config.json`:

1. `server.host` é sempre `127.0.0.1`; `server.port` padrão `4780`.
2. `model.chat` e `model.background` usam `provider` e `model` do catálogo do Pi.
3. `model.fallbacks` lista os modelos de reserva na ordem de tentativa; `model.prices` guarda o preço por milhão de tokens de entrada e saída por `provider/model`; `model.dailyCapUsd` é o teto diário, e `0` desliga.
4. `persona.name`, `persona.language`, `persona.tone` e `persona.guidelines` montam o system prompt.
5. `news.prompt`, `news.interests`, `news.at`, `news.enabled` e `news.limit` controlam a coleta diária.
6. `briefing.enabled` e `briefing.at` controlam o brief diário; `proactivity.level`, `proactivity.quietHours` e `proactivity.dailyCap` controlam o nível de interrupção, o silêncio e o limite de briefs.
7. `sandbox.researchEnabled`, `sandbox.maxFetchBytes` e `sandbox.timeoutMs` controlam a pesquisa de fundo.
8. `remote.enabled` e `remote.token` controlam o token de API.
9. `memory.autoUpdate` liga ou desliga a revisão automática da memória; `memory.mode` fica reservado.
10. `ui.theme` aceita `claro`, `escuro` ou `sistema`; `ui.accent` aceita `azul`, `roxo`, `violeta`, `rosa`, `laranja`, `verde`, `oliva` ou `branco`.

## Limites conhecidos

1. O browser ainda não está conectado às ferramentas do bot; a configuração `browser` já existe.
2. A pesquisa lê páginas públicas sem login e sem executar JavaScript. Páginas que dependem de script ou de sessão podem render pouco texto.
3. A revisão automática grava `main` e `temp`, sem promover o conteúdo temporário para o principal; essa curadoria é feita à mão na tela de Memória.
4. Excluir uma conversa paralela apaga o histórico no bot, mas não remove o arquivo de sessão do Pi em `~\.pi\agent\sessions`.
5. Os sites cadastrados à mão ficam guardados e entram como sugestão de aprovação quando aparecem numa pesquisa; a busca ainda não usa a lista inteira como fonte.
6. Gmail, redes sociais, Telegram e compras ficam para as próximas fases.
7. O acesso remoto protege a API, mas o servidor continua em `127.0.0.1`; para outro dispositivo é necessário um túnel ou reverse proxy.
