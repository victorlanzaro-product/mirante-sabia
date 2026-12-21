import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OperatorSessionProvider, type OperatorSessionValue, type SettingsSessionData } from '../../src/renderer/src/operator-session'
import { ImportSensitiveReview, SettingsPage } from '../../src/renderer/src/SettingsPage'
import { WorkFoldersCard } from '../../src/renderer/src/WorkFoldersCard'
import { DEFAULT_APP_PREFERENCES, normalizeAppPreferences } from '../../src/renderer/src/app-preferences'
import { isNextRequestKey } from '../../src/renderer/src/next-request'
import { applyProjectProfile, exportProjectConfigJson, filterSettingsSections, importResultMessage, NO_IMPORT_CONFIRMATION, parseProjectConfigJson, SETTINGS_SECTIONS, type SettingsSectionId } from '../../src/renderer/src/settings-model'
import { MiniDocument, MiniEvent, type MiniElement } from './support/mini-dom'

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
    { id: 'maestro', projectId: 'proj-ficticio', name: 'Mirante', role: 'maestro', runtime: 'codex-cli', status: 'idle' },
    { id: 'dev', projectId: 'proj-ficticio', name: 'Dev', role: 'developer', runtime: 'claude-code', model: 'sonnet', status: 'idle', mission: 'Implementar com testes.' },
    { id: 'reviewer', projectId: 'proj-ficticio', name: 'Reviewer', role: 'reviewer', runtime: 'codex-cli', status: 'idle' },
    { id: 'human', projectId: 'proj-ficticio', name: 'Você', role: 'human', runtime: 'human', status: 'waiting' }
  ],
  connections: [
    { id: 'review-route:dev', projectId: 'proj-ficticio', sourceId: 'dev', targetId: 'reviewer', kind: 'reviews' }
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
  appPreferences: { ...DEFAULT_APP_PREFERENCES },
  notificationPreferences: { enabled: true, showBadge: true, mutedProjectIds: [] },
  onSaveProject: noop,
  onChooseWorkspace: noop,
  onSaveAgent: noop,
  onOpenAgentCreator: noop,
  onSetReviewRoute: noop,
  onApplyRolePreset: noop,
  onSaveVerificationCommand: noop,
  onSaveWorktreeInclude: noop,
  onListWorkFolders: async () => [],
  onRemoveWorkFolder: async () => {},
  onImportProjectProfile: noop,
  onSavePolicy: noop,
  onUpdateAppPreferences: noop,
  onResetAppPreferences: noop,
  onUpdateNotificationPreferences: noop,
  onRecheckTools: noop,
  onDeclarePersonalProfile: noop,
  ...overrides
})

const session = (overrides: Partial<OperatorSessionValue> = {}, settingsOverrides?: Partial<SettingsSessionData>) => ({
  busy: false, launchError: null, clearLaunchError: noop, projectName: 'Projeto Fictício', projectGoal: '', tasks: [], selectedTaskId: '',
  setSelectedTaskId: noop, navigate: noop, openSettings: noop, recoveryPanel: null, mirantePanel: null, miranteChat: null, taskForm: null,
  projectConfiguration: null, policyConfiguration: null, operationsBoard: null, activityTimeline: null, settingsSummary: null,
  settings: settingsData(settingsOverrides),
  showTaskForm: false, showPolicy: false, openPolicy: noop, openProjectForm: noop, exportAudit: noop, toggleTaskForm: noop, ...overrides
}) as OperatorSessionValue

const render = (value: OperatorSessionValue, initialSection?: SettingsSectionId) =>
  renderToStaticMarkup(createElement(OperatorSessionProvider, { value }, createElement(SettingsPage, { initialSection })))

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const rule = (css: string, selector: string) => strip(css).match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? ''

describe('Configurações · layout estilo Orca', () => {
  it('oferece Cursor apenas no modelo de revisão', () => {
    const html = render(session(), 'project')
    expect(html).toContain('Cursor CLI (somente leitura)')
    expect(html).not.toContain('Cursor CLI</option>')
  })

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

  it('seção Projeto permite salvar e mudar a revisão das entregas', () => {
    const html = render(session(), 'project')
    const source = readFileSync('src/renderer/src/SettingsPage.tsx', 'utf8')
    expect(html).toContain('Revisão das entregas')
    expect(html).toContain('Sempre incluir um revisor')
    expect(html).toContain('Incluir revisor quando ajudar')
    expect(html).toContain('Sem revisor, cada entrega vai direto para sua aprovação.')
    expect(source).toContain('reviewPreference !== project?.reviewPreference')
    expect(source).toMatch(/instructions: trimmedInstructions,\s*reviewPreference/)
  })

  it('seção Squad e agentes lista apenas agentes operacionais editáveis e sinaliza execução ativa', () => {
    const html = render(session({}, { activeAgentIds: ['dev'] }), 'squad')
    expect(html).toContain('Agentes do projeto')
    expect(html).not.toContain('Templates de squad')
    expect(html).not.toContain('Web Full-Stack')
    expect(html).toContain('+ Novo agente')
    expect(html).toContain('Configuração de Mirante')
    expect(html).toContain('Configuração de Dev')
    expect(html).toContain('Configuração de Reviewer')
    expect(html).not.toContain('Configuração de Você')
    expect(html).toContain('Em execução (ferramenta travada)')
    expect(html).toContain('Rotas de revisão')
    expect(html).toContain('Reviewer de Dev')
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

  it('seção Worktrees e Git exibe .worktreeinclude, convenções Git, pastas e perfil JSON', () => {
    const html = render(session(), 'worktrees')
    expect(html).toContain('Arquivos copiados (.worktreeinclude)')
    expect(html).toContain('.env.local')
    expect(html).toContain('+ .npmrc')
    expect(html).toContain('Convenções de Git e integração')
    expect(html).toContain('Prefixo de commit das entregas')
    expect(html).toContain('Limpar pastas de trabalho automaticamente quando seguro')
    expect(html).toContain('Pastas de trabalho')
    expect(html).toContain('Perfil de configuração do projeto')
    expect(html).not.toContain('2 worktree(s) antigo(s)')
    expect(html).not.toContain('Limpar worktrees antigos')
    expect(html).not.toContain('Calculando espaço usado…')

    const exported = exportProjectConfigJson({
      project: settingsData().project,
      worktreeInclude: ['.env']
    })
    const parsed = parseProjectConfigJson(exported)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.profile.project.name).toBe('Projeto Fictício')
      expect(parsed.profile.worktreeInclude).toEqual(['.env'])
    }
    expect(parseProjectConfigJson('{invalido').ok).toBe(false)
  })

  describe('Pastas de trabalho · interação', () => {
    let doc: MiniDocument
    let container: MiniElement
    let root: Root
    const workFolders: Array<{ executionId: string; taskTitle: string; safe: boolean; reasons: string[]; unsavedCount: number; bytes: number; confirmationToken: string }> = []
    const onList = vi.fn(async () => [...workFolders])
    const onRemove = vi.fn(async () => {})
    const mount = () => act(() => root.render(createElement(WorkFoldersCard, { projectId: 'proj-ficticio', onList, onRemove })))
    const button = (label: string) => {
      const found = container.querySelectorAll('button').find((item) => item.textContent === label)
      if (!found) throw new Error(`Botão não encontrado: ${label}`)
      return found
    }
    const click = (target: MiniElement) => act(() => { target.dispatchEvent(new MiniEvent('click', { button: 0 })) })

    beforeEach(async () => {
      onList.mockClear()
      onRemove.mockClear()
      workFolders.length = 0
      doc = new MiniDocument()
      const view = { document: doc, HTMLIFrameElement: class {}, event: undefined, addEventListener: () => {}, removeEventListener: () => {} }
      doc.defaultView = view
      vi.stubGlobal('window', view)
      vi.stubGlobal('document', doc)
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
      const { createRoot } = await import('react-dom/client')
      container = doc.createElement('div')
      doc.body.appendChild(container)
      root = createRoot(container as unknown as Element)
    })
    afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals() })

    it('só calcula espaço ao abrir a lista', async () => {
      mount()
      expect(onList).not.toHaveBeenCalled()
      click(button('Mostrar pastas'))
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(onList).toHaveBeenCalledWith({ projectId: 'proj-ficticio' })
      expect(container.textContent).toContain('Nenhuma pasta de trabalho gerenciada pelo Mirante.')
    })

    it('confirma na lista e informa quantos arquivos não salvos serão perdidos', async () => {
      workFolders.push({ executionId: 'exec-ficticia', taskTitle: 'Entrega fictícia', safe: false, reasons: ['Tem arquivos não salvos'], unsavedCount: 3, bytes: 4096, confirmationToken: 'a'.repeat(64) })
      mount()
      click(button('Mostrar pastas'))
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(container.textContent).toContain('4 KB usados')
      click(button('Remover'))
      expect(container.textContent).toContain('3 arquivos não salvos serão enviados para a Lixeira do sistema, onde você poderá recuperá-los.')
      click(button('Confirmar remoção'))
      await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
      expect(onRemove).toHaveBeenCalledWith({ projectId: 'proj-ficticio', executionId: 'exec-ficticia', confirmed: true, expectedUnsavedCount: 3, expectedConfirmationToken: 'a'.repeat(64) })
    })
  })

  describe('importar perfil com ações sensíveis', () => {
    const imported = (extra: Record<string, unknown>) => {
      const parsed = parseProjectConfigJson(JSON.stringify({ version: 1, project: { name: 'Fictício', goal: 'Meta fictícia' }, ...extra }))
      if (!parsed.ok) throw new Error(parsed.error)
      return parsed.profile
    }
    const sensitive = imported({ verificationCommand: 'npm run ficticio', worktreeInclude: ['.env', 'config/local.json'] })
    const fakeCommands = () => {
      const calls: Array<[string, unknown]> = []
      return {
        calls,
        commands: {
          configureProject: async (input: unknown) => { calls.push(['configureProject', input]) },
          setVerificationCommand: async (command: string) => { calls.push(['setVerificationCommand', command]) },
          saveWorktreeInclude: async (entries: string[]) => { calls.push(['saveWorktreeInclude', entries]); return entries }
        }
      }
    }
    const review = (profile: typeof sensitive) => renderToStaticMarkup(createElement(ImportSensitiveReview, { profile, confirmation: NO_IMPORT_CONFIRMATION, busy: false, onChange: noop }))

    it('sem confirmação grava só a identidade e avisa o que ficou de fora', async () => {
      const { calls, commands } = fakeCommands()
      expect(await applyProjectProfile(commands, sensitive, NO_IMPORT_CONFIRMATION, '/demo/ficticio')).toBeUndefined()
      expect(calls.map(([name]) => name)).toEqual(['configureProject'])
      expect(importResultMessage(sensitive, NO_IMPORT_CONFIRMATION)).toBe('Perfil importado. Sem confirmação, não foi aplicado: comando de verificação e .worktreeinclude.')
    })

    it('cada confirmação libera só a própria ação', async () => {
      const onlyCommand = fakeCommands()
      await applyProjectProfile(onlyCommand.commands, sensitive, { verificationCommand: true, worktreeInclude: false }, '/demo/ficticio')
      expect(onlyCommand.calls.slice(1)).toEqual([['setVerificationCommand', 'npm run ficticio']])

      const onlyInclude = fakeCommands()
      expect(await applyProjectProfile(onlyInclude.commands, sensitive, { verificationCommand: false, worktreeInclude: true }, '/demo/ficticio')).toEqual(['.env', 'config/local.json'])
      expect(onlyInclude.calls.slice(1)).toEqual([['saveWorktreeInclude', ['.env', 'config/local.json']]])
      expect(importResultMessage(sensitive, { verificationCommand: true, worktreeInclude: true })).toBe('Perfil importado e aplicado ao projeto.')
    })

    it('mostra o comando e as entradas com as duas confirmações desmarcadas', () => {
      const html = review(sensitive)
      expect(html).toContain('npm run ficticio')
      expect(html).toContain('.env\nconfig/local.json')
      expect(html.match(/type="checkbox"/g)).toHaveLength(2)
      expect(html).not.toContain('checked')
    })

    it('lista vazia avisa que apaga as entradas atuais; perfil sem ação sensível não pede nada', () => {
      expect(review(imported({ worktreeInclude: [] }))).toContain('as entradas atuais serão apagadas')
      expect(review(imported({}))).toBe('')
    })

    it('o App grava o perfil só por applyProjectProfile, repassando a confirmação', () => {
      const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
      const body = app.slice(app.indexOf('const importProjectProfile ='), app.indexOf('const updateNotificationPreferences ='))
      expect(body).toContain('applyProjectProfile(window.mirante.commands, imported, confirmation, workspacePath)')
      expect(body).not.toMatch(/setVerificationCommand|saveWorktreeInclude/)
    })
  })

  it('seção Aparência exibe temas, escala de fonte, terminal embutido e restaurar padrões', () => {
    const html = render(session(), 'appearance')
    expect(html).toContain('Cerrado ao Entardecer')
    expect(html).toContain('Cerrado Manhã')
    expect(html).toContain('Alto Contraste')
    expect(html).toContain('Restaurar padrões')
    expect(html).toContain('Tamanho de fonte da interface')
    expect(html).toContain('Vista inicial ao abrir o Mirante')
    expect(html).toContain('Como conversar com os agentes')
    expect(html).toContain('Enviar enquanto ele trabalha interrompe a execução')
    expect(html).toContain('A conversa com o Mirante continua no Chat')
    expect(html).toContain('Reduzir animações no Escritório')
    expect(html).toContain('Terminal embutido')
    expect(html).toContain('Tamanho da fonte mono')
    expect(html).toContain('Cursor piscante no terminal')
    expect(html).toContain('O Cursor fica no Chat para conversar e ler.')
    expect(normalizeAppPreferences({
      theme: 'cerrado-morning',
      fontScale: 'comfortable',
      defaultView: 'office',
      conversationMode: 'terminal',
      reducedMotion: true,
      terminalFontSize: 15,
      terminalCursorStyle: 'bar',
      terminalCursorBlink: false,
      terminalScrollback: 10000,
      nextRequestShortcut: 'Alt+N',
      officeCity: 'sao-paulo'
    })).toEqual({
      theme: 'cerrado-morning',
      fontScale: 'comfortable',
      defaultView: 'office',
      conversationMode: 'terminal',
      reducedMotion: true,
      terminalFontSize: 15,
      terminalCursorStyle: 'bar',
      terminalCursorBlink: false,
      terminalScrollback: 10000,
      nextRequestShortcut: 'Alt+N',
      officeCity: 'sao-paulo'
    })
    expect(normalizeAppPreferences({ theme: 'invalido', terminalFontSize: 99 })).toEqual(DEFAULT_APP_PREFERENCES)
  })

  it('seção Notificações e atalhos exibe controles de alertas e atalho configurável de próximo pedido', () => {
    const html = render(session({}, { appPreferences: { ...DEFAULT_APP_PREFERENCES, nextRequestShortcut: 'Alt+N' } }), 'notifications')
    expect(html).toContain('Alertas nativos do sistema')
    expect(html).toContain('Manter o Mac acordado enquanto um agente trabalha')
    expect(html).toContain('Quando o agente só espera você, o Mac volta a dormir normalmente.')
    expect(html).toMatch(/<strong>Manter o Mac acordado enquanto um agente trabalha<\/strong><small>Quando o agente só espera você, o Mac volta a dormir normalmente\.<\/small><\/div><input type="checkbox" checked=""/)
    expect(html).toContain('Contador no ícone do aplicativo')
    expect(html).toContain('Silenciar este projeto (Projeto Fictício)')
    expect(html).toContain('Tecla para ir ao próximo pedido')
    expect(html).toContain('<kbd>Alt+N</kbd>')

    const baseKey = { type: 'keydown', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false }
    expect(isNextRequestKey({ ...baseKey, key: 'F8' }, 'F8')).toBe(true)
    expect(isNextRequestKey({ ...baseKey, key: 'n', altKey: true }, 'Alt+N')).toBe(true)
    expect(isNextRequestKey({ ...baseKey, key: 'F8' }, 'Alt+N')).toBe(false)
    expect(isNextRequestKey({ ...baseKey, key: 'j', altKey: true }, 'Alt+J')).toBe(true)
  })

  it('respeita a preferência desligada para não manter o Mac acordado', () => {
    const html = render(session({}, { notificationPreferences: { enabled: true, showBadge: true, mutedProjectIds: [], keepAwake: false } }), 'notifications')
    const control = html.match(/<strong>Manter o Mac acordado enquanto um agente trabalha<\/strong>[\s\S]*?<input type="checkbox"[^>]*>/)?.[0]
    expect(control).toBeDefined()
    expect(control).not.toContain('checked')
  })

  it('seção Auditoria exibe métricas, decisões recentes e desabilita exportar quando ocupado', () => {
    const html = render(session({ busy: true }), 'audit')
    expect(html).toContain('Registro de auditoria')
    expect(html).toContain('>42<')
    expect(html).toContain('Confirmado explicitamente pelo operador.')
    expect(html).toMatch(/<button type="button" class="ui-button ui-button--primary ui-button--sm is-primary" disabled="">Exportar auditoria/)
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

it('mostra as escolhas por trabalho',()=>{
  const html=render(session(),'project')
  for(const label of ['Modo Rápido','Tarefas normais','Revisão','Usa o modelo de cada agente','Vale para todos os agentes que usam a mesma ferramenta.']) expect(html).toContain(label)
})

it('lista e permite retirar comandos fictícios',()=>{
  expect(render(session(),'project')).toContain('Nenhum comando liberado.')
  const html=render(session({},{project:{...settingsData().project!,allowedCommands:['npm test']}}),'project')
  for(const label of ['Comandos liberados','npm test','Remover']) expect(html).toContain(label)
})
