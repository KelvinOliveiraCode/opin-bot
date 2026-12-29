# OPIN BOT, seu assistente pessoal agêntico que roda inteiro no seu PC

[English](README.en.md) · **Português do Brasil**

[![Baixar para Windows](https://img.shields.io/github/v/release/KelvinOliveiraCode/opin-bot?label=baixar%20windows)](https://github.com/KelvinOliveiraCode/opin-bot/releases/latest)

OPIN BOT é um agente de IA local com interface web própria: o Pi Coding Agent é o motor de raciocínio e o OPIN BOT é o corpo em volta. Ele conversa, executa ferramentas nativas no seu computador, guarda memória em arquivos que você pode abrir e editar, pesquisa a web, busca notícias, cria rotinas, metas e artefatos, e ainda se reconfigura pelo próprio chat. Nada de npm, build de frontend ou banco de dados: só Node 22 e o Pi.

Código: https://github.com/KelvinOliveiraCode/opin-bot  

## Por que o OPIN BOT é diferente

A maioria dos assistentes "agênticos" de hoje é um chat alugado: sua conversa vive no servidor de outra empresa, a memória some quando o produto muda, a interface é a mesma para todos e o agente só enxerga o que o fornecedor deixa. Existem também agentes de terminal excelentes, mas eles param no terminal: não têm painel, memória revisada sozinha, rotinas, notícias, metas, aprovações, auditoria nem voz própria.

O OPIN BOT junta os dois mundos e acrescenta o que falta:

| Dimensão | OPIN BOT | Chat agêntico em nuvem típico | Agente só de terminal típico |
| --- | --- | --- | --- |
| Onde roda | No seu PC, em `127.0.0.1`, como daemon local | No servidor do fornecedor | Na sua máquina, sem interface |
| Dono dos dados | Você: `config.json`, `data/` e arquivos de memória legíveis | O fornecedor | Você |
| Acesso ao computador | Ferramentas nativas do Pi no chat: lê, cria, edita arquivos e roda comandos | Caixa fechada, conectores limitados | Sim, mas só por linha de comando |
| Memória | Revisada automaticamente pelo modelo de fundo, editável à mão, com histórico, restauração e modo compartilhado com o Pi | Opaca, presa ao produto | Só o que o modelo escrever |
| Autonomia | Modo ativo com check-ins, brief, rotinas, notícias agendadas, metas que avançam sozinhas, tudo com teto de gasto e horário de silêncio | Variável e limitada ao plano | Só quando você abre o terminal |
| Controle de risco | Aprovações com regras permanentes, auditoria e permissões finas | Opaco | Depende de cada ferramenta |
| Interface | Web própria, 9 temas, 10 cores, 6 aparências do bot, sem build | Padrão do fornecedor | Não tem |
| O bot se muda pelo chat | Sim: tema, cor, nome, tom, aparência, notícias, fontes, pesquisa, tarefas, metas, memória, proatividade e mais, com confirmação visível | Não | Não |
| Modelos e custo | Qualquer provider do Pi, fallback automático, preços por modelo e teto diário em dólares | Preso ao fornecedor | Depende do cliente |
| Dependências | Zero npm, zero banco, zero build; o zip do Windows já traz Node e Pi | N/A | Variáveis |
| Instalação no Windows | Baixe o zip e dê dois cliques em `OPIN BOT.exe`; Node e Pi já vêm dentro | Conta e plano | Setup manual |
| Extensão | Tudo em arquivos simples: pode editar, versionar e versionar a vontade | Fechado | Aberto |

Em uma frase: o OPIN BOT é o único assistente que conversa com você, executa no seu computador, cuida de memória e rotina como um funcionário e ainda tem uma interface que ele mesmo personaliza quando você pede.

## Baixe e rode no Windows

Requisitos: Windows 10 ou 11, Edge ou Chrome instalados e pelo menos um provider autenticado no Pi. O pacote pronto já traz Node 24 e Pi 1.11 embutidos em `runtime\node` e `runtime\pi`; o login do provider fica no Pi, fora desta pasta.

1. Baixe o pacote pronto na página de releases: https://github.com/KelvinOliveiraCode/opin-bot/releases/latest (arquivo `OPIN-BOT-windows.zip`) ou clone o repositório (no clone, instale Node 22 ou superior e o Pi com `npm install -g @earendil-works/pi-coding-agent`).
2. Extraia o zip em qualquer pasta (por exemplo `C:\Users\SeuNome\OPIN BOT`).
3. Dê dois cliques em `OPIN BOT.exe`. Ele confere se o servidor está no ar, sobe o Node embutido escondido quando precisa, inicia o relay do navegador em `127.0.0.1:19989`, espera o servidor responder e abre `http://127.0.0.1:4780` no seu navegador padrão.
4. Com a interface aberta, escolha provider e modelo do chat e do fundo em Configurações, Modelos. A autenticação do provider fica no Pi, fora desta pasta.

O executável funciona na pasta extraída ou em qualquer pasta próxima que tenha `server.mjs`. Sem `config.json`, o servidor cria o arquivo com os padrões na primeira execução. O `scripts\setup.ps1` prefere o Node e o Pi embutidos em `runtime\`, quando existem, ou os instalados na máquina, gera `config.json` na primeira vez e não mexe no arquivo depois:

~~~powershell
git clone https://github.com/KelvinOliveiraCode/opin-bot.git
cd opin-bot
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
node server.mjs
# http://127.0.0.1:4780
~~~

Serviços opcionais do Windows:

~~~powershell
powershell -ExecutionPolicy Bypass -File scripts\install-start.ps1       # inicia escondido no logon
powershell -ExecutionPolicy Bypass -File scripts\uninstall-start.ps1    # remove o início automático
powershell -ExecutionPolicy Bypass -File scripts\install-watchdog.ps1   # tarefa que confere o servidor a cada 5 minutos e sobe de novo se ele cair
powershell -ExecutionPolicy Bypass -File scripts\uninstall-watchdog.ps1 # remove a tarefa
powershell -ExecutionPolicy Bypass -File scripts\build-launcher.ps1     # recompila OPIN BOT.exe
powershell -ExecutionPolicy Bypass -File scripts\package-release.ps1    # gera o zip da release em dist/ com Node e Pi embutidos
node scripts\browser-relay.mjs --visible                                # relay do navegador com janela visível para depurar
~~~

A porta padrão é 4780 em `127.0.0.1` e muda em `config.json`.

## O bot controla o próprio OPIN BOT pelo chat

Esta é a capacidade que fecha o ciclo: o mesmo modelo que conversa com você pode mudar o aplicativo. Peça em português normal ("troque o tema para claro e a cor para verde", "mude seu nome para Zeca", "troque sua aparência para foguete", "busque notícias de IA agora", "adicione o feed do Hacker News", "crie uma meta para publicar o site", "pesquise sobre preços de GPUs usadas", "esqueça que eu moro em tal lugar", "desligue o modo ativo"). O modelo responde e inclui um bloco com cercas `~~~opin` contendo um JSON de ações. O servidor extrai o bloco, valida cada ação contra uma lista fechada, aplica em `config.json` e no estado, e a conversa mostra um cartão de confirmação com o que foi feito, item por item. Ação desconhecida, tema inválido ou JSON quebrado não alteram nada e aparecem como falha no cartão.

O laço agêntico fecha esse ciclo dentro do turno: depois de aplicar as ações, os resultados de cada cartão voltam para o modelo na mesma rodada, que emite o próximo bloco até a tarefa fechar. O laço para no teto de seis rodadas, quando o modelo repete o mesmo bloco, no orçamento diário ou no botão de parar. Os tetos são folgados de propósito: 40 ações por turno, comando de até 10 minutos, saída de 256 KB, artefato lido de volta em até 20 mil caracteres. O limite do que o agente faz é o julgamento do modelo, não a infraestrutura.

Ações que o chat entende hoje:

| Ação | Campos | O que faz |
| --- | --- | --- |
| `tema` | `tema`, `cor` | Troca o tema (claro, escuro, sistema, meia-noite, oceano, floresta, areia, papel, contraste) e a cor de destaque (10 opções) |
| `aparencia` | `mascote` | Troca a carinha do bot: antena, foguete, olho, nucleo, coroa ou brasa |
| `nome` | `nome` | Muda o nome do bot, que vira título da página e persona |
| `tom` | `tom` | Muda o tom das respostas na persona |
| `idioma` | `idioma` | Muda o idioma das respostas na persona |
| `orientacoes` | `texto` | Substitui as orientações extras da persona |
| `aba` | `nome` | Abre uma aba: conversa, artefatos, noticias, memoria, metas, ideias, sites, aprovacoes, pesquisa, atividade, config |
| `noticias` | `ativo`, `prompt`, `interesses`, `horario` ou `horarios`, `limite` | Ajusta a coleta diária de notícias |
| `noticias_buscar` | `consulta`, `interesses` | Dispara uma busca de notícias agora |
| `feed_adicionar`, `feed_remover`, `site_adicionar`, `site_remover` | `nome`, `url`, `proposito` ou referência | Gerencia fontes de notícias e sites cadastrados |
| `pesquisa` | `consulta` | Inicia uma pesquisa web em background e entrega o relatório |
| `tarefa`, `meta`, `ideia`, `lembrete` | `texto`, `titulo`, `detalhe`, `quando`, `modo`, `id`, `ids`, `progresso` | Cria itens no painel e no painel do agente; `meta` também lista, conclui, reabre, atualiza e apaga |
| `rotina` | `titulo`, `instrucao`, `horario`, `dias` | Cria uma rotina agendada (dias 0 a 6, 0 é domingo) |
| `memoria` | `principal`, `temporaria`, `esquecer` | Reescreve a memória ou remove linhas por termo |
| `memoria_compartilhada` | `ativo` | Alterna memória compartilhada com o Pi ou privada do OPIN BOT |
| `proatividade` | `ativo`, `nivel`, `intervalo`, `teto` | Ajusta modo ativo, nível, intervalo do check-in e limite diário |
| `briefing` | `ativo`, `horario` | Ajusta o brief diário |
| `pagina` | `url` | Lê uma página http ou https e guarda o texto como artefato |
| `navegador` | `url` | Abre uma aba no navegador do usuário (CDP, extensão do browse ou janela do bot) |
| `abas` | `modo`, `tab`, `id`, `ids`, `grupo`, `manter_grupo`, `url`, `expressao`, `seletor`, `ref`, `texto`, `tecla`, `ate`, `deltaY`, `timeout`, `anexar`, `submit`, `valores` | Controla abas e páginas: lista, fecha (por id ou por grupo), navega, lê, clica e digita (por ref ou seletor), pressiona tecla, rola, espera, busca texto, extrai itens, seleciona opções, executa JavaScript ou tira foto |
| `site_anotar` | `modo`, `site`, `tab`, `texto` | Guarda dicas de uso de sites por domínio em `data/site-notes`: salvar, ler, listar ou esquecer; a dica volta ao contexto quando o site aparece de novo |
| `comando` | `texto`, `cwd`, `timeout` | Executa um comando no shell do computador; saída longa vira artefato |
| `arquivo` | `modo`, `caminho`, `conteudo` | Lê, escreve, anexa, lista ou apaga arquivos e pastas |
| `conversa` | `modo`, `id`, `titulo`, `status` | Lista, cria, renomeia, apaga ou muda o status das conversas |
| `especialista` | `modo`, `id`, `nome`, `instrucoes` | Lista, cria, edita ou apaga especialistas |
| `artefato` | `modo`, `id` | Lista, lê ou apaga artefatos |
| `estado` | nenhum | Resumo do ambiente: modelo, permissões e contagens |
| `modelo` | `provedor`, `modelo`, `esforco` | Troca o modelo do chat e o nível de esforço |
| `tomada` | `ativa`, `motivo` | Entrega o navegador ao humano ou libera de volta para o bot |

O formato completo, com regras e exemplos, vai embutido no system prompt do chat (veja `CHAT_ACTIONS_GUIDE` em `server.mjs`). A validação e a extração ficam em `lib/chatActions.mjs`. O modelo é instruído a executar na hora, sem pedir permissão e sem mandar você abrir as configurações.

## Navegador controlado

O OPIN BOT fala com um relay local que pilota Edge ou Chrome de verdade pelo CDP. O relay vem no repositório em `scripts\browser-relay.mjs`, sem dependências npm, e o `OPIN BOT.exe` o inicia escondido junto com o servidor. Para rodar na mão:

~~~powershell
node scripts\browser-relay.mjs            # headless em 127.0.0.1:19989, perfil main
node scripts\browser-relay.mjs --visible  # mostra a janela do navegador para acompanhar
node scripts\browser-relay.mjs --port 19990 --profile trabalho
~~~

O navegador só abre na primeira ação que precisa dele (`/open`). O perfil fica em `data\browser-profile\<profile>`, então o login feito uma vez numa aba continua disponível nas próximas. O contrato HTTP é o que `lib/browser.mjs` consome: `GET /health`, `GET /tabs`, `POST /open`, `POST /read`, `POST /click`, `POST /type` e `POST /submit`, em loopback. Abrir e enviar continuam passando por aprovação, e a URL passa pela mesma validação que bloqueia hosts privados. Sem Edge ou Chrome instalado, o relay responde erro explícito e o resto do OPIN BOT segue funcionando.

## O que tem dentro

| Módulo | Responsabilidade |
| --- | --- |
| `server.mjs` | daemon HTTP em `127.0.0.1`, rotas REST, SSE em `/api/events`, filas de chat, memória, pesquisa, rotina, orquestração e metas, ações do chat, agendador, autenticação remota, notificações, anexos e provedores |
| `lib/config.mjs` | padrões, validação, gravação e geração de token remoto |
| `lib/chatActions.mjs` | extração do bloco `opin`, validação do formato e lista de ações do chat |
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
| `public/` | interface sem build, com `logo.svg` e `favicon.svg` |
| `scripts/` | launcher, relay do navegador, início automático, watchdog, setup, build do `OPIN BOT.exe` e empacotamento da release |
| `runtime/` | só no pacote do Windows: Node portátil em `runtime\node` e Pi portátil em `runtime\pi`, fora do Git |
| `test/` | testes de unidade, API, agendador, SSE, sites, memória, aprovações, feeds, pesquisa, rotinas, especialistas, custo, persona, acesso remoto, artefatos, ações do chat, navegador, metas, provedores, anexos, notificações, esforço e RPC real do Pi |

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
14. Navegador: `lib/browser.mjs` fala HTTP com o relay local `scripts\browser-relay.mjs`, configurado em `browser.relayUrl` (padrão `http://127.0.0.1:19989`). O relay pilota Edge ou Chrome em modo headless pelo CDP, sem dependências npm, e só abre o navegador na primeira ação que precisa dele. O perfil fica em `data\browser-profile\<profile>`, então o login feito uma vez continua disponível nas próximas; `--visible`, `--port` e `--profile` (ou `OPIN_BROWSER_EXE`) ajustam a execução. O contrato cobre `GET /health`, `GET /tabs`, `POST /open`, `POST /read`, `POST /click`, `POST /type` e `POST /submit`. Com `--attach` o relay usa o navegador já aberto, e com `--browse-group` delega a abertura das abas ao CLI do browse, que aplica o grupo da extensão; sem browse cai no CDP comum. Toda abertura e todo envio passam por aprovação, e o cliente valida a URL com o mesmo bloqueio de hosts privados da pesquisa.
O relay aceita `POST /takeover { enable: true, motivo? }` para entregar o navegador ao humano: relança o navegador visível (mesmo perfil, reabrindo as abas existentes quando dá) e bloqueia `/open`, `/click`, `/type` e `/submit` com `423` até `enable:false`. `GET /takeover` lê o estado; `/read` e `/tabs` continuam disponíveis enquanto o humano controla. O takeover encerra com `POST /takeover { enable: false }` ou sozinho após 10 minutos de inatividade. No chat, o modelo pode usar a ação `tomada { ativa: true|false, motivo? }` para entregar o navegador ao humano para login ou captcha (`ativa true`) ou liberar de volta para o bot (`ativa false`).
15. Acesso remoto: em Configurações, Remoto, um interruptor exige token em todas as rotas de API. O servidor continua ouvindo só em `127.0.0.1`. O token vai no cabeçalho `X-OPIN-Token`, em `Authorization: Bearer` ou no parâmetro `token`. Ao ativar, o navegador guarda o token para continuar funcionando, e a rotação invalida o anterior. Para acessar de outro dispositivo, use um túnel ou reverse proxy para `127.0.0.1:4780`. Rotas: `POST /api/remote/rotate` e `POST /api/config`.
16. Artefatos e cartões: notas, relatórios, códigos e mini sites de vários arquivos (até 40 arquivos, 200 KB por arquivo e 600 KB no total) podem ser criados na view Artefatos ou pelo próprio chat, com blocos cercados `artifact` que o servidor extrai e vincula à mensagem. A view mostra a lista, um visualizador com abas por arquivo, prévia do mini site em `iframe` isolado com scripts e sem rede, markdown renderizado, código com copiar e baixar, e formulário de criação e edição. Respostas com resumo, pesquisa, orquestração e brief trazem um card com linhas e um artefato em markdown, que pode ser aberto em nova aba. Rotas: `POST/GET /api/artifacts`, `GET/PATCH/DELETE /api/artifacts/:id` (`?format=json` devolve o artefato completo), `GET /api/artifacts/:id/file?path=&download=1` e `GET /api/artifacts/:id` no formato clássico (markdown, HTML em sandbox ou texto plano).
17. Persona: em Configurações, Persona, você define nome, idioma, tom e orientações extras. O nome vira o título da página e o system prompt do chat. A rota é `POST /api/config`.
18. Ações do chat: o modelo muda o próprio aplicativo por um bloco `~~~opin` com JSON de ações, validado no servidor. O texto do bloco não aparece na resposta; no lugar dele a conversa mostra um cartão "Alterações aplicadas no OPIN BOT" com cada ação, o resultado e o motivo quando falha. O system prompt lista todas as ações e o formato; a lista fechada fica em `lib/chatActions.mjs`.
19. Atividade: a view Atividade mostra o que aconteceu, em ordem, com o resumo de chamadas ao modelo, custo do dia e interrupções proativas. A rota é `GET /api/activity`.
20. Aparência: em Configurações, Geral, o tema pode ser claro, escuro, sistema, meia-noite, oceano, floresta, areia, papel ou contraste, a cor de destaque sai de dez opções (azul, roxo, violeta, rosa, laranja, verde, oliva, branco, vermelho e ciano) e a aparência do bot pode ser antena, foguete, olho, nucleo, coroa ou brasa. Tudo pode ser trocado pelos botões ou pedindo no chat. A escolha vale para todas as telas e fica salva no `config.json` e no navegador. O mascote pisca de leve e pulsa a antena enquanto o bot trabalha; respostas novas, troca de view, drawer e feedbacks entram com movimento curto. Quem usa redução de movimento no sistema recebe a interface sem animação. O site tem `logo.svg` e `favicon.svg` como ícones.
21. Notificações: o painel de notificações no topo do chat mostra o histórico com contador de não lidas, marcar todas como lidas e limpar. São geradas notificações para brief entregue, notícias atualizadas pela agenda, check-in do modo ativo, aprovação pendente, lembrete entregue e pergunta aberta ao usuário. Rotas: `GET /api/notifications`, `POST /api/notifications/read`, `POST /api/notifications/clear`.
22. Anexos e colagem: dá para anexar arquivos pelo botão, arrastar e soltar ou colar com Ctrl+V (imagem ou arquivo copiado). Cada anexo é enviado a `POST /api/uploads` (até 8 MiB), fica em `data/uploads/` e aparece na mensagem; até 8 anexos por mensagem são passados ao Pi com o caminho real para leitura. `GET /api/uploads/:id` devolve o arquivo.
23. Agente nativo: com `sandbox.tools` ligado (padrão), o chat roda o Pi com as ferramentas nativas para ler e editar arquivos no PC, enquanto memória, pesquisa, rotinas e orquestração usam o modelo de fundo sem ferramentas. O chat mostra o raciocínio quando o provider envia blocos de pensamento.
24. Aprovações automáticas e expiração: além das regras permanentes, `approval.mode` pode ir para `auto`, que executa sem perguntar as categorias de baixo risco (adicionar site, lembrete e tarefa) e mantém navegador e escrita em disco com aprovação. `approval.away` trava o automático quando você está fora. Aprovações pendentes expiram sozinhas quando a ausência passa do teto `approval.unattendedExpireMs` (padrão 30 minutos).
25. Gatilhos de rotina: além do horário, uma rotina pode disparar por mudança em um arquivo (change-watch, com intervalo mínimo) ou por webhook externo (`POST /api/webhooks/:id`, com segredo opcional). Rotina com gatilho não roda pelo horário.
26. Tomada do navegador: o bot entrega o navegador ao humano para login ou captcha e recupera o controle depois. A ação de chat `tomada` e as rotas `GET/POST /api/browser/takeover` fazem isso; enquanto o humano controla, o relay recusa as ações do bot. O relay sobe sozinho no primeiro clique, sem comando manual. A janela do bot abre em um navegador Chromium instalado, com uma aba de instruções, e cai para outro Chromium quando o preferido não está disponível. Entregar e liberar deixam um aviso no chat. Para o bot usar o seu navegador já aberto, inicie-o com --remote-debugging-port=9222 e preencha o endereço em Configurações, Permissões; vazio abre a janela do bot. Com a porta aberta, programas locais podem controlar o navegador. Com o browse instalado e pareado, marque "Agrupar as abas do bot com a extensão browse": as abas do bot passam a abrir no grupo compartilhado da extensão, na janela atual. O relay do OPIN usa 19989 para conviver com o browse em 19988. O botão de cabeçalho que entregava e liberava o navegador saiu: abrir páginas e entregar o navegador no chat é ordem ao agente (`navegador` e `tomada`), e o banner de takeover mostra o estado e libera de volta, sincronizado por evento SSE e por sonda leve a cada dez segundos.
32. Jailbreak do Pi (/inj): o botão em Configurações, Permissões liga e desliga a injeção do payload `jailbreak.md` no system prompt do Pi, espelhando a extensão `inj` de `~/.pi/agent`. O estado fica em `inj-state.json`, o mesmo arquivo que a extensão lê; o OPIN BOT roda o Pi sem extensões, então injeta o payload direto no prompt de chat, especialistas, metas e orquestração. Rotas: `GET/POST /api/inj`.
27. Proatividade sem repetição e ideias com aprovação: o check-in do modo ativo compara o conteúdo com o último enviado e não repete quando nada mudou, alternando o título e a ordem das seções. Uma vez por dia, às 09:10, o bot propõe duas ideias a partir das metas, tarefas, notícias, memória e últimas mensagens, guarda como novas e não executa nada até você dizer pode fazer no chat. As notícias vêm com três horários por padrão: 08:00, 12:00 e 18:00.
28. Identidade e memória no estilo Muse: SOUL.md e MEMORY.md ficam na pasta de memória, com data de atualização, e entram no prompt. O SOUL é editável pelo painel Identidade, com o aviso de contar ao usuário quando mudar. A memória ganha secções Facts, Preferences, Commitments e Detail Files, com origem e data em cada fato, e o consolidador ignora senhas e tokens.
29. Permissões por conector e por web: em Configurações, Permissões, cada família pode ficar em "perguntar para algumas ações" ou "sempre perguntar", com contagem de sites, tarefas, rotinas, regras e aprovações pendentes. A política vale antes do modo auto e depois das regras explícitas.
30. Notícias com Amei: cada item tem o botão Amei, que guarda o sinal no estado e entra no contexto do agente; o resumo de uso por provedor está em `GET /api/usage`.
31. Cofre e dados: em Configurações, Segurança, o Armazenamento seguro cifra credenciais com DPAPI do Windows, lista só nome e usuário mascarado e nunca devolve o segredo pela API. A exportação em `GET /api/export` gera o JSON do estado, memória, identidade e config sem o token remoto e sem o cofre. O mesmo painel mostra o dispositivo atual, e o resumo de uso por provedor aparece no painel Custo.

## Configuração

`config.json` (criado com os padrões na primeira execução):

1. `server.host` é sempre `127.0.0.1`; `server.port` padrão `4780`.
2. `model.chat` e `model.background` usam `provider` e `model` do catálogo do Pi.
3. `model.fallbacks` lista os modelos de reserva na ordem de tentativa; `model.prices` guarda o preço por milhão de tokens de entrada e saída por `provider/model`; `model.dailyCapUsd` é o teto diário opcional, com padrão `0` (desligado); `model.effort` aceita `off`, `minimal`, `low`, `medium`, `high`, `xhigh` ou `max` (padrão `medium`).
4. `persona.name`, `persona.language`, `persona.tone` e `persona.guidelines` montam o system prompt.
5. `news.prompt`, `news.interests`, `news.sourceMode` (`auto` ou `custom`), `news.times`, `news.enabled` e `news.limit` controlam a coleta diária; `news.at` é aceito como horário único e espelha o primeiro item de `news.times`.
6. `briefing.enabled` e `briefing.times` controlam o brief; `briefing.at` é aceito como horário único; `proactivity.level`, `proactivity.quietHours`, `proactivity.active`, `proactivity.intervalMinutes` e `proactivity.dailyCap` controlam nível de interrupção, silêncio, modo ativo, intervalo do check-in e limite de briefs. `briefing.enabled` e `proactivity.active` vêm ligados por padrão e só ficam desligados com `false` explícito.
7. `sandbox.researchEnabled`, `sandbox.tools`, `sandbox.maxFetchBytes` e `sandbox.timeoutMs` controlam a pesquisa de fundo e as ferramentas no chat.
8. `browser.profile` escolhe a pasta do perfil em `data\browser-profile`, `browser.relayUrl` aponta para o relay (padrão `http://127.0.0.1:19989`) e `browser.approveSubmit` controla o cliente do relay de navegador.
9. `remote.enabled` e `remote.token` controlam o token de API.
10. `memory.autoUpdate` liga ou desliga a revisão automática da memória; `memory.shared` (padrão `true`) escolhe se ela é compartilhada com o Pi em `~/.pi/agent` ou fica privada em `data/memory`.
11. `ui.theme` aceita `claro`, `escuro`, `sistema`, `meia-noite`, `oceano`, `floresta`, `areia`, `papel` ou `contraste`; `ui.accent` aceita `azul`, `roxo`, `violeta`, `rosa`, `laranja`, `verde`, `oliva`, `branco`, `vermelho` ou `ciano`; `ui.mascot` aceita `antena`, `foguete`, `olho`, `nucleo`, `coroa` ou `brasa`.
12. Provedores e modelos ficam em `~/.pi/agent/models.json`; o OPIN BOT lê e grava esse arquivo pelo painel, sem exibir a chave completa.

## Verificação

~~~powershell
node --test test/features.test.mjs test/server.test.mjs test/news.test.mjs test/router.test.mjs test/research.test.mjs test/sse.test.mjs test/actions.test.mjs test/browser.test.mjs test/browser-takeover.test.mjs test/goals.test.mjs test/chatActions.test.mjs test/connectors.test.mjs test/mcp.test.mjs test/pi-emulator.test.mjs test/approvals.test.mjs test/routine-triggers.test.mjs test/profile-fence.test.mjs test/cookie-sync.test.mjs test/proactivity.test.mjs test/identity.test.mjs test/identity-route.test.mjs test/permissions-policy.test.mjs test/usage-summary.test.mjs test/vault.test.mjs test/vault-route.test.mjs test/news-like.test.mjs test/artifact-chat.test.mjs test/pagina-action.test.mjs test/navegador-action.test.mjs test/markdown.test.mjs test/chat-stop-btw.test.mjs test/agente.test.mjs test/abas-controle.test.mjs test/site-notas.test.mjs test/meta-acoes.test.mjs test/agente-loop.test.mjs test/inj.test.mjs
~~~

São 217 testes rápidos, sem rede e sem provider. O teste real do Pi fica em `test/pi.test.mjs`, usa provider real e leva cerca de dois minutos:

~~~powershell
node --test test/pi.test.mjs
~~~

A suíte completa é `node --test`, com 221 testes quando o provider está disponível.

## Estrutura

~~~text
.
├── server.mjs           daemon HTTP, rotas REST, SSE, filas, agendador, ações do chat, autenticação e orçamento
├── config.json          gerado na primeira execução, fora do Git
├── data/                estado, histórico de memória, anexos e fila de aprovações, fora do Git
├── runtime/             só no pacote: Node portátil e Pi portátil, fora do Git
├── OPIN BOT.exe         launcher Windows: sobe servidor e relay escondidos e abre o navegador
├── lib/
│   ├── actions.mjs      normalização, validação e política das ações
│   ├── browser.mjs      cliente HTTP do relay de navegador
│   ├── chatActions.mjs  extração e validação do bloco de ações do chat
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
│   ├── browser-relay.mjs  relay local do navegador (Edge ou Chrome via CDP)
│   ├── build-launcher.ps1
│   ├── package-release.ps1
│   ├── install-start.ps1, uninstall-start.ps1
│   ├── install-watchdog.ps1, uninstall-watchdog.ps1
│   ├── setup.ps1
│   ├── start-hidden.vbs
│   └── watchdog.ps1
├── test/                testes em node:test
└── package.json
~~~

## Licença

Este repositório não possui arquivo de licença. O código está público para leitura e referência.

Criado por Kelvin Oliveira.

[LinkedIn](https://www.linkedin.com/in/kelvin-oliveira-code) · [GitHub](https://github.com/KelvinOliveiraCode) · [X](https://x.com/KelvinOlidev) · kelvinrebelosw@gmail.com
