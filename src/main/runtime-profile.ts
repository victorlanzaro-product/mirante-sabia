import type { Project, ProviderId, RuntimeProfileId } from '../shared/domain'

export function profileFor(provider: ProviderId, project?: Pick<Project, 'runtimeProfile' | 'runtimeProfiles'>): RuntimeProfileId {
  if (provider === 'openai-compatible') return 'openai-api-key'
  const expected = provider === 'codex-cli' ? 'codex-personal' : provider === 'claude-code' ? 'claude-personal' : provider === 'cursor-agent' ? 'cursor-personal' : undefined
  const selected = project?.runtimeProfiles?.[provider] ?? (provider === 'codex-cli' ? project?.runtimeProfile : undefined)
  if (!expected || selected !== expected) throw new Error(provider === 'codex-cli' ? 'Selecione o perfil Codex pessoal para este workspace em Configurações antes de executar.' : `Declare o perfil pessoal do provider ${provider} em Configurações antes de executar.`)
  return expected
}
