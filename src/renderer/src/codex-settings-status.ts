export interface CodexSettingsAvailability {
  available: boolean
  version?: string
  error?: string
}

export interface CodexSettingsStatusInput {
  demoMode: boolean
  hasBridge: boolean
  availability: CodexSettingsAvailability | null
}

export interface CodexSettingsStatus {
  label: string
  detail: string
}

const runtimeHint = 'codex exec · único runtime'

export function codexSettingsStatus(input: CodexSettingsStatusInput): CodexSettingsStatus {
  if (input.demoMode) return { label: 'Disponível', detail: runtimeHint }
  if (!input.hasBridge) {
    return { label: 'Preview no navegador', detail: 'Este preview não executa o Codex.' }
  }
  if (input.availability == null) return { label: 'Verificando…', detail: runtimeHint }
  if (input.availability.available) {
    return { label: input.availability.version ?? 'Disponível', detail: runtimeHint }
  }
  return {
    label: 'Não encontrado',
    detail: input.availability.error ?? runtimeHint
  }
}
