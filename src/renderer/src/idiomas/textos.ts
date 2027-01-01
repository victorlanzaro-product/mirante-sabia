import { STAGE_NAMES } from '../stage-names'
import { en } from './en'

export type Language = 'pt-BR' | 'en'

/** Cada idioma com o próprio nome: quem não lê a tela atual ainda acha o seu. */
export const LANGUAGES: ReadonlyArray<{ id: Language; label: string }> = [
  { id: 'pt-BR', label: 'Português' },
  { id: 'en', label: 'English' }
]

export const DEFAULT_LANGUAGE: Language = 'pt-BR'

const pt = {
  top: {
    tabsLabel: 'Áreas do projeto',
    tabs: { ade: 'Trabalho', office: 'Escritório' },
    demo: 'Dados fictícios',
    project: (name: string) => `Projeto ${name}`,
    nextRequest: (shortcut: string) => `Ir para o próximo pedido (${shortcut})`,
    requests: (count: number) => `${count} ${count === 1 ? 'pedido' : 'pedidos'}`,
    activity: 'Atividade',
    settings: 'Configurações'
  },
  language: {
    title: 'Idioma',
    meta: 'Vale para este computador e fica salvo',
    note: 'A tradução para o inglês está em andamento: algumas telas ainda aparecem em português. O idioma do Mirante não muda o seu código.'
  },
  tools: {
    ready: (version?: string) => version ? `pronto (${version})` : 'pronto',
    simulated: 'pronto (simulado)',
    missing: 'não encontrei no computador. Para instalar:',
    signedOut: 'falta entrar com a sua conta:',
    outdated: (path?: string) => path ? `versão antiga. O Mirante usa a cópia em ${path}. Para atualizar essa cópia:` : 'versão antiga. Para atualizar:',
    failed: 'não consegui verificar. Confira de novo; se continuar, abra a ferramenta no terminal para ver o que acontece.',
    checking: 'verificando…',
    unchecked: 'ainda não verificado',
    desktopOnly: 'dá para verificar no app desktop',
    readOnly: 'Só conversa e leitura por enquanto.',
    marks: { ready: 'pronto', todo: 'precisa de ação', failed: 'com erro', checking: 'verificando', desktopOnly: 'só no app desktop' },
    copy: 'Copiar',
    copied: 'Copiado',
    openInTerminal: 'Abrir no terminal'
  },
  git: {
    missing: 'Falta o Git neste computador. É ele que guarda cada versão do projeto e separa o trabalho dos agentes da sua pasta. Rode este comando no Terminal do Mac:',
    missingWindows: 'Falta o Git neste computador. É ele que guarda cada versão do projeto e separa o trabalho dos agentes da sua pasta. Instale o Git for Windows:',
    after: 'Uma janela da Apple vai pedir para instalar. Quando ela terminar, volte aqui. Não precisa reabrir o Mirante.',
    afterWindows: 'Baixe o instalador, conclua a instalação e volte aqui. Não precisa reabrir o Mirante.',
    downloadWindows: 'Abrir a página do Git for Windows',
    recheck: 'Conferir de novo',
    checking: 'Conferindo…',
    still: 'Ainda não encontrei o Git. Se a instalação estiver em andamento, espere terminar e confira de novo.'
  },
  review: {
    adjustNotice: 'Ao pedir ajustes, o agente volta a trabalhar na hora e usa a sua conta de IA.'
  },
  office: {
    agents: 'agentes',
    agentsEmpty: 'agentes · converse com o Mirante para começar',
    active: 'ativos',
    freePlaces: (count: number): string => count === 1 ? 'lugar livre' : 'lugares livres',
    filterLabel: 'Filtrar lugares do Escritório',
    all: 'Todos',
    working: STAGE_NAMES.doing as string,
    waiting: STAGE_NAMES.needsYou as string,
    clearings: 'Clareiras do Escritório',
    clearing: (number: number) => `Clareira ${number}`,
    freePlace: 'Lugar livre',
    create: '+ Criar agente',
    createHere: 'Criar agente neste lugar livre',
    waitingLongest: 'espera você há mais tempo',
    closePanel: 'Fechar painel',
    idleTitle: 'Me diga o que você precisa',
    idleSubtitle: 'Começar conversa com o Mirante'
  },
  privacy: {
    title: 'Privacidade e feedback',
    subtitle: 'O que fica no seu computador, o que sai dele e como falar com a gente.',
    tabs: { privacy: 'Privacidade', feedback: 'Feedback' },
    lead: 'O Mirante não coleta nada. Seu código, suas conversas, suas senhas e os nomes dos seus projetos não chegam até nós.',
    demoOnly: 'Disponível no app instalado.',
    retry: 'Tentar de novo',
    factsTitle: 'Para onde vai cada coisa',
    /** `strong` é a parte que não pode passar despercebida. */
    facts: [
      { title: 'Seu código', before: 'Fica na pasta do projeto. Quando um agente trabalha, ', strong: 'trechos vão para a IA que você conectou', after: '.' },
      { title: 'Suas conversas', before: 'O histórico fica neste computador. O que você escreve ', strong: 'vai para a IA que você conectou', after: ', então não cole senhas na conversa.' },
      { title: 'Contas e senhas', before: 'Você entra na sua conta pela própria ferramenta de IA. O Mirante não vê nem guarda a senha.' },
      { title: 'Histórico', before: 'Fica só neste computador. Você pode ver e apagar.' },
      { title: 'GitHub', before: 'Quando você pede para baixar, enviar ou publicar um projeto, com a sua conta. Se você abrir um pedido de revisão (PR) pelo Mirante, ele confere sozinho o andamento desse PR até ele ser fechado.' }
    ] as ReadonlyArray<{ title: string; before: string; strong?: string; after?: string }>,
    ai: {
      title: 'IAs conectadas agora',
      meta: 'Recebem conversas e trechos de código',
      text: 'Cada empresa trata o que recebe pelas regras dela.',
      rules: (company: string) => `Ler as regras da ${company}`,
      rulesError: 'Não consegui abrir o navegador. As regras ficam neste endereço:',
      loading: 'Conferindo as IAs conectadas…',
      noneTitle: 'Nenhuma IA conectada',
      noneText: 'Por enquanto, nenhuma conversa e nenhum código sai deste computador.',
      noneAction: 'Conectar uma IA',
      errorTitle: 'Não consegui conferir quais IAs estão conectadas',
      errorText: 'O que está escrito acima continua valendo.'
    },
    data: {
      title: 'Seus dados neste computador',
      history: 'Histórico deste projeto',
      historyText: 'Conversas, tarefas e auditoria.',
      openFolder: 'Abrir a pasta',
      openFolderError: 'Não consegui abrir a pasta.',
      delete: 'Apagar histórico…',
      deleteBlocked: 'Pare o trabalho em andamento para apagar.',
      confirmTitle: (project: string) => `Apagar o histórico de ${project}?`,
      confirmText: 'As conversas, as tarefas e a auditoria deste projeto somem do Mirante. Seu código não muda. Não dá para desfazer.',
      confirmPending: (count: number) => count === 1
        ? '1 entrega ainda não entrou no projeto. A pasta dela continua no computador, mas o Mirante deixa de mostrar essa entrega.'
        : `${count} entregas ainda não entraram no projeto. As pastas delas continuam no computador, mas o Mirante deixa de mostrar essas entregas.`,
      confirmYes: 'Apagar histórico',
      confirmNo: 'Manter',
      deleting: 'Apagando…',
      deleted: 'Histórico apagado. Seu código não mudou.',
      oldCopiesTitle: 'Uma cópia antiga ainda pode ter este texto.',
      oldCopiesBefore: 'Ela fica na pasta de dados e também pode guardar o histórico de outros projetos, por isso eu não apago sozinho. Para ver ou apagar, abra a pasta e procure:',
      oldCopiesAfter: 'O histórico saiu do Mirante e seu código não mudou. A cópia continua na pasta de dados e também pode guardar o histórico de outros projetos. Para ver ou apagar, abra a pasta e procure:',
      busyTitle: 'Ainda há trabalho em andamento',
      busyText: 'Nada foi apagado. Pare os agentes, espere a resposta do Mirante e o fim de envios, conferências de PR e integrações, e feche os terminais deste projeto. Depois tente de novo.',
      errorTitle: 'Não consegui apagar o histórico',
      errorText: 'Ele continua inteiro neste computador. Feche outras janelas do Mirante e tente de novo.'
    },
    feedback: {
      lead: 'Conte um problema ou uma ideia. Nada sai antes de você ver o texto e clicar para enviar.',
      kind: 'O que é?',
      problem: 'Um problema',
      idea: 'Uma ideia',
      field: 'Conte com suas palavras',
      hint: 'Até 2.000 caracteres. Não escreva senhas nem dados de clientes.',
      placeholder: 'Ex.: cliquei em aprovar e a tela ficou parada.',
      versions: 'Incluir a versão do Mirante e do macOS',
      versionsHint: 'Ajuda a encontrar o problema.',
      next: 'Ver antes de enviar',
      empty: 'Escreva pelo menos uma frase para continuar.',
      prepareError: 'Não consegui preparar o texto. Nada foi enviado. Tente de novo.'
    },
    review: {
      title: 'É só isto que vai sair',
      text: 'Confira o texto. Se algo não deve ir, volte e mude.',
      masked: (count: number) => count === 1 ? 'Escondi 1 trecho que parece senha' : `Escondi ${count} trechos que parecem senha`,
      maskedText: 'Confira se sobrou algo que não deve ser público.',
      publicTitle: 'O relato é público',
      publicText: 'Ele vai para a página do Mirante no GitHub, com o nome da sua conta de lá. O texto sai do seu computador quando você clicar em Abrir no GitHub. Ele só é publicado quando você confirmar lá.',
      back: 'Voltar e mudar',
      copy: 'Copiar texto',
      copied: 'Copiado',
      copyError: 'Não consegui copiar. Selecione o texto acima e copie.',
      open: 'Abrir no GitHub'
    },
    sent: {
      title: 'Falta confirmar no GitHub',
      text: 'Abri a página no navegador com o seu texto. Entre na sua conta e confirme lá para publicar. Se desistir, é só fechar a página.',
      pasteTitle: 'Falta colar e confirmar no GitHub',
      pasteText: 'O texto é longo demais para ir junto com a página, então eu copiei para você. Entre na sua conta, cole o texto no campo e confirme lá para publicar. Se desistir, é só fechar a página.',
      again: 'Abrir de novo',
      another: 'Escrever outro'
    },
    openError: {
      title: 'Não consegui abrir o navegador',
      text: 'Nada foi enviado e o seu texto continua aqui. Copie e cole nesta página do GitHub:'
    }
  },
  onboarding: {
    steps: { tool: 'Ferramenta', project: 'Projeto', team: 'Time', request: 'Primeiro pedido' },
    titles: {
      tool: 'Oi! Eu sou o Mirante.',
      project: 'Em qual projeto vamos trabalhar?',
      team: 'Este é o seu time.',
      request: 'O que vamos fazer primeiro?'
    },
    progress: (position: number, total: number, step: string) => `Etapa ${position} de ${total}: ${step}`,
    stepDone: '(pronto)',
    next: 'Continuar',
    skip: 'Pular por enquanto',
    tool: {
      intro: 'Você diz o que precisa. Eu organizo, um agente faz, outro revisa e nada entra no projeto sem a sua aprovação.',
      found: (tool: string) => `Achei o ${tool} neste computador.`,
      searching: 'Procurando as ferramentas de IA neste computador…',
      missing: 'Falta conectar uma ferramenta de IA. Copie o comando, rode no terminal e depois clique em Conferir de novo.',
      others: 'Ver outras ferramentas',
      checking: 'Conferindo…',
      recheck: 'Conferir de novo',
      demo: 'Ver demonstração'
    },
    project: {
      unnamed: 'Projeto',
      open: (name: string) => `${name} está aberto.`,
      notGit: 'Essa pasta não usa Git. Escolha a pasta principal de um projeto que já use. Eu não ligo o Git sozinho.',
      choose: 'Escolha uma pasta que já use Git. Cada agente trabalha numa cópia separada, e a sua pasta só muda quando você aprovar.',
      chooseFolder: 'Escolher pasta',
      chooseOther: 'Escolher outra pasta',
      download: 'Baixar um projeto do GitHub'
    },
    team: {
      developer: 'Desenvolvedor',
      developerJob: 'Faz a mudança e escreve o teste.',
      reviewer: 'Revisor',
      reviewerJob: 'Confere antes de chegar em você.',
      findingTool: 'Procurando a ferramenta…',
      defaultModel: (tool: string) => `modelo padrão do ${tool}`,
      testBefore: 'Antes da revisão, rodo',
      testAfter: 'no seu computador.',
      noTest: 'Sem um comando de teste, o Revisor recebe a entrega sem prova de que ela funciona.',
      notGit: 'Esta pasta não usa Git, então o teste não roda antes da revisão.',
      adjust: 'Ajustar',
      reviewLegend: 'Quando o Revisor entra',
      reviewAsNeeded: 'Quando fizer sentido',
      reviewAsNeededDetail: 'O Mirante decide no plano se outro agente confere.',
      reviewAlways: 'Em toda entrega',
      reviewAlwaysDetail: 'Outro agente confere tudo antes de chegar a você.',
      preparing: 'Preparando…',
      start: 'Começar'
    },
    request: {
      intro: 'Escolha uma sugestão ou escreva do seu jeito. Se for mexer no código, eu mostro o plano antes.',
      ideasLabel: 'Sugestões para começar',
      /** Sugestões fixas: não gastam IA antes de a pessoa enviar. */
      ideas: [
        'Me explique como este projeto está organizado',
        'Faça uma melhoria pequena e segura, com teste',
        'Crie um teste para uma parte sem cobertura'
      ],
      field: 'Seu pedido',
      send: 'Enviar'
    }
  }
}

/** O português define o formato; faltar ou sobrar uma chave em outro idioma quebra o typecheck. */
export type Texts = typeof pt

export const TEXTS: Record<Language, Texts> = { 'pt-BR': pt, en }

export const isLanguage = (value: unknown): value is Language => LANGUAGES.some(({ id }) => id === value)
