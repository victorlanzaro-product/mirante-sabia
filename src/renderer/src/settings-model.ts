import { isProjectBadgeColor, type AgentRole, type PolicyAction, type Project, type ProjectBadgeColor } from '../../shared/domain'
import type { MiranteBridge } from '../../shared/bridge'
import { TEXTS } from './idiomas/textos'

export type SettingsSectionId = 'project' | 'squad' | 'verification' | 'worktrees' | 'governance' | 'appearance' | 'notifications' | 'tools' | 'privacy' | 'audit'
export type SettingsGroupId = 'project' | 'preferences' | 'environment'

export interface SettingsSectionMeta {
  id: SettingsSectionId
  group: SettingsGroupId
  title: string
  subtitle: string
  keywords: readonly string[]
}

export const SETTINGS_GROUP_LABELS: Record<SettingsGroupId, string> = {
  project: 'Projeto atual',
  preferences: 'Preferências do app',
  environment: 'Ambiente e registro'
}

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = [
  {
    id: 'project',
    group: 'project',
    title: 'Projeto',
    subtitle: 'Nome, cor na faixa, sigla, objetivo, instruções e pasta do projeto.',
    keywords: ['nome', 'cor', 'badge', 'sigla', 'objetivo', 'instrucoes', 'regras', 'workspace', 'pasta', 'identidade']
  },
  {
    id: 'squad',
    group: 'project',
    title: 'Time e agentes',
    subtitle: 'Configure nome, ferramenta, modelo e missão de cada agente ou adicione especialistas.',
    keywords: ['agentes', 'squad', 'mirante', 'maestro', 'dev', 'reviewer', 'especialista', 'modelo', 'missao', 'provider', 'claude', 'codex']
  },
  {
    id: 'verification',
    group: 'project',
    title: 'Verificação',
    subtitle: 'Comando de testes liberado para execução automática e estado do repositório Git.',
    keywords: ['verificacao', 'teste', 'npm test', 'comando', 'git', 'branch', 'repositorio']
  },
  {
    id: 'worktrees',
    group: 'project',
    title: 'Pastas de trabalho e Git',
    subtitle: 'Arquivos copiados para cada pasta de trabalho (lista .worktreeinclude), commits e limpeza.',
    keywords: ['worktree', 'worktreeinclude', 'env', 'git', 'limpeza', 'isolamento', 'arquivos']
  },
  {
    id: 'governance',
    group: 'project',
    title: 'Governança e limites',
    subtitle: 'Autonomia do Mirante, permissões por ação e limites de execução.',
    keywords: ['governanca', 'autonomia', 'politica', 'permissao', 'timeout', 'concorrencia', 'breaker', 'falhas seguidas', 'limites']
  },
  {
    id: 'appearance',
    group: 'preferences',
    title: 'Aparência',
    subtitle: 'Idioma, tema visual, tamanho de fonte, vista inicial e animações do Escritório.',
    keywords: ['aparencia', 'tema', 'claro', 'escuro', 'contraste', 'fonte', 'tamanho', 'escritorio', 'animacao', 'idioma', 'lingua', 'portugues', 'ingles', 'language', 'english']
  },
  {
    id: 'notifications',
    group: 'preferences',
    title: 'Notificações e atalhos',
    subtitle: 'Alertas do sistema, manter o Mac acordado durante o trabalho, contador no ícone e atalhos.',
    keywords: ['notificacoes', 'alerta', 'badge', 'silenciar', 'atalhos', 'teclado', 'f8', 'mac', 'acordado', 'agente', 'trabalhando']
  },
  {
    id: 'tools',
    group: 'environment',
    title: 'Ferramentas locais',
    subtitle: 'Detecção de Codex CLI, Claude Code e Cursor CLI e declaração de perfil pessoal.',
    keywords: ['ferramentas', 'cli', 'codex', 'claude', 'perfil', 'login', 'deteccao']
  },
  {
    id: 'privacy',
    group: 'environment',
    title: TEXTS['pt-BR'].privacy.title,
    subtitle: TEXTS['pt-BR'].privacy.subtitle,
    keywords: ['privacidade', 'dados', 'coleta', 'senha', 'feedback', 'problema', 'ideia', 'relato', 'apagar', 'privacy', 'data', 'password', 'report', 'delete']
  },
  {
    id: 'audit',
    group: 'environment',
    title: 'Auditoria',
    subtitle: 'Registro de eventos, decisões de política e exportação do histórico.',
    keywords: ['auditoria', 'eventos', 'exportar', 'historico', 'decisoes', 'log']
  }
]

const normalizeSearch = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim()

export function filterSettingsSections(query: string): readonly SettingsSectionMeta[] {
  const needle = normalizeSearch(query)
  if (!needle) return SETTINGS_SECTIONS
  return SETTINGS_SECTIONS.filter((section) => {
    const haystack = normalizeSearch([section.title, section.subtitle, ...section.keywords].join(' '))
    return haystack.includes(needle)
  })
}

export const POLICY_ACTION_META: ReadonlyArray<{ action: PolicyAction; label: string; description: string }> = [
  { action: 'planning', label: 'Planejamento do Mirante', description: 'Analisar a pasta do projeto e propor planos de tarefas.' },
  { action: 'consultation', label: 'Consultas somente leitura', description: 'Consultar especialistas sem alterar arquivos.' },
  { action: 'implementation', label: 'Implementação individual', description: 'Executar um Dev em uma tarefa isolada.' },
  { action: 'batch_dispatch', label: 'Várias tarefas de uma vez', description: 'Iniciar várias tarefas prontas simultaneamente.' },
  { action: 'integration', label: 'Integração no projeto', description: 'Aplicar entregas aprovadas na branch local.' },
  { action: 'plan_apply', label: 'Aplicação de plano', description: 'Criar tarefas e especialistas a partir de um plano.' }
]

export const AGENT_ROLE_LABELS: Record<AgentRole, string> = {
  maestro: 'Mirante',
  developer: 'Dev',
  reviewer: 'Revisor',
  specialist: 'Especialista',
  human: 'Operador'
}

export const WORKTREE_INCLUDE_PRESETS: readonly string[] = ['.env', '.env.local', '.env.development', '.npmrc']

export const KEYBOARD_SHORTCUTS: ReadonlyArray<{ keys: string; description: string }> = [
  { keys: 'F8', description: 'Ir para o próximo pedido que aguarda você (configurável acima)' },
  { keys: '⌘1–9 / Ctrl+1–9', description: 'Trocar rapidamente entre os projetos abertos na faixa' },
  { keys: '↑ / ↓', description: 'Alternar entre agentes na lista lateral' },
  { keys: 'Esc', description: 'Sair do Escritório ou retornar da visita de um pedido' }
]

export interface ProjectConfigProfile {
  version: 1
  project: {
    name: string
    goal: string
    badgeColor?: ProjectBadgeColor
    shortCode?: string
    instructions?: string
    commitPrefix?: string
    autoCleanupWorktree?: boolean
  }
  verificationCommand?: string
  worktreeInclude?: string[]
}

export function exportProjectConfigJson(input: {
  project?: Project
  worktreeInclude?: readonly string[]
}): string {
  const profile: ProjectConfigProfile = {
    version: 1,
    project: {
      name: input.project?.name ?? 'Projeto',
      goal: input.project?.goal ?? '',
      ...(input.project?.badgeColor ? { badgeColor: input.project.badgeColor } : {}),
      ...(input.project?.shortCode ? { shortCode: input.project.shortCode } : {}),
      ...(input.project?.instructions ? { instructions: input.project.instructions } : {}),
      ...(input.project?.commitPrefix ? { commitPrefix: input.project.commitPrefix } : {}),
      ...(typeof input.project?.autoCleanupWorktree === 'boolean' ? { autoCleanupWorktree: input.project.autoCleanupWorktree } : {})
    },
    ...(input.project?.verificationCommand ? { verificationCommand: input.project.verificationCommand } : {}),
    ...(input.worktreeInclude?.length ? { worktreeInclude: [...input.worktreeInclude] } : {})
  }
  return JSON.stringify(profile, null, 2)
}

export function parseProjectConfigJson(raw: string): { ok: true; profile: ProjectConfigProfile } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'JSON inválido. Verifique a sintaxe antes de importar.' }
  }
  if (!parsed || typeof parsed !== 'object') return { ok: false, error: 'O perfil deve ser um objeto JSON.' }
  const obj = parsed as Record<string, unknown>
  const project = obj.project && typeof obj.project === 'object' ? obj.project as Record<string, unknown> : null
  if (!project || typeof project.name !== 'string' || !project.name.trim() || typeof project.goal !== 'string') {
    return { ok: false, error: 'O arquivo precisa ter project.name preenchido e project.goal, que pode ser vazio.' }
  }
  const badgeColor = isProjectBadgeColor(project.badgeColor) ? project.badgeColor : undefined
  const shortCode = typeof project.shortCode === 'string' && project.shortCode.trim() ? project.shortCode.trim().toLocaleUpperCase('pt-BR').slice(0, 3) : undefined
  const instructions = typeof project.instructions === 'string' && project.instructions.trim() ? project.instructions.trim().slice(0, 4000) : undefined
  const commitPrefix = typeof project.commitPrefix === 'string' && project.commitPrefix.trim() ? project.commitPrefix.trim().replace(/[\r\n]+/g, '').slice(0, 30) : undefined
  const autoCleanupWorktree = typeof project.autoCleanupWorktree === 'boolean' ? project.autoCleanupWorktree : undefined
  const verificationCommand = typeof obj.verificationCommand === 'string' && obj.verificationCommand.trim() ? obj.verificationCommand.trim() : undefined
  const worktreeInclude = Array.isArray(obj.worktreeInclude)
    ? obj.worktreeInclude.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim())
    : undefined
  return {
    ok: true,
    profile: {
      version: 1,
      project: {
        name: project.name.trim(),
        goal: project.goal.trim(),
        ...(badgeColor ? { badgeColor } : {}),
        ...(shortCode ? { shortCode } : {}),
        ...(instructions ? { instructions } : {}),
        ...(commitPrefix ? { commitPrefix } : {}),
        ...(autoCleanupWorktree !== undefined ? { autoCleanupWorktree } : {})
      },
      ...(verificationCommand ? { verificationCommand } : {}),
      ...(worktreeInclude ? { worktreeInclude } : {})
    }
  }
}

/** Ações do perfil que liberam comando aos agentes ou mudam os arquivos copiados; cada uma exige confirmação própria. */
export interface ProfileImportConfirmation {
  verificationCommand: boolean
  worktreeInclude: boolean
}

export const NO_IMPORT_CONFIRMATION: ProfileImportConfirmation = { verificationCommand: false, worktreeInclude: false }

/** Retira do perfil as ações sensíveis que o operador não confirmou. */
export function confirmedProfile(profile: ProjectConfigProfile, confirmation: ProfileImportConfirmation): ProjectConfigProfile {
  const { verificationCommand, worktreeInclude, ...rest } = profile
  return {
    ...rest,
    ...(verificationCommand && confirmation.verificationCommand === true ? { verificationCommand } : {}),
    ...(worktreeInclude && confirmation.worktreeInclude === true ? { worktreeInclude } : {})
  }
}

export function importResultMessage(profile: ProjectConfigProfile, confirmation: ProfileImportConfirmation): string {
  const applied = confirmedProfile(profile, confirmation)
  const skipped = [
    ...(profile.verificationCommand && !applied.verificationCommand ? ['comando de verificação'] : []),
    ...(profile.worktreeInclude && !applied.worktreeInclude ? ['.worktreeinclude'] : [])
  ]
  return skipped.length
    ? `Perfil importado. Sem confirmação, não foi aplicado: ${skipped.join(' e ')}.`
    : 'Perfil importado e aplicado ao projeto.'
}

type ProfileCommands = Pick<MiranteBridge['commands'], 'configureProject' | 'setVerificationCommand'> & Partial<Pick<MiranteBridge['commands'], 'saveWorktreeInclude'>>

/** Grava o perfil importado; devolve as entradas de `.worktreeinclude` salvas, quando houve gravação. */
export async function applyProjectProfile(commands: ProfileCommands, imported: ProjectConfigProfile, confirmation: ProfileImportConfirmation, workspacePath?: string): Promise<string[] | undefined> {
  const profile = confirmedProfile(imported, confirmation)
  await commands.configureProject({
    name: profile.project.name,
    goal: profile.project.goal,
    badgeColor: profile.project.badgeColor ?? '',
    shortCode: profile.project.shortCode ?? '',
    instructions: profile.project.instructions ?? '',
    commitPrefix: profile.project.commitPrefix ?? '',
    ...(profile.project.autoCleanupWorktree !== undefined ? { autoCleanupWorktree: profile.project.autoCleanupWorktree } : {})
  })
  if (profile.verificationCommand && workspacePath) await commands.setVerificationCommand(profile.verificationCommand)
  if (profile.worktreeInclude && workspacePath && commands.saveWorktreeInclude) return commands.saveWorktreeInclude(profile.worktreeInclude)
  return undefined
}
