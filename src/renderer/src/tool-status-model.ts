import type { ToolDetection, ToolProvider, ToolState } from '../../shared/tool-detection'
import { TOOL_CATALOG, toolDescriptor } from '../../shared/tool-detection'
import { providerCanImplement } from '../../shared/provider-capabilities'

export type ToolTone = 'ok' | 'attention' | 'danger' | 'neutral'
export type ToolNextActionKind = 'recheck' | 'declare_profile' | 'none'

export interface ToolStatusRow {
  provider: ToolProvider
  label: string
  state: ToolState
  /** Rótulo curto do estado, em português. */
  stateLabel: string
  tone: ToolTone
  version?: string
  executablePath?: string
  detail?: string
  nextAction: string
  /** Comando de login da própria CLI (exibido apenas em signed_out). */
  loginCommand?: string
  /** Única ação sugerida para o estado atual. */
  actionKind: ToolNextActionKind
  actionLabel?: string
  declaredProfile?: string
  /** "Verificado às HH:MM" ou "Ainda não verificado". */
  checkedLabel: string
  /** Ferramenta usável agora. */
  ready: boolean
  capabilityNote?: string
}

export interface ToolStatusContext {
  profiles?: Partial<Record<ToolProvider, string>>
  workspaceReady?: boolean
  /** A última verificação falhou: sem resultado não é "Verificando…". */
  failed?: boolean
  /** `false` explícito: nada em andamento, então a ausência de resultado não é "Verificando…". */
  checking?: boolean
}

export const TOOL_LOGIN_COMMAND: Record<ToolProvider, string> = Object.fromEntries(
  TOOL_CATALOG.map((tool) => [tool.provider, tool.loginCommand])
) as Record<ToolProvider, string>

export const PROFILE_DECLARATION_NOTICE =
  'Perfil é declaração do usuário, não prova de titularidade. A presença do CLI e o status de login não provam que a conta é pessoal. Declare somente perfis pessoais ou de teste.'

const STATE: Record<ToolState, { label: string; tone: ToolTone }> = {
  ready: { label: 'Pronto', tone: 'ok' },
  signed_out: { label: 'Sem login', tone: 'attention' },
  missing: { label: 'Não encontrado', tone: 'danger' },
  incompatible: { label: 'Incompatível', tone: 'danger' },
  error: { label: 'Falha ao verificar', tone: 'attention' }
}
const ORDER: ToolProvider[] = ['codex-cli', 'claude-code', 'cursor-agent']

const checkedLabel = (iso: string): string => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Ainda não verificado'
  const pad = (n: number) => String(n).padStart(2, '0')
  return `Verificado às ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Transforma o resultado do Main em linhas para a tela de Configurações; `null` mostra as duas ferramentas como não verificadas. */
export function toolStatusRows(detections: readonly ToolDetection[] | null, context: ToolStatusContext = {}): ToolStatusRow[] {
  return ORDER.map((provider) => {
    const declaredProfile = context.profiles?.[provider]
    const found = detections?.find((item) => item.provider === provider)
    if (!found) {
      return {
        provider,
        label: toolDescriptor(provider).label,
        state: 'error',
        stateLabel: context.failed ? 'Falha ao verificar' : context.checking === false ? 'Ainda não verificado' : 'Verificando…',
        tone: context.failed ? 'danger' : 'neutral',
        nextAction: context.failed ? 'Não foi possível verificar esta ferramenta. Tente de novo.' : context.checking === false ? 'Verifique para saber se a ferramenta está pronta.' : 'Aguarde a verificação.',
        actionKind: context.failed || context.checking === false ? 'recheck' : 'none',
        ...(context.failed || context.checking === false ? { actionLabel: 'Verificar novamente' } : {}),
        declaredProfile,
        checkedLabel: 'Ainda não verificado',
        ready: false,
        ...(!providerCanImplement(provider) ? { capabilityNote: 'Só conversa e leitura por enquanto.' } : {})
      }
    }
    const { label, tone } = STATE[found.state]
    const ready = found.state === 'ready'
    const actionKind: ToolNextActionKind = ready
      ? (!declaredProfile && context.workspaceReady ? 'declare_profile' : 'none')
      : 'recheck'
    const actionLabel = actionKind === 'recheck'
      ? 'Verificar novamente'
      : actionKind === 'declare_profile'
        ? 'Declarar perfil pessoal'
        : undefined
    return {
      provider,
      label: toolDescriptor(provider).label,
      state: found.state,
      stateLabel: label,
      tone,
      version: found.version,
      executablePath: found.executablePath,
      detail: found.detail,
      nextAction: found.nextAction,
      ...(found.state === 'signed_out' ? { loginCommand: found.loginCommand ?? TOOL_LOGIN_COMMAND[provider] } : {}),
      actionKind,
      ...(actionLabel ? { actionLabel } : {}),
      declaredProfile,
      checkedLabel: checkedLabel(found.checkedAt),
      ready,
      ...(!providerCanImplement(provider) ? { capabilityNote: 'Só conversa e leitura por enquanto.' } : {})
    }
  })
}

/** Sem login ou sem ferramenta não bloqueia escolher a pasta; só os dois cenários juntos pedem aviso. */
export const canContinueToFolder = (_detections: readonly ToolDetection[] | null): true => true
export const hasUsableTool = (rows: readonly ToolStatusRow[]): boolean => rows.some((row) => row.ready)
