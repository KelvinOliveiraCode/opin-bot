// Definições de ferramentas (ações de chat) do OPIN BOT.
// Extraído da descrição das ações em CHAT_ACTIONS_GUIDE (lib/prompts.mjs).
// Nomes, descrições e esquemas de entrada das ações que o modelo pode pedir
// pelo bloco ~~~opin. Execução e autorização continuam em server.mjs
// (applyChatActions, proposeApproval, actionPolicy).

export const CHAT_ACTION_TOOLS = [
  {
    name: "tema",
    description: "Muda o tema e a cor da interface do aplicativo.",
    inputSchema: {
      type: "object",
      properties: {
        tema: {
          type: "string",
          enum: ["claro", "escuro", "sistema", "meia-noite", "oceano", "floresta", "areia", "papel", "contraste"],
          description: "tema: claro, escuro, sistema, meia-noite, oceano, floresta, areia, papel ou contraste"
        },
        cor: {
          type: "string",
          enum: ["azul", "roxo", "violeta", "rosa", "laranja", "verde", "oliva", "branco", "vermelho", "ciano"],
          description: "cor: azul, roxo, violeta, rosa, laranja, verde, oliva, branco, vermelho ou ciano"
        }
      }
    }
  },
  {
    name: "aparencia",
    description: "Muda o mascote da interface.",
    inputSchema: {
      type: "object",
      properties: {
        mascote: {
          type: "string",
          enum: ["antena", "foguete", "olho", "nucleo", "coroa", "brasa"],
          description: "mascote: antena, foguete, olho, nucleo, coroa ou brasa"
        }
      },
      required: ["mascote"]
    }
  },
  {
    name: "nome",
    description: "Define o nome do assistente.",
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string", description: "nome do assistente" }
      },
      required: ["nome"]
    }
  },
  {
    name: "tom",
    description: "Define o tom de resposta do assistente.",
    inputSchema: {
      type: "object",
      properties: {
        tom: { type: "string", description: "tom de resposta" }
      },
      required: ["tom"]
    }
  },
  {
    name: "idioma",
    description: "Define o idioma do assistente.",
    inputSchema: {
      type: "object",
      properties: {
        idioma: { type: "string", description: "idioma de resposta" }
      },
      required: ["idioma"]
    }
  },
  {
    name: "orientacoes",
    description: "Define orientações do usuário para o assistente.",
    inputSchema: {
      type: "object",
      properties: {
        texto: { type: "string", description: "texto das orientações" }
      },
      required: ["texto"]
    }
  },
  {
    name: "aba",
    description: "Abre uma aba da interface.",
    inputSchema: {
      type: "object",
      properties: {
        nome: {
          type: "string",
          enum: ["conversa", "artefatos", "noticias", "memoria", "metas", "ideias", "sites", "aprovacoes", "pesquisa", "atividade", "config"],
          description: "aba: conversa, artefatos, noticias, memoria, metas, ideias, sites, aprovacoes, pesquisa, atividade ou config"
        }
      },
      required: ["nome"]
    }
  },
  {
    name: "noticias",
    description: "Atualiza a configuração de notícias.",
    inputSchema: {
      type: "object",
      properties: {
        ativo: { type: "boolean", description: "ativa ou desativa notícias" },
        prompt: { type: "string", description: "prompt de busca de notícias" },
        interesses: { type: "string", description: "interesses para notícias" },
        horario: { type: "string", description: "horário de busca" },
        horarios: { type: "array", items: { type: "string" }, description: "horários de busca" },
        limite: { type: "number", description: "limite de notícias (3 a 30)" }
      }
    }
  },
  {
    name: "noticias_buscar",
    description: "Faz uma busca de notícias agora.",
    inputSchema: {
      type: "object",
      properties: {
        consulta: { type: "string", description: "consulta de busca" },
        interesses: { type: "string", description: "interesses para a busca" }
      }
    }
  },
  {
    name: "pagina",
    description: "Abre uma página http ou https, extrai o texto legível e guarda nos artefatos.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "endereço da página" }
      },
      required: ["url"]
    }
  },
  {
    name: "navegador",
    description: "Abre uma URL no navegador do usuario, numa aba visivel.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "endereco http ou https" }
      },
      required: ["url"]
    }
  },
  {
    name: "abas",
    description:
      "Controla abas e paginas do navegador: lista, fecha, navega, le, clica, digita, pressiona tecla, rola, espera, busca texto, extrai itens, seleciona opcoes, executa JavaScript ou tira foto.",
    inputSchema: {
      type: "object",
      properties: {
        modo: {
          type: "string",
          enum: [
            "listar",
            "fechar",
            "navegar",
            "executar",
            "ler",
            "clicar",
            "digitar",
            "tecla",
            "rolar",
            "esperar",
            "buscar",
            "extrair",
            "selecionar",
            "foto"
          ],
          description: "operacao"
        },
        tab: { type: "string", description: "id da aba" },
        id: { type: "string", description: "id da aba (alias de tab)" },
        ids: { type: "array", items: { type: "string" }, description: "ids de abas para fechar" },
        grupo: { type: "string", description: "grupo de abas, ex.: OPIN BOT" },
        manter_grupo: { type: "boolean", description: "ao fechar, mantem as abas do grupo informado" },
        url: { type: "string", description: "URL para navegar ou condicao de espera" },
        expressao: { type: "string", description: "JavaScript para executar na aba" },
        seletor: { type: "string", description: "seletor CSS do elemento" },
        ref: { type: "string", description: "ref de snapshot (ex.: e12), tem prioridade sobre seletor" },
        texto: { type: "string", description: "texto para digitar, buscar ou esperar" },
        tecla: { type: "string", description: "tecla ou atalho: Enter, Escape, Tab, Control+A" },
        ate: { type: "string", enum: ["topo", "fundo"], description: "ao rolar, vai para o topo ou o fim" },
        deltaY: { type: "number", description: "ao rolar, pixels para descer (positivo) ou subir (negativo)" },
        timeout: { type: "number", description: "ao esperar, milissegundos (1000 a 30000)" },
        anexar: { type: "boolean", description: "ao digitar, acrescenta em vez de substituir" },
        submit: { type: "boolean", description: "ao digitar, pressiona Enter depois" },
        valores: { type: "array", items: { type: "string" }, description: "ao selecionar, valores ou rotulos das opcoes" }
      },
      required: ["modo"]
    }
  },
  {
    name: "site_anotar",
    description:
      "Guarda dicas de como usar um site para as proximas vezes: salvar, ler, listar ou esquecer. Dica, nao regra.",
    inputSchema: {
      type: "object",
      properties: {
        modo: {
          type: "string",
          enum: ["salvar", "ler", "listar", "esquecer"],
          description: "operacao"
        },
        site: { type: "string", description: "dominio do site, ex.: youtube.com" },
        tab: { type: "string", description: "id da aba aberta; o site e derivado da URL dela" },
        texto: { type: "string", description: "dica a salvar: como buscar, logar, seletores uteis, passos" }
      },
      required: ["modo"]
    }
  },
  {
    name: "comando",
    description: "Executa um comando no shell do computador e devolve a saida.",
    inputSchema: {
      type: "object",
      properties: {
        texto: { type: "string", description: "linha de comando a executar" },
        cwd: { type: "string", description: "pasta de trabalho, opcional" },
        timeout: { type: "number", description: "tempo limite em ms (1000 a 120000)" }
      },
      required: ["texto"]
    }
  },
  {
    name: "arquivo",
    description: "Le, escreve, anexa, lista ou apaga arquivos e pastas do computador.",
    inputSchema: {
      type: "object",
      properties: {
        modo: { type: "string", enum: ["ler", "escrever", "anexar", "listar", "apagar"], description: "operacao" },
        caminho: { type: "string", description: "caminho do arquivo ou pasta" },
        conteudo: { type: "string", description: "conteudo para escrever ou anexar" }
      },
      required: ["modo", "caminho"]
    }
  },
  {
    name: "conversa",
    description: "Gerencia as conversas do chat: listar, criar, renomear, apagar ou mudar status.",
    inputSchema: {
      type: "object",
      properties: {
        modo: { type: "string", enum: ["listar", "criar", "renomear", "apagar", "status"], description: "operacao" },
        id: { type: "string", description: "id da conversa" },
        titulo: { type: "string", description: "titulo da conversa" },
        status: { type: "string", description: "ociosa, em andamento, aguardando você ou concluída" }
      },
      required: ["modo"]
    }
  },
  {
    name: "especialista",
    description: "Gerencia os especialistas do OPIN BOT: listar, criar, editar ou apagar.",
    inputSchema: {
      type: "object",
      properties: {
        modo: { type: "string", enum: ["listar", "criar", "editar", "apagar"], description: "operacao" },
        id: { type: "string", description: "id do especialista" },
        nome: { type: "string", description: "nome do especialista" },
        instrucoes: { type: "string", description: "instrucoes do especialista" }
      },
      required: ["modo"]
    }
  },
  {
    name: "artefato",
    description: "Lista, le ou apaga artefatos salvos.",
    inputSchema: {
      type: "object",
      properties: {
        modo: { type: "string", enum: ["listar", "ler", "apagar"], description: "operacao" },
        id: { type: "string", description: "id do artefato" }
      },
      required: ["modo"]
    }
  },
  {
    name: "estado",
    description: "Mostra um resumo do ambiente do OPIN BOT: modelo, permissoes e contagens.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "modelo",
    description: "Troca o modelo do chat e o nivel de esforco.",
    inputSchema: {
      type: "object",
      properties: {
        provedor: { type: "string", description: "id do provedor" },
        modelo: { type: "string", description: "id do modelo" },
        esforco: { type: "string", enum: ["off", "minimal", "low", "medium", "high", "xhigh", "max"], description: "nivel de esforco" }
      }
    }
  },
  {
    name: "feed_adicionar",
    description: "Adiciona um feed de notícias.",
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string", description: "nome do feed" },
        url: { type: "string", description: "URL do feed" }
      }
    }
  },
  {
    name: "feed_remover",
    description: "Remove um feed de notícias.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "id do feed" },
        nome: { type: "string", description: "nome do feed" },
        url: { type: "string", description: "URL do feed" }
      }
    }
  },
  {
    name: "site_adicionar",
    description: "Adiciona um site acompanhado pelo assistente.",
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string", description: "nome do site" },
        url: { type: "string", description: "URL do site" },
        proposito: { type: "string", description: "propósito do site" }
      }
    }
  },
  {
    name: "site_remover",
    description: "Remove um site acompanhado.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "id do site" },
        nome: { type: "string", description: "nome do site" },
        url: { type: "string", description: "URL do site" }
      }
    }
  },
  {
    name: "pesquisa",
    description: "Faz uma pesquisa web agora e devolve o resultado na aba Pesquisa.",
    inputSchema: {
      type: "object",
      properties: {
        consulta: { type: "string", description: "consulta de pesquisa" }
      },
      required: ["consulta"]
    }
  },
  {
    name: "tarefa",
    description: "Adiciona uma tarefa.",
    inputSchema: {
      type: "object",
      properties: {
        texto: { type: "string", description: "texto da tarefa" }
      },
      required: ["texto"]
    }
  },
  {
    name: "meta",
    description: "Cria, lista, conclui, reabre, atualiza ou apaga metas.",
    inputSchema: {
      type: "object",
      properties: {
        modo: {
          type: "string",
          enum: ["criar", "listar", "concluir", "reabrir", "atualizar", "apagar"],
          description: "operacao; padrao criar quando vem titulo"
        },
        titulo: { type: "string", description: "titulo da meta (criar) ou para achar a meta (concluir, reabrir, atualizar)" },
        detalhe: { type: "string", description: "detalhe da meta" },
        id: { type: "string", description: "id da meta" },
        ids: { type: "array", items: { type: "string" }, description: "ids de metas para concluir, reabrir, atualizar ou apagar" },
        progresso: { type: "number", description: "progresso em % (0 a 100)" }
      }
    }
  },
  {
    name: "ideia",
    description: "Registra uma ideia.",
    inputSchema: {
      type: "object",
      properties: {
        texto: { type: "string", description: "texto da ideia" }
      },
      required: ["texto"]
    }
  },
  {
    name: "lembrete",
    description: "Cria um lembrete.",
    inputSchema: {
      type: "object",
      properties: {
        texto: { type: "string", description: "texto do lembrete" },
        quando: { type: "string", description: "horário ou data do lembrete" }
      },
      required: ["texto"]
    }
  },
  {
    name: "rotina",
    description: "Cria uma rotina recorrente.",
    inputSchema: {
      type: "object",
      properties: {
        titulo: { type: "string", description: "título da rotina" },
        instrucao: { type: "string", description: "instrução da rotina" },
        horario: { type: "string", description: "horário de execução" },
        dias: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 }, description: "dias da semana (0 a 6)" },
        ativo: { type: "boolean", description: "ativa ou desativa a rotina" }
      },
      required: ["titulo"]
    }
  },
  {
    name: "memoria",
    description: "Atualiza a memória do usuário ou esquece um termo.",
    inputSchema: {
      type: "object",
      properties: {
        principal: { type: "string", description: "memória principal" },
        temporaria: { type: "string", description: "memória temporária" },
        esquecer: { type: "string", description: "termo a esquecer" }
      }
    }
  },
  {
    name: "memoria_compartilhada",
    description: "Ativa ou desativa o compartilhamento de memória com o Pi.",
    inputSchema: {
      type: "object",
      properties: {
        ativo: { type: "boolean", description: "compartilhar memória com o Pi" }
      },
      required: ["ativo"]
    }
  },
  {
    name: "proatividade",
    description: "Atualiza a configuração de proatividade.",
    inputSchema: {
      type: "object",
      properties: {
        ativo: { type: "boolean", description: "ativa ou desativa proatividade" },
        nivel: { type: "string", enum: ["baixo", "normal", "alto"], description: "nível: baixo, normal ou alto" },
        intervalo: { type: "number", description: "intervalo em minutos (1 a 1440)" },
        teto: { type: "number", description: "teto diário de custo em dólares (0 a 20)" }
      }
    }
  },
  {
    name: "briefing",
    description: "Atualiza a configuração de briefing.",
    inputSchema: {
      type: "object",
      properties: {
        ativo: { type: "boolean", description: "ativa ou desativa o briefing" },
        horario: { type: "string", description: "horário do briefing" }
      }
    }
  },
  {
    name: "tomada",
    description: "Entrega o navegador ao humano para login/captcha (ativa true) ou libera para o bot (ativa false).",
    inputSchema: {
      type: "object",
      properties: {
        ativa: { type: "boolean", description: "controle humano ativo ou liberado" },
        motivo: { type: "string", description: "motivo da tomada" }
      },
      required: ["ativa"]
    }
  }
];

export function getChatActionTool(name) {
  return CHAT_ACTION_TOOLS.find((tool) => tool.name === name) || null;
}

export function chatActionNames() {
  return CHAT_ACTION_TOOLS.map((tool) => tool.name);
}
