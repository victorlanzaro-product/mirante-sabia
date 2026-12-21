import type { ProviderId } from '../../shared/domain'
import { toolDescriptor, type ToolProvider } from '../../shared/tool-detection'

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
  claudeAvailable?: boolean
  cursorAvailable?: boolean
  usedProviders?: ProviderId[]
  workspaceReady: boolean
  taskCount: number
  focusedTaskStatus?: string
  /** Tarefas prontas esperando o clique do humano (pedidos `start_task`), em qualquer ponto do quadro. */
  awaitingStartCount?: number
}

export interface NextOperatorAction {
  kind: NextOperatorKind
  label: string
  detail: string
  primaryCta?: 'choose_workspace' | 'open_planner' | 'open_task' | 'start_dev' | 'open_settings'
}

export interface OperatorActionRow {
  primary: { label: string; disabled: boolean }
  secondary: { label: string; disabled: boolean }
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
    detail: 'O Mirante só planeja e o Dev só escreve depois que uma pasta absoluta estiver selecionada.',
    primaryCta: 'choose_workspace'
  },
  create_mission: {
    label: 'Crie a primeira missão',
    detail: 'O bootstrap não cria tarefa. Descreva o resultado no chat, planeje com o Mirante ou abra Nova tarefa.',
    primaryCta: 'open_planner'
  },
  start_dev: {
    label: 'Dispare o Dev',
    detail: 'A missão está na fila. Com a autonomia em “pedir aprovação”, a execução só começa neste clique.',
    primaryCta: 'start_dev'
  },
  watch_squad: {
    label: 'O squad está no fluxo',
    detail: 'Acompanhe o escritório. Quando o Reviewer devolver a entrega, ela aparece aqui, esperando você.'
  }
}

export function nextOperatorAction(input: NextOperatorInput): NextOperatorAction {
  const kind = resolveKind(input)
  if (kind === 'install_codex') {
    const providers: ProviderId[] = input.usedProviders?.length ? input.usedProviders : ['codex-cli']
    const provider = providers.find((item) => isToolProvider(item) && unavailable(input, item))
    if (provider && isToolProvider(provider)) {
      const tool = toolDescriptor(provider)
      return { kind, label: `${tool.label} não encontrado`, detail: `Instale e autentique ${tool.name} no PATH. O app não inicia missões até o provider estar disponível.`, primaryCta: 'open_settings' }
    }
  }
  return { kind, ...copy[kind] }
}

export function resolveOperatorActionRow(
  action: NextOperatorAction,
  state: { busy: boolean; planning: boolean; workspaceReady: boolean }
): OperatorActionRow {
  const plannerDisabled = state.busy || state.planning || !state.workspaceReady

  const primary = action.kind === 'web_preview'
    ? { label: 'Planejar missão', disabled: true }
    : action.primaryCta === 'choose_workspace'
      ? { label: 'Escolher workspace', disabled: state.busy }
      : action.primaryCta === 'start_dev'
        ? { label: 'Executar Dev', disabled: state.busy || !state.workspaceReady }
        : action.primaryCta === 'open_settings'
          ? { label: 'Ver Configurações', disabled: state.busy }
          : { label: 'Planejar missão', disabled: plannerDisabled }

  const secondary = action.kind === 'web_preview' || action.kind === 'choose_workspace'
    ? { label: 'Nova tarefa', disabled: true }
    : action.kind === 'install_codex'
      ? { label: 'Escolher workspace', disabled: state.busy }
      : action.kind === 'start_dev'
        ? { label: 'Planejar missão', disabled: plannerDisabled }
        : { label: 'Nova tarefa', disabled: state.busy }

  return { primary, secondary }
}

function resolveKind(input: NextOperatorInput): NextOperatorKind {
  if (input.demoMode) return 'watch_squad'
  if (!input.hasBridge) return 'web_preview'
  const providers: ProviderId[] = input.usedProviders?.length ? input.usedProviders : ['codex-cli']
  if (providers.some((provider) => isToolProvider(provider) && unavailable(input, provider))) return 'install_codex'
  if (!input.workspaceReady) return 'choose_workspace'
  if (input.taskCount === 0) return 'create_mission'
  if (input.focusedTaskStatus === 'queued' || input.focusedTaskStatus === 'failed' || (input.awaitingStartCount ?? 0) > 0) return 'start_dev'
  return 'watch_squad'
}

function isToolProvider(provider: ProviderId): provider is ToolProvider {
  return provider === 'claude-code' || provider === 'codex-cli' || provider === 'cursor-agent'
}

function unavailable(input: NextOperatorInput, provider: ToolProvider): boolean {
  return provider === 'claude-code' ? input.claudeAvailable === false
    : provider === 'codex-cli' ? input.codexAvailable === false
      : input.cursorAvailable === false
}
