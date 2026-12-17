import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { OperatorSessionProvider, type OperatorSessionValue, type SettingsSessionData } from '../../src/renderer/src/operator-session'
import { SettingsPage } from '../../src/renderer/src/SettingsPage'
import { DEFAULT_APP_PREFERENCES, normalizeAppPreferences } from '../../src/renderer/src/app-preferences'
import { filterSettingsSections, SETTINGS_SECTIONS, type SettingsSectionId } from '../../src/renderer/src/settings-model'

const noop = () => {}

const settingsData = (overrides: Partial<SettingsSessionData> = {}): SettingsSessionData => ({
  project: {
    id: 'proj-ficticio',
    name: 'Projeto Fictício',
    goal: 'Validar a nova tela de configurações',
    status: 'active',
    createdAt: '2026-12-17T10:00:00.000Z',
    workspacePath: '/demo/ficticio',
    badgeColor: 'violet',
    shortCode: 'PF',
    instructions: 'Manter cobertura de testes.'
  },
  workspacePath: '/demo/ficticio',
  projectInspection: {
    workspacePath: '/demo/ficticio',
    hasGit: true,
    branch: 'feat/configuracoes',
    localChangesCount: 2,
    suggestedVerificationCommand: 'npm test'
  },
  agents: [
    { id: 'maestro', projectId: 'proj-ficticio', name: 'Maestro', role: 'maestro', runtime: 'codex-cli', status: 'idle' },
    { id: 'dev', projectId: 'proj-ficticio', name: 'Dev', role: 'developer', runtime: 'claude-code', model: 'sonnet', status: 'idle', mission: 'Implementar com testes.' },
    { id: 'reviewer', projectId: 'proj-ficticio', name: 'Reviewer', role: 'reviewer', runtime: 'codex-cli', status: 'idle' },
    { id: 'human', projectId: 'proj-ficticio', name: 'Você', role: 'human', runtime: 'human', status: 'waiting' }
  ],
  activeAgentIds: [],
  runtimeProviders: [
    { provider: 'codex-cli', available: true, version: '0.1.0' },
    { provider: 'claude-code', available: true, version: '1.0.0' }
  ],
  toolDetections: [
    { provider: 'codex-cli', state: 'ready', version: '0.1.0', checkedAt: '2026-12-17T10:00:00.000Z', nextAction: 'Pronto.' },
    { provider: 'claude-code', state: 'ready', version: '1.0.0', checkedAt: '2026-12-17T10:00:00.000Z', nextAction: 'Pronto.' }
  ],
  declaredToolProfiles: { 'codex-cli': 'codex-personal' },
  checkingTools: false,
  toolsError: null,
  policy: {
    id: 'policy:proj-ficticio',
    projectId: 'proj-ficticio',
    rules: { planning: 'allow', consultation: 'allow', implementation: 'ask', batch_dispatch: 'ask', integration: 'ask', plan_apply: 'ask' },
    limits: { timeoutMinutes: 30, maxConcurrentExecutions: 4, consecutiveFailureLimit: 3 },
    updatedAt: '2026-12-17T10:00:00.000Z'
  },
  policyDecisions: [
    { id: 'dec-1', projectId: 'proj-ficticio', action: 'implementation', effect: 'ask', allowed: true, actorId: 'human', reason: 'Confirmado explicitamente pelo operador.', occurredAt: '2026-12-17T10:05:00.000Z' }
  ],
  eventsCount: 42,
  executionsCount: 5,
  connectionsCount: 3,
  specialistsCount: 2,
  exportStatus: null,
  worktreeSettings: { worktreeRoot: '~/mirante/tarefas', hasGit: true, includeEntries: ['.env', '.env.local'], removableCount: 2 },
  worktreeNotice: null,
  appPreferences: { ...DEFAULT_APP_PREFERENCES },
  notificationPreferences: { enabled: true, showBadge: true, mutedProjectIds: [] },
  onSaveProject: noop,
  onChooseWorkspace: noop,
  onSaveAgent: noop,
  onCreateAgent: noop,
  onApplyRolePreset: noop,
  onSaveVerificationCommand: noop,
  onSaveWorktreeInclude: noop,
  onCleanupWorktrees: noop,
  onSavePolicy: noop,
  onUpdateAppPreferences: noop,
  onUpdateNotificationPreferences: noop,
  onRecheckTools: noop,
  onDeclarePersonalProfile: noop,
  ...overrides
})

const session = (overrides: Partial<OperatorSessionValue> = {}, settingsOverrides?: Partial<SettingsSessionData>) => ({
  busy: false, launchError: null, clearLaunchError: noop, projectName: 'Projeto Fictício', projectGoal: '', tasks: [], selectedTaskId: '',
  setSelectedTaskId: noop, navigate: noop, openSettings: noop, recoveryPanel: null, maestroPanel: null, maestroChat: null, taskForm: null,
  projectConfiguration: null, policyConfiguration: null, operationsBoard: null, activityTimeline: null, settingsSummary: null,
  settings: settingsData(settingsOverrides),
  showTaskForm: false, showPolicy: false, openPolicy: noop, openProjectForm: noop, exportAudit: noop, toggleTaskForm: noop, ...overrides
}) as OperatorSessionValue

const render = (value: OperatorSessionValue, initialSection?: SettingsSectionId) =>
  renderToStaticMarkup(createElement(OperatorSessionProvider, { value }, createElement(SettingsPage, { initialSection })))

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const rule = (css: string, selector: string) => strip(css).match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? ''

describe('Configurações · layout estilo Orca', () => {
  it('renderiza a navegação lateral agrupada com todas as categorias e busca', () => {
    const html = render(session())
    expect(html).toContain('Projeto atual')
    expect(html).toContain('Preferências do app')
    expect(html).toContain('Ambiente e registro')
    expect(html).toContain('Filtrar configurações')
    for (const section of SETTINGS_SECTIONS) expect(html).toContain(section.title)
  })

  it('filtra categorias sem depender de acento nem maiúsculas', () => {
    expect(filterSettingsSections('').map((s) => s.id)).toEqual(SETTINGS_SECTIONS.map((s) => s.id))
    expect(filterSettingsSections('governanca').map((s) => s.id)).toEqual(['governance'])
    expect(filterSettingsSections('ESPECIALISTA').map((s) => s.id)).toEqual(['squad'])
    expect(filterSettingsSections('INSTRUÇÕES').map((s) => s.id)).toEqual(['project'])
    expect(filterSettingsSections('inexistente-xyz')).toEqual([])
  })

  it('seção Projeto mostra prévia da faixa, sigla, seletor de cores, objetivo e instruções permanentes', () => {
    const html = render(session(), 'project')
    expect(html).toContain('Identidade e contexto do projeto')
    expect(html).toContain('>PF<')
    expect(html).toContain('var(--cerrado-violet-300)')
    expect(html).toContain('Cor do marcador na faixa')
    expect(html).toContain('Instruções permanentes para o squad')
    expect(html).toContain('Manter cobertura de testes.')
    expect(html).toContain('Trocar pasta')
  })

  it('seção Squad e agentes lista apenas agentes operacionais editáveis e sinaliza execução ativa', () => {
    const html = render(session({}, { activeAgentIds: ['dev'] }), 'squad')
    expect(html).toContain('Agentes do projeto')
    expect(html).toContain('+ Novo especialista')
    expect(html).toContain('Configuração de Maestro')
    expect(html).toContain('Configuração de Dev')
    expect(html).toContain('Configuração de Reviewer')
    expect(html).not.toContain('Configuração de Você')
    expect(html).toContain('Em execução (ferramenta travada)')
  })

  it('seção Governança abre direto sem botão oculto e exibe autonomia, 6 ações e limites', () => {
    const html = render(session(), 'governance')
    expect(html).not.toContain('Abrir governança')
    expect(html).toContain('Sempre pedir minha aprovação')
    expect(html).toContain('Executar sozinho')
    expect(html).toContain('Permissões por ação')
    expect(html).toContain('Timeout (minutos)')
    expect(html).toContain('Falhas para circuit breaker')
  })

  it('seção Verificação mostra campo de comando e estado do repositório Git', () => {
    const html = render(session(), 'verification')
    expect(html).toContain('Verificação do projeto')
    expect(html).toContain('feat/configuracoes')
    expect(html).toContain('npm test')
  })

  it('seção Worktrees e Git exibe .worktreeinclude, presets rápidos e limpeza', () => {
    const html = render(session(), 'worktrees')
    expect(html).toContain('Arquivos copiados (.worktreeinclude)')
    expect(html).toContain('.env.local')
    expect(html).toContain('+ .npmrc')
    expect(html).toContain('2 worktree(s) antigo(s)')
    expect(html).toContain('Limpar worktrees antigos')
  })

  it('seção Aparência exibe temas, escala de fonte, vista inicial e redução de animações', () => {
    const html = render(session(), 'appearance')
    expect(html).toContain('Cerrado ao Entardecer')
    expect(html).toContain('Cerrado Manhã')
    expect(html).toContain('Alto Contraste')
    expect(html).toContain('Tamanho de fonte da interface')
    expect(html).toContain('Vista inicial ao abrir o Mirante')
    expect(html).toContain('Reduzir animações no Escritório')
    expect(normalizeAppPreferences({ theme: 'cerrado-morning', fontScale: 'comfortable', defaultView: 'split', reducedMotion: true }))
      .toEqual({ theme: 'cerrado-morning', fontScale: 'comfortable', defaultView: 'split', reducedMotion: true })
    expect(normalizeAppPreferences({ theme: 'invalido' })).toEqual(DEFAULT_APP_PREFERENCES)
  })

  it('seção Notificações e atalhos exibe controles de alertas e tabela de atalhos', () => {
    const html = render(session(), 'notifications')
    expect(html).toContain('Alertas nativos do sistema')
    expect(html).toContain('Contador no ícone do aplicativo')
    expect(html).toContain('Silenciar este projeto (Projeto Fictício)')
    expect(html).toContain('Atalhos de teclado')
    expect(html).toContain('<kbd>F8</kbd>')
  })

  it('seção Auditoria exibe métricas, decisões recentes e desabilita exportar quando ocupado', () => {
    const html = render(session({ busy: true }), 'audit')
    expect(html).toContain('Registro de auditoria')
    expect(html).toContain('>42<')
    expect(html).toContain('Confirmado explicitamente pelo operador.')
    expect(html).toMatch(/<button type="button" class="ui-button ui-button--primary ui-button--sm" disabled="">Exportar auditoria/)
  })

  it('cada runtime é um bloco em grade: nome, versão, situação e perfil não colam', () => {
    const office = readFileSync('src/renderer/src/office.css', 'utf8')
    expect(rule(office, '.settings-summary article')).toMatch(/display:grid;/)
    expect(rule(office, '.settings-summary > div')).toMatch(/align-content:start;/)
  })

  it('a ação em texto não é mono nem caixa alta espaçada, e desabilitada não esmaece por opacidade', () => {
    const controls = readFileSync('src/renderer/src/controls.css', 'utf8')
    const base = rule(controls, '.text-action')
    expect(base).toMatch(/font:600 var\(--text-sm\) var\(--font-ui\);/)
    expect(base).toMatch(/text-transform:none; letter-spacing:0;/)
    expect(rule(controls, '.text-action:disabled')).toBe(' opacity:1; color:var(--color-text-muted); cursor:not-allowed; ')
    const theme = readFileSync('src/renderer/src/natural-theme.css', 'utf8')
    expect(rule(theme, '.text-action:enabled')).toContain('color: var(--natural-blue) !important;')
    expect(rule(theme, '.text-action')).not.toMatch(/color:/)
  })
})
