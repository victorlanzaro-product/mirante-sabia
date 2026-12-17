import type { AgentRole, PolicyAction } from '../../shared/domain'

export type SettingsSectionId = 'project' | 'squad' | 'verification' | 'worktrees' | 'governance' | 'appearance' | 'notifications' | 'tools' | 'audit'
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
    subtitle: 'Nome, cor na faixa, sigla, objetivo, instruções e pasta do workspace.',
    keywords: ['nome', 'cor', 'badge', 'sigla', 'objetivo', 'instrucoes', 'regras', 'workspace', 'pasta', 'identidade']
  },
  {
    id: 'squad',
    group: 'project',
    title: 'Squad e agentes',
    subtitle: 'Configure nome, ferramenta, modelo e missão de cada agente ou adicione especialistas.',
    keywords: ['agentes', 'squad', 'maestro', 'dev', 'reviewer', 'especialista', 'modelo', 'missao', 'provider', 'claude', 'codex']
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
    title: 'Worktrees e Git',
    subtitle: 'Arquivos copiados via .worktreeinclude, pasta das áreas isoladas e limpeza.',
    keywords: ['worktree', 'worktreeinclude', 'env', 'git', 'limpeza', 'isolamento', 'arquivos']
  },
  {
    id: 'governance',
    group: 'project',
    title: 'Governança e limites',
    subtitle: 'Autonomia do Maestro, permissões por ação e limites de execução.',
    keywords: ['governanca', 'autonomia', 'politica', 'permissao', 'timeout', 'concorrencia', 'circuit breaker', 'limites']
  },
  {
    id: 'appearance',
    group: 'preferences',
    title: 'Aparência',
    subtitle: 'Tema visual, tamanho de fonte, vista inicial e animações do Escritório.',
    keywords: ['aparencia', 'tema', 'claro', 'escuro', 'contraste', 'fonte', 'tamanho', 'escritorio', 'animacao']
  },
  {
    id: 'notifications',
    group: 'preferences',
    title: 'Notificações e atalhos',
    subtitle: 'Alertas do sistema, contador no ícone, silenciar projeto e referência de atalhos.',
    keywords: ['notificacoes', 'alerta', 'badge', 'silenciar', 'atalhos', 'teclado', 'f8']
  },
  {
    id: 'tools',
    group: 'environment',
    title: 'Ferramentas locais',
    subtitle: 'Detecção de Codex CLI e Claude Code e declaração de perfil pessoal.',
    keywords: ['ferramentas', 'cli', 'codex', 'claude', 'perfil', 'login', 'deteccao']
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
  { action: 'planning', label: 'Planejamento do Maestro', description: 'Analisar o workspace e propor planos de tarefas.' },
  { action: 'consultation', label: 'Consultas somente leitura', description: 'Consultar especialistas sem alterar arquivos.' },
  { action: 'implementation', label: 'Implementação individual', description: 'Executar um Dev em uma tarefa isolada.' },
  { action: 'batch_dispatch', label: 'Dispatch em lote', description: 'Iniciar várias tarefas prontas simultaneamente.' },
  { action: 'integration', label: 'Integração no projeto', description: 'Aplicar entregas aprovadas na branch local.' },
  { action: 'plan_apply', label: 'Aplicação de plano', description: 'Criar tarefas e especialistas a partir de um plano.' }
]

export const AGENT_ROLE_LABELS: Record<AgentRole, string> = {
  maestro: 'Maestro',
  developer: 'Dev',
  reviewer: 'Reviewer',
  human: 'Operador'
}

export const WORKTREE_INCLUDE_PRESETS: readonly string[] = ['.env', '.env.local', '.env.development', '.npmrc']

export const KEYBOARD_SHORTCUTS: ReadonlyArray<{ keys: string; description: string }> = [
  { keys: 'F8', description: 'Ir para o próximo pedido que aguarda você (só navega, nunca aprova)' },
  { keys: '⌘1–9 / Ctrl+1–9', description: 'Trocar rapidamente entre os projetos abertos na faixa' },
  { keys: '↑ / ↓', description: 'Alternar entre agentes na lista lateral' },
  { keys: 'Esc', description: 'Sair do Escritório ou retornar da visita de um pedido' }
]
