# OPIN BOT

Assistente pessoal local que usa o Pi Coding Agent como motor de raciocínio. O Pi no terminal continua sendo o agente de código; o OPIN BOT é um daemon com interface web própria, conversa principal e conversas paralelas, memória em arquivos, notícias diárias, metas, ideias e um registro dos sites que o bot usa.

Código: https://github.com/KelvinOliveiraCode/opin-bot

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

## O que tem dentro

1. `server.mjs`: daemon HTTP em `127.0.0.1`, rotas REST, SSE em `/api/events`, filas do chat e da memória, notícias e agendador.
2. `lib/config.mjs`: configuração com padrões e validação. Fica em `config.json` e pode ser editada pela tela de Configurações ou à mão.
3. `lib/store.mjs`: estado em `data\state.json` com a conversa principal, as paralelas, metas, ideias, sites e notícias; leitura e escrita direta de `~\.pi\agent\memory.md` e `memorytemp.md`.
4. `lib/pi.mjs`: cliente RPC do Pi por subprocesso, com streaming de `text_delta`, sessão persistente por conversa e parada limpa. Também lê o catálogo de modelos com `pi --list-models`.
5. `lib/news.mjs`: busca notícias no Google News RSS a partir do prompt de busca e dos interesses, com fallback para G1 e Hacker News, e informa quais fontes foram consultadas.
6. `public/`: interface sem build e sem dependências. Rail lateral no desktop que vira barra inferior no celular, mascote no lugar da letra, animações curtas com respeito a `prefers-reduced-motion`, e views de chat, notícias, memória, metas, ideias, sites e configurações.
7. `scripts/`: launcher escondido, início automático e fonte C# mais script que compilam o `OPIN BOT.exe`.
8. `test/`: testes de unidade, API, agendador, SSE, sites, memória e RPC real do Pi.

## Comportamento

1. Conversas: a principal é a sessão `opin-bot-main`. O botão no topo do chat abre o drawer com a principal, as conversas paralelas, busca e o botão de criar uma nova. Cada paralela tem histórico próprio, sessão própria do Pi (`opin-bot-<id>`) e título gerado pela primeira mensagem; a memória é compartilhada entre todas.
2. Memória: depois de cada resposta, o modelo de fundo (`model.background`) revisa `memory.md` e `memorytemp.md`, preservando os marcadores, e grava o resultado. A tela de Memória permite editar os dois textos à mão, ver as últimas revisões, ver o caminho completo dos arquivos, abrir o conteúdo bruto em nova aba por `/api/memory/raw/main` ou `/api/memory/raw/temp` e conferir o texto bruto dentro da própria tela. Em Configurações, Memória, um interruptor liga ou desliga a revisão automática.
3. Sites: a view Sites guarda os endereços que o bot usa. Toda coleta de notícias registra as fontes consultadas com contagem de usos e último uso. Também é possível cadastrar um site à mão com nome, endereço e finalidade, e excluir qualquer item. As rotas são `POST /api/sites` e `DELETE /api/sites/:id`.
4. Modelos: em Configurações, Modelos, dois pares de selects dependentes escolhem provider e modelo do chat e do fundo a partir do catálogo do Pi, com botão para recarregar a lista. Trocar o modelo do chat encerra o processo do Pi para que a próxima mensagem use o novo modelo.
5. Aparência: em Configurações, Geral, o tema pode ser claro, escuro ou sistema e a cor de destaque sai de oito opções. A escolha vale para todas as telas e fica salva no `config.json` e no navegador. O mascote pisca de leve e pulsa a antena enquanto o bot trabalha; respostas novas, troca de view, drawer e feedbacks entram com movimento curto. Quem usa redução de movimento no sistema recebe a interface sem animação.
6. As notícias diárias rodam uma vez por dia no horário configurado, e também pelo botão "Buscar agora".
7. O agendador entrega lembretes vencidos como mensagens do bot na conversa principal.
8. Metas aceitam progresso, conclusão, arquivamento e exclusão; ideias podem ser aceitas ou dispensadas.

## Configuração

`config.json`:

1. `server.host` é sempre `127.0.0.1`; `server.port` padrão `4780`.
2. `model.chat` e `model.background` usam `provider` e `model` do catálogo do Pi.
3. `news.prompt`, `news.interests`, `news.at`, `news.enabled` e `news.limit` controlam a coleta diária.
4. `memory.autoUpdate` liga ou desliga a revisão automática da memória; `memory.mode` fica reservado.
5. `ui.theme` aceita `claro`, `escuro` ou `sistema`; `ui.accent` aceita `azul`, `roxo`, `violeta`, `rosa`, `laranja`, `verde`, `oliva` ou `branco`.
6. `proactivity`, `browser` e `briefing` ficam reservados para as próximas fases.

## Limites conhecidos

1. O browser ainda não está conectado às ferramentas do bot nesta versão; a configuração `browser` já existe.
2. Aprovações e cartões de ação externa ainda não têm tela.
3. As notícias vêm de RSS com o prompt e os interesses; não há resumo autoral por modelo nesta versão.
4. A revisão automática grava `main` e `temp`, sem promover o conteúdo temporário para o principal; essa curadoria é feita à mão na tela de Memória.
5. Excluir uma conversa paralela apaga o histórico no bot, mas não remove o arquivo de sessão do Pi em `~\.pi\agent\sessions`.
6. O registro de sites grava automaticamente as fontes de notícias consultadas; os sites cadastrados à mão ficam guardados para as próximas fases e ainda não são usados pelo bot.
7. Gmail, redes sociais, Telegram, compras e artefatos ficam para as próximas fases.
