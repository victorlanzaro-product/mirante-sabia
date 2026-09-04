export type NextOperatorKind =
  | 'web_preview'
  | 'install_codex'
  | 'choose_workspace'
  | 'create_mission'
  | 'start_dev'
  | 'watch_squad'

export interface NextOperatorInput {
  hasBridge: boolean
  demoMode: boolean
  /** `undefined` means the probe has not returned yet. */
  codexAvailable?: boolean
  workspaceReady: boolean
  taskCount: number
  focusedTaskStatus?: string
}

export interface NextOperatorAction {
  kind: NextOperatorKind
  label: string
  detail: string
  primaryCta?: 'choose_workspace' | 'open_planner' | 'open_task' | 'start_dev' | 'open_settings'
}

const copy: Record<NextOperatorKind, Pick<NextOperatorAction, 'label' | 'detail' | 'primaryCta'>> = {
  web_preview: {
    label: 'Abra o app Electron',
    detail: 'Este preview no navegador não executa o squad. Rode npm run dev para escolher workspace e disparar o Codex.'
  },
  install_codex: {
    label: 'Codex CLI não encontrado',
    detail: 'Instale e autentique o Codex no PATH. O app chama `codex exec`; sem isso nenhuma missão sobe.',
    primaryCta: 'open_settings'
  },
  choose_workspace: {
    label: 'Escolha um workspace',
    detail: 'O Maestro só planeja e o Dev só escreve depois que uma pasta absoluta estiver selecionada.',
    primaryCta: 'choose_workspace'
  },
  create_mission: {
    label: 'Crie a primeira missão',
    detail: 'O bootstrap não cria tarefa. Descreva o resultado no chat, planeje com o Maestro ou abra Nova tarefa.',
    primaryCta: 'open_planner'
  },
  start_dev: {
    label: 'Dispare o Dev',
    detail: 'A missão está na fila. Com a autonomia em “pedir aprovação”, a execução só começa neste clique.',
    primaryCta: 'start_dev'
  },
  watch_squad: {
    label: 'O squad está no fluxo',
    detail: 'Acompanhe o escritório. O gate humano aparece aqui quando o Reviewer devolver a entrega.'
  }
}

export function nextOperatorAction(input: NextOperatorInput): NextOperatorAction {
  const kind = resolveKind(input)
  return { kind, ...copy[kind] }
}

function resolveKind(input: NextOperatorInput): NextOperatorKind {
  if (input.demoMode) return 'watch_squad'
  if (!input.hasBridge) return 'web_preview'
  if (input.codexAvailable === false) return 'install_codex'
  if (!input.workspaceReady) return 'choose_workspace'
  if (input.taskCount === 0) return 'create_mission'
  if (input.focusedTaskStatus === 'queued' || input.focusedTaskStatus === 'failed') return 'start_dev'
  return 'watch_squad'
}
