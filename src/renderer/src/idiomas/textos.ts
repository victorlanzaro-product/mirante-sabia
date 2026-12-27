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
  review: {
    adjustNotice: 'Ao pedir ajustes, o agente volta a trabalhar na hora e usa a sua conta de IA.'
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
      missing: 'Falta conectar uma ferramenta de IA. Rode o comando no seu terminal e depois confira aqui.',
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
