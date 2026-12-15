import type { ToolDetection, ToolProvider, ToolState } from '../../shared/tool-detection'

export type ToolTone = 'ok' | 'attention' | 'danger' | 'neutral'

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
  /** "Verificado às HH:MM" ou "Ainda não verificado". */
  checkedLabel: string
  /** Ferramenta usável agora. */
  ready: boolean
}

const PROVIDER_LABEL: Record<ToolProvider, string> = { 'codex-cli': 'Codex CLI', 'claude-code': 'Claude Code' }
const STATE: Record<ToolState, { label: string; tone: ToolTone }> = {
  ready: { label: 'Pronto', tone: 'ok' },
  signed_out: { label: 'Sem login', tone: 'attention' },
  missing: { label: 'Não encontrado', tone: 'danger' },
  incompatible: { label: 'Incompatível', tone: 'danger' },
  error: { label: 'Falha ao verificar', tone: 'attention' }
}
const ORDER: ToolProvider[] = ['codex-cli', 'claude-code']

const checkedLabel = (iso: string): string => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Ainda não verificado'
  const pad = (n: number) => String(n).padStart(2, '0')
  return `Verificado às ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Transforma o resultado do Main em linhas para a tela de Configurações; `null` mostra as duas ferramentas como não verificadas. */
export function toolStatusRows(detections: readonly ToolDetection[] | null): ToolStatusRow[] {
  return ORDER.map((provider) => {
    const found = detections?.find((item) => item.provider === provider)
    if (!found) return { provider, label: PROVIDER_LABEL[provider], state: 'error', stateLabel: 'Verificando…', tone: 'neutral', nextAction: 'Aguarde a verificação.', checkedLabel: 'Ainda não verificado', ready: false }
    const { label, tone } = STATE[found.state]
    return { provider, label: PROVIDER_LABEL[provider], state: found.state, stateLabel: label, tone, version: found.version, executablePath: found.executablePath, detail: found.detail, nextAction: found.nextAction, checkedLabel: checkedLabel(found.checkedAt), ready: found.state === 'ready' }
  })
}

/** Sem login ou sem ferramenta não bloqueia escolher a pasta; só os dois cenários juntos pedem aviso. */
export const canContinueToFolder = (_detections: readonly ToolDetection[] | null): true => true
export const hasUsableTool = (rows: readonly ToolStatusRow[]): boolean => rows.some((row) => row.ready)
