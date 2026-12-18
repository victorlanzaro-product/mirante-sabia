import { useEffect, useMemo, useState } from 'react'
import type { Agent, PolicyAction, PolicyEffect, ProjectBadgeColor, ProviderId, ResourceLimits } from '../../shared/domain'
import { autonomyModeForPolicy, autonomyRules } from '../../shared/mirante-intent'
import type { AutonomyMode } from './WelcomeOnboarding'
import { APP_THEMES, DEFAULT_VIEW_OPTIONS, FONT_SCALE_OPTIONS, NEXT_REQUEST_SHORTCUTS, TERMINAL_CURSOR_STYLES, TERMINAL_FONT_SIZES, TERMINAL_SCROLLBACK_OPTIONS, type NextRequestShortcut, type TerminalCursorStyle } from './app-preferences'
import { useOperatorSession, type SettingsSessionData } from './operator-session'
import { PROJECT_BADGE_SWATCHES, projectColor, projectMarkInk, projectMarkText } from './project-strip-model'
import { runtimeSelectorOptions } from './runtime-provider-view'
import { AGENT_ROLE_LABELS, exportProjectConfigJson, filterSettingsSections, importResultMessage, KEYBOARD_SHORTCUTS, NO_IMPORT_CONFIRMATION, parseProjectConfigJson, POLICY_ACTION_META, SETTINGS_GROUP_LABELS, SETTINGS_SECTIONS, WORKTREE_INCLUDE_PRESETS, type ProfileImportConfirmation, type ProjectConfigProfile, type SettingsGroupId, type SettingsSectionId } from './settings-model'
import { previewSquadTemplate, SQUAD_TEMPLATES, type SquadTemplate } from './squad-templates'
import { RolePresetActions } from './TaskStartPreview'
import { ToolsSettingsPanel } from './ToolsSettingsPanel'
import { VerificationCommandField } from './VerificationCommandField'
import { Button, Field, Notice, Panel, PanelHeader } from './ui'

const DEFAULT_POLICY_RULES: Record<PolicyAction, PolicyEffect> = {
  planning: 'allow',
  consultation: 'allow',
  implementation: 'ask',
  batch_dispatch: 'ask',
  integration: 'ask',
  plan_apply: 'ask'
}

const DEFAULT_LIMITS: ResourceLimits = {
  timeoutMinutes: 30,
  maxConcurrentExecutions: 4,
  consecutiveFailureLimit: 3
}

function ProjectSection({ data, busy }: { data: SettingsSessionData; busy: boolean }) {
  const project = data.project
  const [name, setName] = useState(project?.name ?? '')
  const [goal, setGoal] = useState(project?.goal ?? '')
  const [badgeColor, setBadgeColor] = useState<ProjectBadgeColor | ''>(project?.badgeColor ?? '')
  const [shortCode, setShortCode] = useState(project?.shortCode ?? '')
  const [instructions, setInstructions] = useState(project?.instructions ?? '')

  useEffect(() => {
    setName(project?.name ?? '')
    setGoal(project?.goal ?? '')
    setBadgeColor(project?.badgeColor ?? '')
    setShortCode(project?.shortCode ?? '')
    setInstructions(project?.instructions ?? '')
  }, [project?.id, project?.name, project?.goal, project?.badgeColor, project?.shortCode, project?.instructions])

  const trimmedName = name.trim()
  const trimmedGoal = goal.trim()
  const normalizedShortCode = shortCode.trim().toLocaleUpperCase('pt-BR')
  const trimmedInstructions = instructions.trim()
  const shortCodeError = normalizedShortCode.length > 3 ? 'Use no máximo 3 caracteres.' : undefined

  const dirty =
    trimmedName !== (project?.name ?? '').trim()
    || trimmedGoal !== (project?.goal ?? '').trim()
    || badgeColor !== (project?.badgeColor ?? '')
    || normalizedShortCode !== (project?.shortCode ?? '').trim().toLocaleUpperCase('pt-BR')
    || trimmedInstructions !== (project?.instructions ?? '').trim()

  const canSave = !busy && Boolean(project) && Boolean(trimmedName) && Boolean(trimmedGoal) && !shortCodeError && dirty
  const previewBg = projectColor(project?.id ?? 'preview', badgeColor || undefined)
  const previewInk = projectMarkInk(badgeColor || undefined)
  const previewMark = projectMarkText(trimmedName || project?.name || 'Projeto', normalizedShortCode || undefined)

  const reset = () => {
    setName(project?.name ?? '')
    setGoal(project?.goal ?? '')
    setBadgeColor(project?.badgeColor ?? '')
    setShortCode(project?.shortCode ?? '')
    setInstructions(project?.instructions ?? '')
  }

  return <>
    <Panel labelledBy="settings-project-identity-title">
      <PanelHeader id="settings-project-identity-title" title="Identidade e contexto do projeto" meta="Visível na faixa e enviado ao squad" />
      <div className="settings-panel-body">
        <div className="settings-project-preview" aria-label="Prévia do projeto na faixa">
          <div className="settings-project-preview-chip">
            <span className="cz-project-mark" style={{ background: previewBg, color: previewInk }} aria-hidden="true">{previewMark}</span>
            <strong>{trimmedName || 'Sem nome'}</strong>
          </div>
          <span className="settings-project-preview-meta">{data.workspacePath ?? 'Nenhum workspace selecionado'}</span>
        </div>

        <div className="settings-form-grid">
          <Field
            id="settings-project-name"
            label="Nome do projeto"
            value={name}
            disabled={busy || !project}
            placeholder="Ex.: Mirante Sabiá"
            onChange={(event) => setName(event.target.value)}
          />
          <Field
            id="settings-project-shortcode"
            label="Sigla na faixa (opcional)"
            hint="Até 3 caracteres. Vazio usa a inicial do nome."
            error={shortCodeError}
            value={shortCode}
            maxLength={4}
            disabled={busy || !project}
            placeholder="Ex.: MS"
            onChange={(event) => setShortCode(event.target.value)}
          />

          <div className="settings-swatch-field is-full">
            <span className="settings-swatch-label">Cor do marcador na faixa</span>
            <div className="settings-swatch-row" role="group" aria-label="Cor do marcador na faixa">
              <button
                type="button"
                className={'settings-swatch' + (badgeColor === '' ? ' is-selected' : '')}
                aria-pressed={badgeColor === ''}
                disabled={busy || !project}
                onClick={() => setBadgeColor('')}
              >
                <span className="settings-swatch-dot" style={{ background: projectColor(project?.id ?? 'preview') }} aria-hidden="true" />
                Automática
              </button>
              {PROJECT_BADGE_SWATCHES.map((swatch) => (
                <button
                  key={swatch.id}
                  type="button"
                  className={'settings-swatch' + (badgeColor === swatch.id ? ' is-selected' : '')}
                  aria-pressed={badgeColor === swatch.id}
                  disabled={busy || !project}
                  onClick={() => setBadgeColor(swatch.id)}
                >
                  <span className="settings-swatch-dot" style={{ background: swatch.token }} aria-hidden="true" />
                  {swatch.label}
                </button>
              ))}
            </div>
          </div>

          <Field
            id="settings-project-goal"
            control="textarea"
            className="is-full"
            rows={2}
            label="Objetivo do projeto"
            hint="Resumo de alto nível usado pelo Mirante ao planejar."
            value={goal}
            disabled={busy || !project}
            placeholder="Descreva o propósito principal do projeto"
            onChange={(event) => setGoal(event.target.value)}
          />

          <Field
            id="settings-project-instructions"
            control="textarea"
            className="is-full"
            rows={4}
            label="Instruções permanentes para o squad (opcional)"
            hint="Regras de arquitetura, estilo ou restrições enviadas no contexto de cada execução."
            value={instructions}
            disabled={busy || !project}
            placeholder="Ex.: Sempre rode testes unitários antes de finalizar. Mantenha copy em português do Brasil."
            onChange={(event) => setInstructions(event.target.value)}
          />
        </div>

        <div className="settings-actions-bar">
          <small>{dirty ? 'Há alterações não salvas.' : 'Tudo salvo no registro do projeto.'}</small>
          <div className="settings-actions-buttons">
            {dirty && <Button variant="secondary" size="sm" disabled={busy} onClick={reset}>Descartar</Button>}
            <Button
              variant="primary"
              size="sm"
              disabled={!canSave}
              onClick={() => data.onSaveProject({
                name: trimmedName,
                goal: trimmedGoal,
                badgeColor,
                shortCode: normalizedShortCode,
                instructions: trimmedInstructions
              })}
            >
              Salvar projeto
            </Button>
          </div>
        </div>
      </div>
    </Panel>

    <Panel labelledBy="settings-workspace-title">
      <PanelHeader id="settings-workspace-title" title="Pasta do workspace" meta="Repositório local vinculado" />
      <div className="settings-panel-body">
        <div className="settings-workspace-row">
          <div className="settings-workspace-path">
            <strong>{data.workspacePath ?? 'Nenhuma pasta selecionada'}</strong>
            <small>
              {data.projectInspection?.hasGit
                ? `Git ativo · branch ${data.projectInspection.branch ?? 'desconhecida'}${data.projectInspection.localChangesCount !== undefined ? ` · ${data.projectInspection.localChangesCount} alteração(ões) local(is)` : ''}`
                : data.workspacePath ? 'Pasta sem repositório Git detectado.' : 'Selecione a raiz de um repositório Git para executar o squad.'}
            </small>
          </div>
          <Button variant="secondary" size="sm" disabled={busy} onClick={data.onChooseWorkspace}>
            {data.workspacePath ? 'Trocar pasta' : 'Selecionar workspace'}
          </Button>
        </div>
      </div>
    </Panel>
  </>
}

function AgentConfigCard({
  agent,
  isRunning,
  providers,
  busy,
  onSave
}: {
  agent: Agent
  isRunning: boolean
  providers: SettingsSessionData['runtimeProviders']
  busy: boolean
  onSave: SettingsSessionData['onSaveAgent']
}) {
  const initialProvider: ProviderId = agent.runtime === 'claude-code' ? 'claude-code' : 'codex-cli'
  const [name, setName] = useState(agent.name)
  const [provider, setProvider] = useState<ProviderId>(initialProvider)
  const [model, setModel] = useState(agent.model ?? '')
  const [mission, setMission] = useState(agent.mission ?? '')

  useEffect(() => {
    setName(agent.name)
    setProvider(agent.runtime === 'claude-code' ? 'claude-code' : 'codex-cli')
    setModel(agent.model ?? '')
    setMission(agent.mission ?? '')
  }, [agent.id, agent.name, agent.runtime, agent.model, agent.mission])

  const trimmedName = name.trim()
  const trimmedModel = model.trim()
  const trimmedMission = mission.trim()
  const modelError = /\s/.test(trimmedModel) ? 'O identificador do modelo não pode conter espaços.' : undefined

  const dirty =
    trimmedName !== agent.name.trim()
    || provider !== initialProvider
    || trimmedModel !== (agent.model ?? '').trim()
    || trimmedMission !== (agent.mission ?? '').trim()

  const runtimeChanged = provider !== initialProvider || trimmedModel !== (agent.model ?? '').trim()
  const canSave = !busy && Boolean(trimmedName) && !modelError && dirty && !(runtimeChanged && isRunning)
  const options = runtimeSelectorOptions([...providers])

  return <article className="settings-agent-card" aria-label={`Configuração de ${agent.name}`}>
    <div className="settings-agent-card-head">
      <div className="settings-agent-identity">
        <span className="settings-agent-role">{AGENT_ROLE_LABELS[agent.role]}</span>
        <strong>{agent.name}</strong>
      </div>
      <span className="settings-agent-status">{isRunning ? 'Em execução (ferramenta travada)' : agent.specialistVersion ? `v${agent.specialistVersion}` : 'Pronto'}</span>
    </div>

    <div className="settings-agent-fields">
      <Field
        id={`agent-name-${agent.id}`}
        label="Nome"
        value={name}
        disabled={busy}
        onChange={(event) => setName(event.target.value)}
      />
      <Field
        id={`agent-provider-${agent.id}`}
        control="select"
        label="Ferramenta"
        value={provider}
        disabled={busy || isRunning}
        onChange={(event) => {
          setProvider(event.target.value as ProviderId)
          setModel('')
        }}
      >
        {options.map((item) => (
          <option key={item.provider} value={item.provider} disabled={item.disabled}>
            {item.label}{item.reason ? ` — ${item.reason}` : ''}
          </option>
        ))}
      </Field>
      <Field
        id={`agent-model-${agent.id}`}
        label="Modelo (opcional)"
        error={modelError}
        value={model}
        disabled={busy || isRunning}
        placeholder="Padrão da ferramenta"
        onChange={(event) => setModel(event.target.value)}
      />
      <Field
        id={`agent-mission-${agent.id}`}
        control="textarea"
        className="is-full"
        rows={2}
        label="Missão e instruções do agente"
        value={mission}
        disabled={busy}
        placeholder="Descreva o foco e as responsabilidades deste agente"
        onChange={(event) => setMission(event.target.value)}
      />
    </div>

    <div className="settings-actions-bar">
      <small>{dirty ? 'Alterações pendentes neste agente.' : 'Configuração sincronizada.'}</small>
      <div className="settings-actions-buttons">
        {dirty && <Button variant="secondary" size="sm" disabled={busy} onClick={() => { setName(agent.name); setProvider(initialProvider); setModel(agent.model ?? ''); setMission(agent.mission ?? '') }}>Reverter</Button>}
        <Button
          variant="primary"
          size="sm"
          disabled={!canSave}
          onClick={() => onSave({
            agentId: agent.id,
            name: trimmedName,
            mission: trimmedMission,
            ...(runtimeChanged ? { provider, model: trimmedModel } : {})
          })}
        >
          Salvar agente
        </Button>
      </div>
    </div>
  </article>
}

function SquadSection({ data, busy }: { data: SettingsSessionData; busy: boolean }) {
  const operationalAgents = data.agents.filter((agent) => agent.role !== 'human')
  const developers = operationalAgents.filter((agent) => agent.role === 'developer')
  const reviewers = operationalAgents.filter((agent) => agent.role === 'reviewer')
  const [selectedTemplateId, setSelectedTemplateId] = useState<SquadTemplate['id'] | null>(null)
  const [templateNotice, setTemplateNotice] = useState<string | null>(null)
  const [showNewForm, setShowNewForm] = useState(false)
  const [newName, setNewName] = useState('')
  const [newRole, setNewRole] = useState<'developer' | 'reviewer'>('developer')
  const [newProvider, setNewProvider] = useState<ProviderId>('codex-cli')
  const [newModel, setNewModel] = useState('')
  const [newMission, setNewMission] = useState('')
  const options = runtimeSelectorOptions([...data.runtimeProviders])

  const selectedTemplate = selectedTemplateId ? SQUAD_TEMPLATES.find((item) => item.id === selectedTemplateId) : undefined
  const templatePreview = selectedTemplate ? previewSquadTemplate(selectedTemplate, data.agents) : undefined

  const canCreate = !busy && Boolean(newName.trim()) && Boolean(newMission.trim()) && !/\s/.test(newModel.trim())

  const submitNewAgent = () => {
    if (!canCreate) return
    data.onCreateAgent({
      name: newName.trim(),
      role: newRole,
      provider: newProvider,
      model: newModel.trim() || undefined,
      mission: newMission.trim()
    })
    setNewName('')
    setNewModel('')
    setNewMission('')
    setShowNewForm(false)
  }

  return <>
    <Panel labelledBy="settings-squad-templates-title">
      <PanelHeader id="settings-squad-templates-title" title="Templates de squad" meta="Aplique um conjunto pronto de especialistas em 1 clique" />
      <div className="settings-panel-body">
        <div className="settings-template-grid" role="group" aria-label="Templates de squad">
          {SQUAD_TEMPLATES.map((template) => {
            const selected = template.id === selectedTemplateId
            return (
              <button
                key={template.id}
                type="button"
                className={'settings-choice-card' + (selected ? ' is-selected' : '')}
                aria-pressed={selected}
                disabled={busy}
                onClick={() => { setSelectedTemplateId(selected ? null : template.id); setTemplateNotice(null) }}
              >
                <strong>{template.name}</strong>
                <small>{template.tagline}</small>
              </button>
            )
          })}
        </div>

        {templatePreview && (
          <div className="settings-agent-card" role="region" aria-label={`Prévia do template ${templatePreview.template.name}`}>
            <div className="settings-agent-card-head">
              <strong>{templatePreview.template.name}</strong>
              <span className="settings-agent-status">
                {templatePreview.createCount} novo(s) · {templatePreview.updateCount} atualizado(s)
              </span>
            </div>
            <small>{templatePreview.template.description}</small>
            <ul className="settings-decision-list">
              {templatePreview.items.map((item) => (
                <li key={`${item.specialist.role}-${item.specialist.name}`} className="settings-decision-item">
                  <div>
                    <strong>{AGENT_ROLE_LABELS[item.specialist.role]} · {item.specialist.name}</strong>
                    <p>{item.specialist.mission}</p>
                  </div>
                  <span className={'settings-decision-pill ' + (item.action === 'create' ? 'is-allowed' : 'is-neutral')}>
                    {item.action === 'create' ? 'Criar' : 'Atualizar missão'}
                  </span>
                </li>
              ))}
            </ul>
            <div className="settings-actions-bar">
              <small>Os Devs do template serão ligados automaticamente ao {templatePreview.template.defaultReviewerName}.</small>
              <div className="settings-actions-buttons">
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => setSelectedTemplateId(null)}>Cancelar</Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    data.onApplySquadTemplate(templatePreview.template)
                    setTemplateNotice(`Template "${templatePreview.template.name}" aplicado ao squad.`)
                    setSelectedTemplateId(null)
                  }}
                >
                  Aplicar template
                </Button>
              </div>
            </div>
          </div>
        )}

        {templateNotice && <Notice tone="info" title="Template aplicado">{templateNotice}</Notice>}
      </div>
    </Panel>

    <Panel labelledBy="role-presets-title" className="role-presets-panel">
      <PanelHeader
        id="role-presets-title"
        title="Troca rápida de ferramenta no squad"
        meta={`${operationalAgents.length} agente(s) · ${data.connectionsCount} conexão(ões)`}
      />
      <div className="settings-panel-body">
        <RolePresetActions
          agents={data.agents}
          detections={data.toolDetections}
          busy={busy}
          onApplyPreset={data.onApplyRolePreset}
        />
      </div>
    </Panel>

    <Panel labelledBy="settings-agents-list-title">
      <PanelHeader
        id="settings-agents-list-title"
        title="Agentes do projeto"
        meta="Edite nome, ferramenta, modelo e missão"
        actions={<Button variant="secondary" size="sm" disabled={busy} onClick={() => setShowNewForm((value) => !value)}>{showNewForm ? 'Fechar formulário' : '+ Novo especialista'}</Button>}
      />
      <div className="settings-panel-body">
        {showNewForm && (
          <div className="settings-agent-card" role="region" aria-label="Novo especialista">
            <div className="settings-agent-card-head">
              <strong>Adicionar especialista ao squad</strong>
              <span className="settings-agent-status">Novo agente operacional</span>
            </div>
            <div className="settings-agent-fields">
              <Field
                id="new-agent-name"
                label="Nome"
                value={newName}
                disabled={busy}
                placeholder="Ex.: Dev Frontend"
                onChange={(event) => setNewName(event.target.value)}
              />
              <Field
                id="new-agent-role"
                control="select"
                label="Papel"
                value={newRole}
                disabled={busy}
                onChange={(event) => setNewRole(event.target.value as 'developer' | 'reviewer')}
              >
                <option value="developer">Dev (implementação)</option>
                <option value="reviewer">Reviewer (revisão)</option>
              </Field>
              <Field
                id="new-agent-provider"
                control="select"
                label="Ferramenta"
                value={newProvider}
                disabled={busy}
                onChange={(event) => setNewProvider(event.target.value as ProviderId)}
              >
                {options.map((item) => (
                  <option key={item.provider} value={item.provider} disabled={item.disabled}>
                    {item.label}
                  </option>
                ))}
              </Field>
              <Field
                id="new-agent-model"
                label="Modelo (opcional)"
                value={newModel}
                disabled={busy}
                placeholder="Padrão da ferramenta"
                onChange={(event) => setNewModel(event.target.value)}
              />
              <Field
                id="new-agent-mission"
                control="textarea"
                className="is-full"
                rows={2}
                label="Missão do especialista"
                value={newMission}
                disabled={busy}
                placeholder="Ex.: Focar em acessibilidade, CSS e testes de interface."
                onChange={(event) => setNewMission(event.target.value)}
              />
            </div>
            <div className="settings-actions-bar">
              <small>O especialista entra imediatamente no squad deste projeto.</small>
              <div className="settings-actions-buttons">
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => setShowNewForm(false)}>Cancelar</Button>
                <Button variant="primary" size="sm" disabled={!canCreate} onClick={submitNewAgent}>Criar especialista</Button>
              </div>
            </div>
          </div>
        )}

        <div className="settings-agent-list">
          {operationalAgents.map((agent) => (
            <AgentConfigCard
              key={agent.id}
              agent={agent}
              isRunning={data.activeAgentIds.includes(agent.id)}
              providers={data.runtimeProviders}
              busy={busy}
              onSave={data.onSaveAgent}
            />
          ))}
        </div>
      </div>
    </Panel>

    {developers.length > 0 && reviewers.length > 0 && (
      <Panel labelledBy="settings-review-routes-title">
        <PanelHeader id="settings-review-routes-title" title="Rotas de revisão" meta="Quem revisa as entregas de cada Dev" />
        <div className="settings-panel-body">
          <div className="settings-policy-list">
            {developers.map((dev) => {
              const route = data.connections.find((connection) => connection.kind === 'reviews' && connection.sourceId === dev.id)
              return (
                <div key={dev.id} className="settings-policy-row">
                  <div className="settings-policy-info">
                    <strong>{dev.name}</strong>
                    <small>{dev.mission ?? 'Desenvolvedor do squad'}</small>
                  </div>
                  <select
                    aria-label={`Reviewer de ${dev.name}`}
                    className="ui-field-control"
                    value={route?.targetId ?? ''}
                    disabled={busy}
                    onChange={(event) => {
                      if (event.target.value) data.onSetReviewRoute(dev.id, event.target.value)
                    }}
                  >
                    {!route && <option value="">Escolher Reviewer…</option>}
                    {reviewers.map((reviewer) => (
                      <option key={reviewer.id} value={reviewer.id}>{reviewer.name}</option>
                    ))}
                  </select>
                </div>
              )
            })}
          </div>
        </div>
      </Panel>
    )}
  </>
}

function GovernanceSection({ data, busy }: { data: SettingsSessionData; busy: boolean }) {
  const savedRules = data.policy?.rules ?? DEFAULT_POLICY_RULES
  const savedLimits = data.policy?.limits ?? DEFAULT_LIMITS

  const [rules, setRules] = useState<Record<PolicyAction, PolicyEffect>>(savedRules)
  const [limits, setLimits] = useState<ResourceLimits>(savedLimits)
  const [autonomy, setAutonomy] = useState<AutonomyMode>(() => data.policy ? autonomyModeForPolicy(data.policy) : 'approval')

  useEffect(() => {
    const nextRules = data.policy?.rules ?? DEFAULT_POLICY_RULES
    const nextLimits = data.policy?.limits ?? DEFAULT_LIMITS
    setRules(nextRules)
    setLimits(nextLimits)
    setAutonomy(data.policy ? autonomyModeForPolicy(data.policy) : 'approval')
  }, [data.policy])

  const dirty =
    POLICY_ACTION_META.some(({ action }) => rules[action] !== savedRules[action])
    || limits.timeoutMinutes !== savedLimits.timeoutMinutes
    || limits.maxConcurrentExecutions !== savedLimits.maxConcurrentExecutions
    || limits.consecutiveFailureLimit !== savedLimits.consecutiveFailureLimit

  const breakerOpen = data.policyDecisions.some((decision) => !decision.allowed && decision.reason.includes('Circuit breaker'))

  const chooseAutonomy = (mode: AutonomyMode) => {
    setAutonomy(mode)
    setRules((current) => ({ ...current, ...autonomyRules(mode) }))
  }

  return <>
    <Panel labelledBy="settings-autonomy-title">
      <PanelHeader id="settings-autonomy-title" title="Modo de autonomia do Mirante" meta={`${data.policyDecisions.length} decisão(ões) auditada(s)`} />
      <div className="settings-panel-body">
        <div className="settings-autonomy-cards" role="group" aria-label="Modo de autonomia do Mirante">
          <button
            type="button"
            className={'settings-autonomy-card' + (autonomy === 'approval' ? ' is-selected' : '')}
            aria-pressed={autonomy === 'approval'}
            disabled={busy}
            onClick={() => chooseAutonomy('approval')}
          >
            <strong>Sempre pedir minha aprovação</strong>
            <span>O Mirante prepara cada avanço e aguarda sua confirmação antes de executar ou integrar.</span>
          </button>
          <button
            type="button"
            className={'settings-autonomy-card' + (autonomy === 'autonomous' ? ' is-selected' : '')}
            aria-pressed={autonomy === 'autonomous'}
            disabled={busy}
            onClick={() => chooseAutonomy('autonomous')}
          >
            <strong>Executar sozinho</strong>
            <span>O Mirante pode planejar e delegar sem interromper o fluxo; aprovar e integrar continuam com você.</span>
          </button>
        </div>
      </div>
    </Panel>

    <Panel labelledBy="settings-policy-rules-title">
      <PanelHeader id="settings-policy-rules-title" title="Permissões por ação" meta="Controle granular" />
      <div className="settings-panel-body">
        <div className="settings-policy-list">
          {POLICY_ACTION_META.map(({ action, label, description }) => (
            <div key={action} className="settings-policy-row">
              <div className="settings-policy-info">
                <strong>{label}</strong>
                <small>{description}</small>
              </div>
              <select
                aria-label={label}
                className="ui-field-control"
                value={rules[action]}
                disabled={busy}
                onChange={(event) => {
                  const effect = event.target.value as PolicyEffect
                  setRules((current) => ({ ...current, [action]: effect }))
                  if (action === 'implementation') setAutonomy(effect === 'allow' ? 'autonomous' : 'approval')
                }}
              >
                <option value="allow">Permitir</option>
                <option value="ask">Pedir confirmação</option>
                <option value="deny">Bloquear</option>
              </select>
            </div>
          ))}
        </div>
      </div>
    </Panel>

    <Panel labelledBy="settings-limits-title">
      <PanelHeader id="settings-limits-title" title="Limites de execução" meta="Aplicados antes de iniciar agentes" />
      <div className="settings-panel-body">
        <div className="settings-limits-grid">
          <Field
            id="settings-limit-timeout"
            label="Timeout (minutos)"
            hint="Entre 1 e 240 min."
            type="number"
            min={1}
            max={240}
            value={limits.timeoutMinutes}
            disabled={busy}
            onChange={(event) => setLimits((current) => ({ ...current, timeoutMinutes: Number(event.target.value) }))}
          />
          <Field
            id="settings-limit-concurrent"
            label="Execuções simultâneas"
            hint="Entre 1 e 20 agentes."
            type="number"
            min={1}
            max={20}
            value={limits.maxConcurrentExecutions}
            disabled={busy}
            onChange={(event) => setLimits((current) => ({ ...current, maxConcurrentExecutions: Number(event.target.value) }))}
          />
          <Field
            id="settings-limit-breaker"
            label="Falhas para circuit breaker"
            hint="Entre 1 e 20 falhas seguidas."
            type="number"
            min={1}
            max={20}
            value={limits.consecutiveFailureLimit}
            disabled={busy}
            onChange={(event) => setLimits((current) => ({ ...current, consecutiveFailureLimit: Number(event.target.value) }))}
          />
        </div>

        {breakerOpen && (
          <Notice tone="warning" title="Circuit breaker aberto">
            Corrija a causa das falhas consecutivas antes de aumentar o limite.
          </Notice>
        )}

        <div className="settings-actions-bar">
          <small>{dirty ? 'Há alterações não salvas na governança.' : 'Política sincronizada com o projeto.'}</small>
          <div className="settings-actions-buttons">
            {dirty && <Button variant="secondary" size="sm" disabled={busy} onClick={() => { setRules(savedRules); setLimits(savedLimits); setAutonomy(data.policy ? autonomyModeForPolicy(data.policy) : 'approval') }}>Descartar</Button>}
            <Button variant="primary" size="sm" disabled={busy || !dirty} onClick={() => data.onSavePolicy(rules, limits)}>Salvar governança</Button>
          </div>
        </div>
      </div>
    </Panel>
  </>
}

export function ImportSensitiveReview({ profile, confirmation, busy, onChange }: {
  profile: ProjectConfigProfile
  confirmation: ProfileImportConfirmation
  busy: boolean
  onChange: (confirmation: ProfileImportConfirmation) => void
}) {
  const { verificationCommand, worktreeInclude } = profile
  if (!verificationCommand && !worktreeInclude) return null
  return <>
    <Notice tone="warning" title="Este perfil pede ações sensíveis">
      Confira o conteúdo e marque só o que quiser aplicar. O que ficar desmarcado não muda no projeto.
    </Notice>
    {verificationCommand && (
      <label className="settings-toggle-row">
        <div>
          <strong>Liberar este comando de verificação</strong>
          <code className="settings-import-preview">{verificationCommand}</code>
          <small>Os agentes poderão rodar esse comando sem perguntar, e ele executa código do projeto.</small>
        </div>
        <input
          type="checkbox"
          checked={confirmation.verificationCommand}
          disabled={busy}
          onChange={(event) => onChange({ ...confirmation, verificationCommand: event.target.checked })}
        />
      </label>
    )}
    {worktreeInclude && (
      <label className="settings-toggle-row">
        <div>
          <strong>Substituir o .worktreeinclude do repositório</strong>
          {worktreeInclude.length > 0
            ? <code className="settings-import-preview">{worktreeInclude.join('\n')}</code>
            : <small>Lista vazia: as entradas atuais serão apagadas.</small>}
          <small>Esses arquivos ignorados pelo Git serão copiados para cada novo worktree, onde os agentes podem lê-los.</small>
        </div>
        <input
          type="checkbox"
          checked={confirmation.worktreeInclude}
          disabled={busy}
          onChange={(event) => onChange({ ...confirmation, worktreeInclude: event.target.checked })}
        />
      </label>
    )}
  </>
}

function WorktreesSection({ data, busy }: { data: SettingsSessionData; busy: boolean }) {
  const savedEntries = data.worktreeSettings?.includeEntries ?? []
  const savedText = savedEntries.join('\n')
  const [draft, setDraft] = useState(savedText)
  const [commitPrefix, setCommitPrefix] = useState(data.project?.commitPrefix ?? 'mirante')
  const [autoCleanup, setAutoCleanup] = useState(data.project?.autoCleanupWorktree !== false)
  const [showImport, setShowImport] = useState(false)
  const [importText, setImportText] = useState('')
  const [importConfirmation, setImportConfirmation] = useState<ProfileImportConfirmation>(NO_IMPORT_CONFIRMATION)
  const [profileNotice, setProfileNotice] = useState<string | null>(null)
  const [profileError, setProfileError] = useState<string | null>(null)

  useEffect(() => {
    setDraft(savedText)
  }, [savedText])

  useEffect(() => {
    setCommitPrefix(data.project?.commitPrefix ?? 'mirante')
    setAutoCleanup(data.project?.autoCleanupWorktree !== false)
  }, [data.project?.id, data.project?.commitPrefix, data.project?.autoCleanupWorktree])

  // A confirmação vale só para o JSON e o projeto que estavam na tela.
  useEffect(() => {
    setImportConfirmation(NO_IMPORT_CONFIRMATION)
  }, [importText, showImport, data.project?.id])

  const importPreview = useMemo(() => parseProjectConfigJson(importText), [importText])

  const parsedDraft = draft
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => Boolean(line) && !line.startsWith('#'))

  const dirty = parsedDraft.join('\n') !== savedEntries.join('\n')
  const canEdit = Boolean(data.workspacePath && data.worktreeSettings?.hasGit)
  const removableCount = data.worktreeSettings?.removableCount ?? 0

  const trimmedPrefix = commitPrefix.trim()
  const prefixError = trimmedPrefix.length > 30 ? 'Use no máximo 30 caracteres.' : undefined
  const gitConventionsDirty =
    trimmedPrefix !== (data.project?.commitPrefix ?? 'mirante').trim()
    || autoCleanup !== (data.project?.autoCleanupWorktree !== false)

  const addPreset = (entry: string) => {
    if (parsedDraft.includes(entry)) return
    setDraft((current) => (current.trim() ? `${current.trim()}\n${entry}` : entry))
  }

  const exportedJson = useMemo(
    () => exportProjectConfigJson({ project: data.project, worktreeInclude: savedEntries }),
    [data.project, savedEntries]
  )

  const copyProfile = async () => {
    try {
      await navigator.clipboard?.writeText(exportedJson)
      setProfileNotice('Perfil JSON copiado para a área de transferência.')
      setProfileError(null)
    } catch {
      setProfileError('Não foi possível copiar automaticamente; selecione o JSON manualmente.')
    }
  }

  const downloadProfile = () => {
    const blob = new Blob([exportedJson + '\n'], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'mirante-config.json'
    link.click()
    URL.revokeObjectURL(url)
    setProfileNotice('Arquivo mirante-config.json baixado.')
    setProfileError(null)
  }

  const applyImport = () => {
    if (!importPreview.ok) {
      setProfileError(importPreview.error)
      return
    }
    setProfileError(null)
    data.onImportProjectProfile(importPreview.profile, importConfirmation)
    setProfileNotice(importResultMessage(importPreview.profile, importConfirmation))
    setImportText('')
    setShowImport(false)
  }

  return <>
    <Panel labelledBy="settings-worktree-include-title">
      <PanelHeader id="settings-worktree-include-title" title="Arquivos copiados (.worktreeinclude)" meta="Formato compatível com o Orca" />
      <div className="settings-panel-body">
        <Field
          id="settings-worktree-include"
          control="textarea"
          rows={5}
          label="Caminhos ignorados pelo Git a copiar para cada novo worktree"
          hint="Um caminho relativo por linha (sem curingas nem '..'). Só arquivos ignorados pelo Git entram, e nunca vão para o commit da entrega."
          value={draft}
          disabled={busy || !canEdit}
          placeholder={'.env\n.env.local'}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="settings-preset-row">
          <small>Adicionar rápido:</small>
          {WORKTREE_INCLUDE_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="settings-chip-button"
              disabled={busy || !canEdit || parsedDraft.includes(preset)}
              onClick={() => addPreset(preset)}
            >
              + {preset}
            </button>
          ))}
        </div>
        {!canEdit && (
          <Notice tone="info" title="Repositório Git necessário">
            Selecione um workspace com Git ativo na seção Projeto para editar o arquivo <code>.worktreeinclude</code>.
          </Notice>
        )}
        <div className="settings-actions-bar">
          <small>{dirty ? 'Alterações pendentes em .worktreeinclude.' : `${savedEntries.length} entrada(s) salva(s).`}</small>
          <div className="settings-actions-buttons">
            {dirty && <Button variant="secondary" size="sm" disabled={busy} onClick={() => setDraft(savedText)}>Descartar</Button>}
            <Button variant="primary" size="sm" disabled={busy || !canEdit || !dirty} onClick={() => data.onSaveWorktreeInclude(parsedDraft)}>Salvar .worktreeinclude</Button>
          </div>
        </div>
      </div>
    </Panel>

    <Panel labelledBy="settings-git-conventions-title">
      <PanelHeader id="settings-git-conventions-title" title="Convenções de Git e integração" meta="Commits das entregas e ciclo de vida do worktree" />
      <div className="settings-panel-body">
        <Field
          id="settings-commit-prefix"
          label="Prefixo de commit das entregas"
          hint={`Exemplo gerado: ${trimmedPrefix || 'mirante'}: Implementar página de login`}
          error={prefixError}
          value={commitPrefix}
          disabled={busy || !data.project}
          placeholder="mirante"
          onChange={(event) => setCommitPrefix(event.target.value)}
        />

        <label className="settings-toggle-row">
          <div>
            <strong>Limpar worktree automaticamente após integrar</strong>
            <small>Remove a pasta isolada logo depois que o cherry-pick é aplicado na sua branch local.</small>
          </div>
          <input
            type="checkbox"
            checked={autoCleanup}
            disabled={busy || !data.project}
            onChange={(event) => setAutoCleanup(event.target.checked)}
          />
        </label>

        <div className="settings-actions-bar">
          <small>{gitConventionsDirty ? 'Alterações pendentes nas convenções Git.' : 'Convenções sincronizadas.'}</small>
          <div className="settings-actions-buttons">
            {gitConventionsDirty && (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => { setCommitPrefix(data.project?.commitPrefix ?? 'mirante'); setAutoCleanup(data.project?.autoCleanupWorktree !== false) }}>
                Descartar
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              disabled={busy || !data.project || Boolean(prefixError) || !gitConventionsDirty}
              onClick={() => data.project && data.onSaveProject({
                name: data.project.name,
                goal: data.project.goal,
                commitPrefix: trimmedPrefix,
                autoCleanupWorktree: autoCleanup
              })}
            >
              Salvar convenções
            </Button>
          </div>
        </div>
      </div>
    </Panel>

    <Panel labelledBy="settings-worktree-storage-title">
      <PanelHeader id="settings-worktree-storage-title" title="Áreas isoladas e limpeza" meta="Worktrees gerenciados pelo Mirante" />
      <div className="settings-panel-body">
        <div className="settings-workspace-row">
          <div className="settings-workspace-path">
            <strong>{data.worktreeSettings?.worktreeRoot ?? 'Pasta gerenciada pelo aplicativo'}</strong>
            <small>
              {removableCount > 0
                ? `${removableCount} worktree(s) antigo(s) ou já integrado(s) podem ser removidos com segurança.`
                : 'Nenhum worktree antigo pendente de limpeza.'}
            </small>
          </div>
          <Button variant="secondary" size="sm" disabled={busy || removableCount === 0} onClick={data.onCleanupWorktrees}>
            Limpar worktrees antigos
          </Button>
        </div>
        {data.worktreeNotice && <Notice tone="info" title="Limpeza de worktrees">{data.worktreeNotice}</Notice>}
      </div>
    </Panel>

    <Panel labelledBy="settings-profile-json-title">
      <PanelHeader id="settings-profile-json-title" title="Perfil de configuração do projeto" meta="Exportar ou importar mirante-config.json" />
      <div className="settings-panel-body">
        <div className="settings-inline-row">
          <Button variant="secondary" size="sm" disabled={busy || !data.project} onClick={() => void copyProfile()}>Copiar JSON</Button>
          <Button variant="secondary" size="sm" disabled={busy || !data.project} onClick={downloadProfile}>Baixar mirante-config.json</Button>
          <Button variant="secondary" size="sm" disabled={busy || !data.project} onClick={() => setShowImport((value) => !value)}>
            {showImport ? 'Fechar importação' : 'Importar JSON'}
          </Button>
        </div>
        {profileNotice && <Notice tone="info" title="Perfil de configuração">{profileNotice}</Notice>}
        {profileError && <Notice tone="warning" title="Não foi possível importar">{profileError}</Notice>}
        {showImport && (
          <>
            <Field
              id="settings-import-json"
              control="textarea"
              className="settings-json-box"
              rows={6}
              label="Cole o conteúdo de mirante-config.json"
              value={importText}
              disabled={busy}
              placeholder={exportedJson}
              onChange={(event) => setImportText(event.target.value)}
            />
            {importPreview.ok && <ImportSensitiveReview profile={importPreview.profile} confirmation={importConfirmation} busy={busy} onChange={setImportConfirmation} />}
            <div className="settings-actions-bar">
              <small>Aplica identidade, instruções, convenções Git e as ações que você confirmar.</small>
              <div className="settings-actions-buttons">
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => setShowImport(false)}>Cancelar</Button>
                <Button variant="primary" size="sm" disabled={busy || !importText.trim()} onClick={applyImport}>Aplicar perfil</Button>
              </div>
            </div>
          </>
        )}
      </div>
    </Panel>
  </>
}

function AppearanceSection({ data, busy }: { data: SettingsSessionData; busy: boolean }) {
  const prefs = data.appPreferences
  return <>
    <Panel labelledBy="settings-theme-title">
      <PanelHeader
        id="settings-theme-title"
        title="Tema visual"
        meta="Aplicado imediatamente neste app"
        actions={<Button variant="text" size="sm" disabled={busy} onClick={data.onResetAppPreferences}>Restaurar padrões</Button>}
      />
      <div className="settings-panel-body">
        <div className="settings-theme-grid" role="group" aria-label="Tema visual">
          {APP_THEMES.map((theme) => (
            <button
              key={theme.id}
              type="button"
              className={'settings-theme-card' + (prefs.theme === theme.id ? ' is-selected' : '')}
              aria-pressed={prefs.theme === theme.id}
              disabled={busy}
              onClick={() => data.onUpdateAppPreferences({ theme: theme.id })}
            >
              <span className="settings-theme-swatches" aria-hidden="true">
                {theme.swatches.map((hex) => <i key={hex} style={{ background: hex }} />)}
              </span>
              <strong>{theme.label}</strong>
              <span>{theme.description}</span>
            </button>
          ))}
        </div>
      </div>
    </Panel>

    <Panel labelledBy="settings-density-title">
      <PanelHeader id="settings-density-title" title="Tipografia e vista inicial" />
      <div className="settings-panel-body">
        <div className="settings-swatch-field">
          <span className="settings-swatch-label">Tamanho de fonte da interface</span>
          <div className="settings-segmented-grid" role="group" aria-label="Tamanho de fonte da interface">
            {FONT_SCALE_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={'settings-choice-card' + (prefs.fontScale === option.id ? ' is-selected' : '')}
                aria-pressed={prefs.fontScale === option.id}
                disabled={busy}
                onClick={() => data.onUpdateAppPreferences({ fontScale: option.id })}
              >
                <strong>{option.label}</strong>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="settings-swatch-field">
          <span className="settings-swatch-label">Vista inicial ao abrir o Mirante</span>
          <div className="settings-segmented-grid" role="group" aria-label="Vista inicial ao abrir o Mirante">
            {DEFAULT_VIEW_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={'settings-choice-card' + (prefs.defaultView === option.id ? ' is-selected' : '')}
                aria-pressed={prefs.defaultView === option.id}
                disabled={busy}
                onClick={() => data.onUpdateAppPreferences({ defaultView: option.id })}
              >
                <strong>{option.label}</strong>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
        </div>

        <label className="settings-toggle-row">
          <div>
            <strong>Reduzir animações no Escritório</strong>
            <small>Mantém o cenário e os personagens estáticos para menor distração.</small>
          </div>
          <input
            type="checkbox"
            checked={prefs.reducedMotion}
            disabled={busy}
            onChange={(event) => data.onUpdateAppPreferences({ reducedMotion: event.target.checked })}
          />
        </label>
      </div>
    </Panel>

    <Panel labelledBy="settings-terminal-prefs-title">
      <PanelHeader id="settings-terminal-prefs-title" title="Terminal embutido" meta="xterm · aplicado sem reiniciar sessões" />
      <div className="settings-panel-body">
        <div className="settings-limits-grid">
          <Field
            id="settings-terminal-font-size"
            control="select"
            label="Tamanho da fonte mono"
            value={String(prefs.terminalFontSize)}
            disabled={busy}
            onChange={(event) => data.onUpdateAppPreferences({ terminalFontSize: Number(event.target.value) })}
          >
            {TERMINAL_FONT_SIZES.map((size) => <option key={size} value={size}>{size} px</option>)}
          </Field>

          <Field
            id="settings-terminal-cursor"
            control="select"
            label="Estilo do cursor"
            value={prefs.terminalCursorStyle}
            disabled={busy}
            onChange={(event) => data.onUpdateAppPreferences({ terminalCursorStyle: event.target.value as TerminalCursorStyle })}
          >
            {TERMINAL_CURSOR_STYLES.map((style) => <option key={style.id} value={style.id}>{style.label}</option>)}
          </Field>

          <Field
            id="settings-terminal-scrollback"
            control="select"
            label="Histórico (scrollback)"
            value={String(prefs.terminalScrollback)}
            disabled={busy}
            onChange={(event) => data.onUpdateAppPreferences({ terminalScrollback: Number(event.target.value) })}
          >
            {TERMINAL_SCROLLBACK_OPTIONS.map((lines) => <option key={lines} value={lines}>{lines.toLocaleString('pt-BR')} linhas</option>)}
          </Field>
        </div>

        <label className="settings-toggle-row">
          <div>
            <strong>Cursor piscante no terminal</strong>
            <small>Desligue para manter o cursor estático durante a digitação.</small>
          </div>
          <input
            type="checkbox"
            checked={prefs.terminalCursorBlink}
            disabled={busy}
            onChange={(event) => data.onUpdateAppPreferences({ terminalCursorBlink: event.target.checked })}
          />
        </label>
      </div>
    </Panel>
  </>
}

function NotificationsSection({ data, busy }: { data: SettingsSessionData; busy: boolean }) {
  const prefs = data.notificationPreferences
  const projectId = data.project?.id
  const currentMuted = Boolean(projectId && prefs.mutedProjectIds.includes(projectId))
  const nextRequestKey = data.appPreferences.nextRequestShortcut

  const toggleProjectMute = (muted: boolean) => {
    if (!projectId) return
    const nextMuted = muted
      ? [...new Set([...prefs.mutedProjectIds, projectId])]
      : prefs.mutedProjectIds.filter((id) => id !== projectId)
    data.onUpdateNotificationPreferences({ mutedProjectIds: nextMuted })
  }

  return <>
    <Panel labelledBy="settings-notifications-title">
      <PanelHeader id="settings-notifications-title" title="Notificações do sistema" meta="Pedidos que aguardam sua decisão" />
      <div className="settings-panel-body">
        <div className="settings-toggle-list">
          <label className="settings-toggle-row">
            <div>
              <strong>Alertas nativos do sistema</strong>
              <small>Avisa quando surge um pedido novo em projetos fora de foco ou com a janela minimizada.</small>
            </div>
            <input
              type="checkbox"
              checked={prefs.enabled}
              disabled={busy}
              onChange={(event) => data.onUpdateNotificationPreferences({ enabled: event.target.checked })}
            />
          </label>

          <label className="settings-toggle-row">
            <div>
              <strong>Contador no ícone do aplicativo</strong>
              <small>Exibe o total de pedidos pendentes no badge do Dock / barra de tarefas.</small>
            </div>
            <input
              type="checkbox"
              checked={prefs.showBadge}
              disabled={busy}
              onChange={(event) => data.onUpdateNotificationPreferences({ showBadge: event.target.checked })}
            />
          </label>

          <label className="settings-toggle-row">
            <div>
              <strong>Silenciar este projeto ({data.project?.name ?? 'projeto atual'})</strong>
              <small>Não envia alertas nativos para este projeto; o sino no topo continua atualizado.</small>
            </div>
            <input
              type="checkbox"
              checked={currentMuted}
              disabled={busy || !projectId}
              onChange={(event) => toggleProjectMute(event.target.checked)}
            />
          </label>
        </div>
      </div>
    </Panel>

    <Panel labelledBy="settings-shortcuts-title">
      <PanelHeader id="settings-shortcuts-title" title="Atalhos de teclado" meta="Navegação rápida" />
      <div className="settings-panel-body">
        <Field
          id="settings-next-request-shortcut"
          control="select"
          label="Tecla para ir ao próximo pedido"
          hint="Troque caso F8 conflite com teclas de mídia no seu teclado."
          value={nextRequestKey}
          disabled={busy}
          onChange={(event) => data.onUpdateAppPreferences({ nextRequestShortcut: event.target.value as NextRequestShortcut })}
        >
          {NEXT_REQUEST_SHORTCUTS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </Field>

        <ul className="settings-shortcuts-list" aria-label="Atalhos de teclado">
          {KEYBOARD_SHORTCUTS.map((shortcut, index) => (
            <li key={shortcut.keys}>
              <span>{shortcut.description}</span>
              <kbd>{index === 0 ? nextRequestKey : shortcut.keys}</kbd>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  </>
}

function AuditSection({ data, busy, onExport }: { data: SettingsSessionData; busy: boolean; onExport: () => void }) {
  const recentDecisions = [...data.policyDecisions].reverse().slice(0, 10)
  return <>
    <Panel labelledBy="settings-audit-summary-title">
      <PanelHeader
        id="settings-audit-summary-title"
        title="Registro de auditoria"
        meta="Event Log local em SQLite"
        actions={<Button variant="primary" size="sm" disabled={busy} onClick={onExport}>Exportar auditoria</Button>}
      />
      <div className="settings-panel-body">
        <div className="settings-metrics-grid">
          <div className="settings-metric-card">
            <span>Eventos persistidos</span>
            <strong>{data.eventsCount}</strong>
            <small>{data.exportStatus ?? 'Pronto para exportação'}</small>
          </div>
          <div className="settings-metric-card">
            <span>Decisões de política</span>
            <strong>{data.policyDecisions.length}</strong>
            <small>Avaliações de permissão e limites</small>
          </div>
          <div className="settings-metric-card">
            <span>Execuções registradas</span>
            <strong>{data.executionsCount}</strong>
            <small>{data.specialistsCount} versão(ões) de especialista</small>
          </div>
        </div>

        {recentDecisions.length > 0 ? (
          <ul className="settings-decision-list" aria-label="Últimas decisões de política">
            {recentDecisions.map((decision) => (
              <li key={decision.id} className="settings-decision-item">
                <div>
                  <strong>{POLICY_ACTION_META.find((item) => item.action === decision.action)?.label ?? decision.action}</strong>
                  <p>{decision.reason}</p>
                </div>
                <span className={'settings-decision-pill ' + (decision.allowed ? 'is-allowed' : 'is-denied')}>
                  {decision.allowed ? 'Permitido' : 'Bloqueado'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Notice tone="info" title="Nenhuma decisão de política registrada ainda">
            Quando o Mirante ou um Dev pedir permissão ou atingir um limite, o registro aparece aqui.
          </Notice>
        )}
      </div>
    </Panel>
  </>
}

export function SettingsPage({ initialSection = 'project' }: { initialSection?: SettingsSectionId }) {
  const session = useOperatorSession()
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialSection)
  const [search, setSearch] = useState('')

  const visibleSections = useMemo(() => filterSettingsSections(search), [search])
  const effectiveSection = visibleSections.some((section) => section.id === activeSection)
    ? activeSection
    : visibleSections[0]?.id ?? activeSection
  const activeMeta = SETTINGS_SECTIONS.find((section) => section.id === effectiveSection) ?? SETTINGS_SECTIONS[0]
  const data = session.settings

  const badgeFor = (id: SettingsSectionId): string | undefined => {
    if (!data) return undefined
    if (id === 'squad') return String(data.agents.filter((agent) => agent.role !== 'human').length)
    if (id === 'verification') return data.project?.verificationCommand ? 'ativo' : 'vazio'
    if (id === 'worktrees') return String(data.worktreeSettings?.includeEntries.length ?? 0)
    if (id === 'notifications') return data.notificationPreferences.enabled ? 'ativo' : 'mudo'
    if (id === 'tools') {
      const ready = data.toolDetections?.filter((item) => item.state === 'ready').length
      return ready !== undefined ? `${ready}/${data.toolDetections?.length ?? 0}` : undefined
    }
    if (id === 'audit') return String(data.eventsCount)
    return undefined
  }

  const groups: SettingsGroupId[] = ['project', 'preferences', 'environment']

  return <div className="view-page settings-view">
    <div className="settings-shell">
      <aside className="settings-sidebar" aria-label="Categorias de configurações">
        <div className="settings-sidebar-head">
          <span>Configurações</span>
          <h2>{session.projectName}</h2>
        </div>
        <input
          type="search"
          className="settings-search"
          aria-label="Filtrar configurações"
          placeholder="Filtrar configurações…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <nav className="settings-nav-groups" aria-label="Seções de configurações">
          {visibleSections.length === 0 && <p className="settings-nav-empty">Nenhuma categoria encontrada para "{search}".</p>}
          {groups.map((groupId) => {
            const items = visibleSections.filter((section) => section.group === groupId)
            if (!items.length) return null
            return <div key={groupId} className="settings-nav-group">
              <span className="settings-nav-group-label">{SETTINGS_GROUP_LABELS[groupId]}</span>
              <ul className="settings-nav-list">
                {items.map((section) => {
                  const badge = badgeFor(section.id)
                  const selected = section.id === effectiveSection
                  return <li key={section.id}>
                    <button
                      type="button"
                      className={'settings-nav-item' + (selected ? ' is-active' : '')}
                      aria-current={selected ? 'page' : undefined}
                      onClick={() => setActiveSection(section.id)}
                    >
                      <span>{section.title}</span>
                      {badge && <span className="settings-nav-badge">{badge}</span>}
                    </button>
                  </li>
                })}
              </ul>
            </div>
          })}
        </nav>
      </aside>

      <div className="settings-main" aria-label={activeMeta.title}>
        <div className="settings-section-head">
          <div>
            <h3>{activeMeta.title}</h3>
            <p>{activeMeta.subtitle}</p>
          </div>
          {effectiveSection !== 'audit' && (
            <Button variant="secondary" size="sm" disabled={session.busy} onClick={session.exportAudit}>Exportar auditoria</Button>
          )}
        </div>

        {!data && <>
          {session.projectConfiguration}
          {session.policyConfiguration}
          {session.settingsSummary}
        </>}

        {data && effectiveSection === 'project' && <ProjectSection data={data} busy={session.busy} />}
        {data && effectiveSection === 'squad' && <SquadSection data={data} busy={session.busy} />}
        {data && effectiveSection === 'verification' && <>
          <Panel labelledBy="settings-verification-title" className="verification-settings-panel">
            <PanelHeader id="settings-verification-title" title="Verificação do projeto" meta="Comando liberado para o Dev" />
            <div className="settings-panel-body">
              <VerificationCommandField
                id="settings-verification-command"
                savedCommand={data.project?.verificationCommand}
                suggestedCommand={data.projectInspection?.suggestedVerificationCommand}
                busy={session.busy}
                disabled={!data.workspacePath}
                onSave={data.onSaveVerificationCommand}
              />
            </div>
          </Panel>
          <Panel labelledBy="settings-repo-inspection-title">
            <PanelHeader id="settings-repo-inspection-title" title="Estado do repositório" />
            <div className="settings-panel-body">
              <div className="settings-metrics-grid">
                <div className="settings-metric-card">
                  <span>Git</span>
                  <strong>{data.projectInspection?.hasGit ? 'Ativo' : 'Ausente'}</strong>
                  <small>{data.projectInspection?.branch ?? 'Sem branch detectada'}</small>
                </div>
                <div className="settings-metric-card">
                  <span>Alterações locais</span>
                  <strong>{data.projectInspection?.localChangesCount ?? '—'}</strong>
                  <small>Worktrees partem do último commit</small>
                </div>
                <div className="settings-metric-card">
                  <span>Sugestão do package.json</span>
                  <strong>{data.projectInspection?.suggestedVerificationCommand ?? 'Nenhuma'}</strong>
                  <small>Nunca aplicada sem confirmação</small>
                </div>
              </div>
            </div>
          </Panel>
        </>}
        {data && effectiveSection === 'worktrees' && <WorktreesSection data={data} busy={session.busy} />}
        {data && effectiveSection === 'governance' && <GovernanceSection data={data} busy={session.busy} />}
        {data && effectiveSection === 'appearance' && <AppearanceSection data={data} busy={session.busy} />}
        {data && effectiveSection === 'notifications' && <NotificationsSection data={data} busy={session.busy} />}
        {data && effectiveSection === 'tools' && (
          <ToolsSettingsPanel
            detections={data.toolDetections}
            profiles={data.declaredToolProfiles}
            workspaceReady={Boolean(data.workspacePath)}
            busy={session.busy}
            checking={data.checkingTools}
            error={data.toolsError}
            onRecheck={data.onRecheckTools}
            onDeclareProfile={data.onDeclarePersonalProfile}
          />
        )}
        {data && effectiveSection === 'audit' && <AuditSection data={data} busy={session.busy} onExport={session.exportAudit} />}
      </div>
    </div>
  </div>
}
