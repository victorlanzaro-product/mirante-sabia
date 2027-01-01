import { PermissionCard } from '../PermissionCard'
import { quickToggle } from '../quick-mode-model'
import { useTexts } from '../idiomas/useTexts'
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { StateIconGlyph, stateMeta, type UiState } from '../ui'
import type { UsageRow } from '../ade-model'
import { agentGroups, boardNumbers } from '../agent-groups-model'
import type { OperationalProjection, OperationalRequest } from '../operational-projection'
import { renderInlineMarkdown } from '../inline-markdown'
import { motionProps } from '../agent-motion'
import type { ProgressStrip as ProgressStripData } from '../progress-strip-model'
import { CurrentRequest, type FailureInfo } from './CurrentRequest'
import { ProgressStrip } from './ProgressStrip'
import { miranteSprite, type CastMember } from './cast'
import { Icon, type IconName } from './icons'
import { OfficeScene, type SceneDelegation, type SceneSeat } from './OfficeScene'
import { needsApproach } from './office-desk'
import { fileTree, type ChangedFile, type TimelineItem, type TreeNode } from './session-model'
import { MiranteLiveBody, MiranteReplyBody, type MiranteChatControls } from './MiranteChat'
import type { MiranteChatMessage } from '../mirante-chat-model'
import { chatScroll, mentionsPrepareCard, prepareEntry } from '../prepare-project-model'
import { conversationTabForSelection, warnsBeforeSending } from '../conversation-mode'
import type { AgentConversationMode } from '../app-preferences'

export type WorkMode = 'ade' | 'office'
export type DrawerId = 'plan' | 'tasks' | 'agent' | 'mirante' | 'project'
export interface WorkAgent {
  id: string
  name: string
  state: UiState
  reason?: string
  member: CastMember
  requests: OperationalRequest[]
  /** Frase do balão no Escritório. */
  line?: string
  /** Arquivo ou comando no monitor. */
  screen?: string
  /** Mesa onde o sprite aparece durante consulta ou revisão. */
  visitHostId?: string
  visitKind?: 'consultation' | 'review'
  visitPhase?: 'waiting' | 'joined'
  fatigue?: 'tiring' | 'slumped'
  since?: string
}

export interface WorkspaceProps {
  permissions?: Record<string, import('../../../shared/domain').PermissionRequest>
  onPermission?: (requestId: string, decision: import('../../../shared/domain').PermissionDecision) => Promise<void>
  permissionFocus?: { id: string }
  mode: WorkMode
  demo: boolean
  conversationMode?: AgentConversationMode
  sessionOpenRequest?: number
  agentHasTask?: boolean
  agentWorking?: boolean
  selectedTaskTitle?: string
  reviewPreference?: 'always' | 'as-needed'
  reviewPreferenceRequired?: boolean
  reviewNoticeDismissed?: boolean
  onChooseReviewPreference?: (preference: 'always' | 'as-needed') => void | Promise<boolean>
  onDismissReviewNotice?: () => void
  agents: WorkAgent[]
  selectedAgentId: string
  onSelectAgent: (id: string) => void
  onOpenSession: (id: string) => void
  /** Alterna entre a sala vista de longe e a sessão de um agente. */
  onDistance?: (mode: WorkMode) => void
  onStartMiranteConversation?: (agentId: string) => void
  /** Última instrução do Mirante a um agente: quando muda, o sabiá voa até a mesa dele. */
  delegation?: SceneDelegation
  requests: OperationalRequest[]
  requestPosition?: string
  /** Agora, Próximo e Você, no alto da conversa. */
  strip?: ProgressStripData
  /** Texto original e ação possível de uma falha. */
  failureInfo?: (request: OperationalRequest) => FailureInfo
  /** Só navega: abre a revisão, o plano ou a tela que explica o pedido. Nunca decide. */
  onOpenRequest: (request: OperationalRequest, adjust?: boolean) => void
  nextRequestControl: ReactNode
  timeline: TimelineItem[]
  files: ChangedFile[]
  terminal: ReactNode
  projection: OperationalProjection
  usageNotice?: ReactNode
  miranteMessages: MiranteChatMessage[]
  /** Resposta do Mirante sendo escrita agora (texto visível; vazio = pensando). Ausente: nenhuma. */
  miranteLive?: { text: string }
  /** Anúncio para leitor de tela quando uma resposta termina (nunca durante). */
  miranteAnnouncement?: string
  miranteControls?: Omit<MiranteChatControls, 'answering'>
  draft: string
  onDraft: (value: string) => void
  onSend: () => void
  canSend: boolean
  /** Aviso honesto do que enviar faz (instrução interrompe execução ativa). */
  sendHint?: string
  busy: boolean
  onMiranteSend: (text: string, clear: () => void) => void
  hasDeveloper?: boolean
  quick?: { enabled: boolean; toggle(): void; notice: string }
  /** Mensagem do Mirante fixa no topo da conversa (boas-vindas ou abertura de projeto). Recebe como preencher o campo. */
  miranteIntro?: (fillDraft: (text: string) => void) => ReactNode
  /** Primeiro uso sem agentes: dá espaço à explicação antes de existir uma sessão para selecionar. */
  firstRunWelcome?: boolean
  /** O projeto ainda precisa do "Preparar projeto". Quem decide onde isso aparece é o Workspace. */
  unprepared?: boolean
  /** Cartão "Preparar projeto"; só é desenhado no centro, com o Mirante selecionado. */
  prepareCard?: ReactNode
  /** Muda a cada pedido de "Abrir no terminal": a área central passa para a aba Terminal. */
  terminalRequest?: number
  /** Abre a criação de agente; com `seat`, o agente senta naquela mesa livre. */
  onCreateAgent?: (seat?: number) => void
  onDrawer: (drawer: DrawerId) => void
  usage: UsageRow[]
}

/** Com `agentId` e `state`, o bicho se mexe enquanto trabalha ou revisa. Sem eles, fica parado. */
export function Avatar({ src, size, agentId, state }: { src: string; size: 'sm' | 'md' | 'lg'; agentId?: string; state?: UiState }) {
  return <span className={`cz-avatar is-${size}${src === miranteSprite ? ' is-mirante' : ''}`} aria-hidden="true"><img src={src} alt="" draggable={false} {...(agentId && state ? motionProps(agentId, state) : {})} /></span>
}

function StateText({ state }: { state: UiState }) {
  const meta = stateMeta[state]
  return <span className={`cz-state ui-state--${meta.tone}`}><StateIconGlyph icon={meta.icon} /><span>{meta.label}</span></span>
}

export const RECOMMENDED_REVIEW_PREFERENCE = 'as-needed' as const

/** Com o aviso de revisão à vista, a conversa abre no alto; senão, na última mensagem. */
export function miranteLogScrollTop(input: { reviewChoicePending: boolean; scrollHeight: number }): number {
  return input.reviewChoicePending ? 0 : input.scrollHeight
}

export function ReviewPreferenceChoice({
  selected = RECOMMENDED_REVIEW_PREFERENCE,
  onChoose,
  onDismiss
}: {
  selected?: 'always' | 'as-needed'
  onChoose?: (preference: 'always' | 'as-needed') => void
  onDismiss?: () => void
}) {
  return <section className="cz-review-preference" aria-labelledby="cz-review-preference-title">
    <div className="cz-review-preference-head">
      <span className="mirante-command-label">Antes de montar o time</span>
      {onDismiss && <button type="button" className="cz-icon-button" aria-label="Fechar aviso de revisão" onClick={onDismiss}><Icon name="cross" /></button>}
    </div>
    <h3 id="cz-review-preference-title">Como você quer revisar as entregas?</h3>
    <p>Você continua aprovando cada entrega. Esta escolha só define se outro agente revisa antes.</p>
    <div>
      <button type="button" aria-pressed={selected === 'always'} onClick={() => onChoose?.('always')}>Sempre incluir revisor</button>
      <button type="button" aria-pressed={selected === 'as-needed'} onClick={() => onChoose?.('as-needed')}>Quando fizer sentido <small>Recomendado</small></button>
    </div>
    <small>Você pode mudar isso depois em Configurações do projeto.</small>
  </section>
}

function IconButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return <button type="button" className="cz-icon-button" aria-label={label} title={label} onClick={onClick}><Icon name={icon} /></button>
}

const requestAction: Record<OperationalRequest['kind'], string> = { permission: 'Ver pedido', delivery_approval: 'Revisar entrega', delivery_integration: 'Integrar ou abrir PR', plan: 'Revisar plano', failure: 'Ver erro', block: 'Ver bloqueio', start_task: 'Começar tarefa', ci_fix: 'Ver CI do PR', session: 'Abrir sessão' }
const requestText = (request: OperationalRequest) => request.kind === 'delivery_approval' ? 'Entrega pronta' : request.kind === 'delivery_integration' ? 'Pronta para integrar' : request.kind === 'plan' ? 'Plano pendente' : request.kind === 'failure' ? (request.detail ?? request.label) : request.label

const extension = (name: string) => {
  const kind = name.split('.').pop()?.toLowerCase() ?? ''
  return kind === 'css' ? '#' : kind.slice(0, 4).toUpperCase()
}

function Tree({ nodes, depth, selected, onOpen }: { nodes: TreeNode[]; depth: number; selected?: string; onOpen: (path: string) => void }) {
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  return <ul>{nodes.map((node) => {
    // Pastas do caminho do arquivo aberto começam abertas; as demais, só a raiz.
    const open = closed[node.path] === undefined ? depth === 0 || Boolean(selected?.startsWith(`${node.path}/`)) : !closed[node.path]
    const style = { paddingLeft: 10 + depth * 20 }
    return <li key={node.path}>{node.file
      ? <button type="button" className={'cz-file' + (node.path === selected ? ' is-selected' : '')} aria-current={node.path === selected ? 'true' : undefined} style={{ paddingLeft: 30 + depth * 16 }} title={node.path} onClick={() => onOpen(node.path)}><b>{extension(node.name)}</b><span>{node.name}</span></button>
      : <><button type="button" className="cz-folder" aria-expanded={open} style={style} onClick={() => setClosed((value) => ({ ...value, [node.path]: open }))}><Icon name={open ? 'down' : 'right'} size={14} /><Icon name="folder" size={18} /><span>{node.name}</span></button>
        {open && <Tree nodes={node.children} depth={depth + 1} selected={selected} onOpen={onOpen} />}</>}
    </li>
  })}</ul>
}

function Composer({ quick, id, label, placeholder, value, onChange, onSend, disabled, hint, attach }: { id: string; label: string; placeholder?: string; value: string; onChange: (value: string) => void; onSend: () => void; disabled: boolean; hint?: string; attach?: () => void; quick?: WorkspaceProps["quick"] }) {
  const submit = (event?: FormEvent) => { event?.preventDefault(); if (!disabled && value.trim()) onSend() }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit() } }
  return <form className="cz-composer" onSubmit={submit}>
    {attach && <button type="button" className="cz-icon-button" aria-label="Compartilhar contexto" title="Compartilhar contexto" onClick={attach}><Icon name="clip" size={24} /></button>}
    <label className="sr-only" htmlFor={id}>{label}</label>
    <textarea id={id} rows={1} value={value} placeholder={placeholder ?? `${label}...`} aria-describedby={hint && value ? `${id}-hint` : undefined} onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown} />
    {quick && <button type="button" className="cz-quick" disabled={disabled} aria-pressed={quick.enabled} onClick={quick.toggle} title="Vira tarefa na hora: o Dev faz, o app testa e você aprova.">Rápido</button>}
    <button type="submit" className="cz-send" aria-label="Enviar" disabled={disabled || !value.trim()}><Icon name="send" size={22} /></button>
    {quick?.notice && <small role="status">{quick.notice}</small>}
    {hint && value && <small id={`${id}-hint`}>{hint}</small>}
  </form>
}

const MIRANTE_SUGGESTIONS = [
  'Explique a estrutura deste projeto',
  'Planeje uma nova melhoria',
  'Revise o código e sugira ajustes'
] as const

type CenterTab = 'chat' | 'terminal' | 'code'
const centerTabs: Array<{ id: CenterTab; label: string; icon: IconName }> = [{ id: 'chat', label: 'Conversa', icon: 'chat' }, { id: 'terminal', label: 'Terminal', icon: 'terminal' }, { id: 'code', label: 'Código', icon: 'code' }]

function Timeline({ props, agent, onOpenFile, showPrepare }: { props: WorkspaceProps; agent: WorkAgent; onOpenFile: (path: string) => void; showPrepare: boolean }) {
  const byId = new Map(props.agents.map((item) => [item.id, item]))
  const miranteById = new Map(props.miranteMessages.map((message) => [message.id, message]))
  const controls = props.miranteControls && { ...props.miranteControls, answering: Boolean(props.miranteLive) }
  const introContent = showPrepare ? props.miranteIntro?.(props.onDraft) : null
  const reviewChoicePending = Boolean(agent.member.mirante && props.reviewPreferenceRequired && !props.reviewPreference && !props.reviewNoticeDismissed)
  return <div className="cz-timeline">
    {reviewChoicePending && <ReviewPreferenceChoice selected={props.reviewPreference ?? RECOMMENDED_REVIEW_PREFERENCE} onChoose={props.onChooseReviewPreference} onDismiss={props.onDismissReviewNotice} />}
    {showPrepare && <div className="cz-turn cz-turn-intro">
      <Avatar src={agent.member.sprite} size="sm" />
      <div><strong>Mirante</strong>{introContent}{props.prepareCard}</div>
    </div>}
    {!showPrepare && !props.timeline.length && !agent.requests.length && !(agent.member.mirante && props.miranteLive) && (agent.member.mirante ? (
      <section className="cz-start-here" aria-labelledby="cz-start-here-title">
        <h3 id="cz-start-here-title">Me diga o que você precisa</h3>
        <p>Descreva o resultado esperado. O Mirante organiza o plano e coordena o time.</p>
        <div className="cz-start-chips">
          {MIRANTE_SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="cz-chip"
              onClick={() => {
                props.onDraft(suggestion)
                if (typeof document !== 'undefined') document.getElementById('agent-message')?.focus()
              }}
            >
              {suggestion}
            </button>
          ))}
        </div>
      </section>
    ) : <p className="cz-empty">Nada registrado para {agent.name} ainda.</p>)}
    {props.timeline.map((item) => {
      if (item.kind === 'message' && item.from === 'human') return <p key={item.id} className="cz-bubble"><span className="sr-only">Você: </span>{item.body}</p>
      const author = item.kind === 'message' ? byId.get(item.from) ?? agent : agent
      const reply = item.kind === 'message' && author.member.mirante ? miranteById.get(item.id) : undefined
      if (reply) return <div key={item.id} className="cz-turn"><Avatar src={author.member.sprite} size="sm" /><div><span className="sr-only">{author.name}: </span><MiranteReplyBody message={reply} controls={controls} /></div></div>
      if (item.kind === 'message') return <div key={item.id} className="cz-turn"><Avatar src={author.member.sprite} size="sm" /><div className="cz-md"><span className="sr-only">{author.name}: </span>{renderInlineMarkdown(item.body)}</div></div>
      if (item.kind === 'review_returned') return <details key={item.id} className="cz-work is-review-returned" open>
        <summary><Icon name="down" size={16} /><span>Revisão devolvida{item.reviewerName ? ` por ${item.reviewerName}` : ''}{item.taskTitle ? ` · ${item.taskTitle}` : ''}</span></summary>
        <div className="cz-review-body">
          <p className="cz-review-notes">{item.notes}</p>
          <h4>O que {item.devName ?? 'o Dev'} {item.devStatus === 'received' ? 'recebeu' : 'vai receber'}</h4>
          <ul>{item.devWillReceive.map((entry, index) => <li key={index}><span>{entry}</span></li>)}</ul>
        </div>
      </details>
      return <details key={item.id} className="cz-work" open>
        <summary><Icon name="down" size={16} /><span>{item.title}</span></summary>
        {item.lastAction && <p className="cz-last-action">Última ação: <span>{item.lastAction.label}</span> · <small>há {item.lastAction.ago}</small></p>}
        {(item.files.length > 0 || item.commands.length > 0 || item.error) && <ul>
          {item.files.map((file) => <li key={file.path}><button type="button" title={file.path} onClick={() => onOpenFile(file.path)}><Icon name="file" /><code>{file.path.split('/').pop()}</code><span className="cz-added">+{file.added}</span><span className="cz-removed">−{file.removed}</span></button></li>)}
          {item.commands.map((command) => <li key={command.text} className={command.ok ? 'is-ok' : command.ok === false ? 'is-failed' : undefined}><Icon name={command.ok ? 'check' : command.ok === false ? 'cross' : 'terminal'} /><code>{command.text}</code>{command.ok !== undefined && <span className="sr-only">{command.ok ? 'concluído' : 'falhou'}</span>}</li>)}
          {item.error && <li className="is-failed"><Icon name="cross" /><span>{item.error}</span></li>}
        </ul>}
      </details>
    })}
    {agent.member.mirante && props.miranteLive && controls && <div className="cz-turn"><Avatar src={agent.member.sprite} size="sm" /><div><span className="sr-only">{agent.name}: </span><MiranteLiveBody text={props.miranteLive.text} onStop={controls.onStop} /></div></div>}
  </div>
}

export function Workspace(props: WorkspaceProps) {
  const { mode, agents, requests, projection } = props
  const t = useTexts()
  const [tab, setTab] = useState<CenterTab>(() => conversationTabForSelection(props.conversationMode ?? 'chat', Boolean(agents.find((item) => item.id === props.selectedAgentId)?.member.mirante)))
  const [terminalVisited, setTerminalVisited] = useState(false)
  const [filePath, setFilePath] = useState<string>()
  const [explorerOpen, setExplorerOpen] = useState(props.files.length > 0)
  const explorerTouched = useRef(false)
  useEffect(() => {
    if (!explorerTouched.current && props.files.length > 0) setExplorerOpen(true)
  }, [props.files.length])
  const [agentsOpen, setAgentsOpen] = useState(true)
  const [miranteOpen, setMiranteOpen] = useState(true)
  const isOffice = mode === 'office'
  const terminalVisible = !isOffice && tab === 'terminal'
  useEffect(() => { if (tab === 'terminal') setTerminalVisited(true) }, [tab])
  // Ao ocultar o terminal (Escritório ou troca de aba), solta o foco para não capturar teclas nem leitor de tela.
  useEffect(() => {
    if (terminalVisible || typeof document === 'undefined') return
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.cz-terminal')) document.activeElement.blur()
  }, [terminalVisible])
  const miranteLog = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const focus = props.permissionFocus
    if (!focus) return
    setTab('chat')
    const frame = requestAnimationFrame(() => document.getElementById('permission-' + focus.id)?.focus())
    return () => cancelAnimationFrame(frame)
  }, [props.permissionFocus])
  useEffect(() => { if (props.terminalRequest) setTab('terminal') }, [props.terminalRequest])
  const [reviewNoticeDismissed, setReviewNoticeDismissed] = useState(false)
  const miranteChoicePending = Boolean(props.reviewPreferenceRequired && !props.reviewPreference && !reviewNoticeDismissed)
  const reviewNoticeProps = { reviewNoticeDismissed, onDismissReviewNotice: () => {
    void Promise.resolve(props.onChooseReviewPreference?.(RECOMMENDED_REVIEW_PREFERENCE)).then((saved) => {
      if (saved !== false) setReviewNoticeDismissed(true)
    })
  } }
  useEffect(() => {
    const log = miranteLog.current
    log?.scrollTo({ top: miranteLogScrollTop({ reviewChoicePending: miranteChoicePending, scrollHeight: log.scrollHeight }) })
  }, [props.miranteMessages.length, miranteOpen, props.miranteLive?.text, miranteChoicePending])
  const [miranteDraft, setMiranteDraft] = useState('')
  const agent = agents.find((item) => item.id === props.selectedAgentId)
  const agentWithoutTask = Boolean(agent && !agent.member.mirante && props.agentHasTask === false)
  const conversationModeRef = useRef(props.conversationMode ?? 'chat')
  conversationModeRef.current = props.conversationMode ?? 'chat'
  const selectedIsMiranteRef = useRef(Boolean(agent?.member.mirante))
  selectedIsMiranteRef.current = Boolean(agent?.member.mirante)
  const lastSelectedAgentId = useRef(props.selectedAgentId)
  const mirante = agents.find((item) => item.member.mirante)
  const tree = useMemo(() => fileTree(props.files), [props.files])
  const agentFile = [...props.timeline].reverse().flatMap((item) => item.kind === 'work' ? item.files.map((file) => file.path) : [])[0]
  const shownPath = filePath ?? agentFile
  const file = props.files.find((item) => item.path === shownPath)
  useEffect(() => setFilePath(undefined), [props.selectedAgentId])
  const openFile = (path: string) => { setFilePath(path); setTab('code') }
  const quickFor = (miranteSelected: boolean) => quickToggle({ hasDeveloper: Boolean(props.hasDeveloper), demo: props.demo, miranteSelected }).visible ? props.quick : undefined
  const entry = prepareEntry({ unprepared: Boolean(props.unprepared), demo: props.demo, mode, miranteSelected: Boolean(agent?.member.mirante) })
  const scroll = useRef<HTMLDivElement>(null)
  // Com o cartão no alto, a rolagem só vai a ele ao abrir a conversa ou quando chega um erro que o cita; senão vai ao fim.
  const profileErrors = props.miranteMessages.filter((message) => mentionsPrepareCard(message.body)).length
    + props.timeline.filter((item) => (item.kind === 'message' && mentionsPrepareCard(item.body)) || (item.kind === 'work' && mentionsPrepareCard(item.error))).length
    + props.requests.filter((request) => mentionsPrepareCard(request.detail) || mentionsPrepareCard(request.label)).length
  const lastScroll = useRef<{ tab: CenterTab; agentId: string; card: boolean; errors: number } | undefined>(undefined)
  useEffect(() => {
    const previous = lastScroll.current
    lastScroll.current = { tab, agentId: props.selectedAgentId, card: entry.card, errors: profileErrors }
    if (tab !== 'chat' || !scroll.current) return
    const opened = !previous || previous.tab !== tab || previous.agentId !== props.selectedAgentId || previous.card !== entry.card
    const target = chatScroll({ cardShown: entry.card, opened, profileErrors, previousProfileErrors: previous?.errors ?? 0 })
    if (target === 'card') scroll.current.scrollTop = 0
    else if (target === 'end') scroll.current.scrollTop = scroll.current.scrollHeight
  }, [tab, props.selectedAgentId, props.timeline.length, props.miranteLive?.text, entry.card, profileErrors])

  const groups = agentGroups(agents)
  const orderedAgents = groups.flatMap((group) => group.agentIds.flatMap((id) => agents.filter((item) => item.id === id)))
  const moveAgent = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!delta) return
    event.preventDefault()
    const next = (index + delta + orderedAgents.length) % orderedAgents.length
    selectAgent(orderedAgents[next].id)
    event.currentTarget.closest('.cz-agents')?.querySelectorAll<HTMLElement>('button.cz-agent')[next]?.focus()
  }
  const selectAgent = (agentId: string) => {
    const picked = agents.find((item) => item.id === agentId)
    props.onSelectAgent(agentId)
    setTab(conversationTabForSelection(props.conversationMode ?? 'chat', Boolean(picked?.member.mirante)))
  }
  useEffect(() => {
    if (lastSelectedAgentId.current === props.selectedAgentId) return
    lastSelectedAgentId.current = props.selectedAgentId
    setTab(conversationTabForSelection(conversationModeRef.current, selectedIsMiranteRef.current))
  }, [props.selectedAgentId])
  useEffect(() => {
    if (!props.sessionOpenRequest) return
    setTab(conversationTabForSelection(conversationModeRef.current, selectedIsMiranteRef.current))
  }, [props.sessionOpenRequest])
  const moveTab = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = event.key === 'ArrowRight' ? (index + 1) % 3 : event.key === 'ArrowLeft' ? (index + 2) % 3 : event.key === 'Home' ? 0 : event.key === 'End' ? 2 : undefined
    if (next === undefined) return
    event.preventDefault()
    setTab(centerTabs[next].id)
    document.getElementById(`cz-tab-${centerTabs[next].id}`)?.focus()
  }

  const seats: SceneSeat[] = agents.map((item) => ({
    member: item.member,
    name: item.name,
    state: item.state,
    reason: item.reason,
    ...(item.line ? { line: item.line } : {}),
    ...(item.screen ? { screen: item.screen } : {}),
    ...(item.visitHostId ? { visitHostId: item.visitHostId, visitKind: item.visitKind, visitPhase: item.visitPhase } : {}),
    ...(item.fatigue ? { fatigue: item.fatigue } : {}),
    ...(item.since ? { since: item.since } : {})
  }))
  const left = <nav className="cz-left" aria-label="Arquivos e agentes">
    <section className={'cz-explorer' + (explorerOpen ? '' : ' is-closed')}>
      <h2><button type="button" aria-expanded={explorerOpen} title="Arquivos alterados pelos agentes neste projeto" onClick={() => { explorerTouched.current = true; setExplorerOpen(!explorerOpen) }}>Explorador<Icon name={explorerOpen ? 'down' : 'right'} size={18} /></button></h2>
      {explorerOpen && (tree.length ? <div className="cz-scroll"><Tree nodes={tree} depth={0} selected={shownPath} onOpen={openFile} /></div> : <p className="cz-empty">Os arquivos alterados pelos agentes aparecem aqui.</p>)}
    </section>
    <section className="cz-agents">
      <h2><button type="button" aria-expanded={agentsOpen} onClick={() => setAgentsOpen(!agentsOpen)}>Agentes<Icon name={agentsOpen ? 'down' : 'right'} size={18} /></button></h2>
      {agentsOpen && (agents.length ? <div className="cz-scroll cz-agent-groups">{groups.map((group) => <section key={group.id} className="cz-agent-group" data-group={group.id} aria-labelledby={`cz-group-${group.id}`}>
        <h3 id={`cz-group-${group.id}`}>{group.title} <span>{group.agentIds.length}</span></h3>
        <ul>{group.agentIds.map((id) => {
          const item = orderedAgents.find((candidate) => candidate.id === id)!
          const index = orderedAgents.indexOf(item)
          return <li key={item.id}>
            <button type="button" className={'cz-agent' + (item.id === props.selectedAgentId ? ' is-selected' : '')} aria-current={item.id === props.selectedAgentId ? 'true' : undefined} title={item.reason} onClick={() => selectAgent(item.id)} onKeyDown={(event) => moveAgent(event, index)}>
              <Avatar src={item.member.sprite} size="md" agentId={item.id} state={item.state} /><span><strong>{item.name}</strong><StateText state={item.state} /></span>
            </button>
          </li>
        })}</ul>
      </section>)}</div> : <p className="cz-empty">Nenhum agente registrado ainda.</p>)}
    </section>
  </nav>

  const center = <section className="cz-center" aria-label="Sessão do agente" hidden={isOffice} inert={isOffice || undefined} aria-hidden={isOffice || undefined} style={isOffice ? { display: 'none' } : undefined}>
    <div className="cz-center-tabs"><div role="tablist" aria-label="Sessão">{centerTabs.map((item, index) => <button key={item.id} id={`cz-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} aria-controls="cz-tab-panel" tabIndex={tab === item.id ? 0 : -1} onClick={() => setTab(item.id)} onKeyDown={(event) => moveTab(event, index)}><Icon name={item.icon} />{item.label}</button>)}</div>
      <IconButton icon="more" label="Detalhes do agente" onClick={() => props.onDrawer('agent')} /></div>
    {agent && tab === 'chat' && <div className="cz-pinned">
      {props.strip && !entry.card && <ProgressStrip strip={props.strip} />}
      <CurrentRequest failureInfo={props.failureInfo} quiet={Boolean(props.strip)} requests={requests} focus={{ id: agent.id, name: agent.name, sprite: agent.member.sprite, state: agent.state, activity: agent.line ?? agent.reason }} agents={agents.map((item) => ({ id: item.id, name: item.name, sprite: item.member.sprite, state: item.state }))} requestAction={requestAction} requestPosition={props.requestPosition} workingCount={agents.filter((item) => item.state === 'running' || item.state === 'reviewing').length} onOpenRequest={props.onOpenRequest} />
      {Object.values(props.permissions ?? {}).filter(r => r.agentId === agent.id && r.status === 'pending')
      .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt)).map(r =>
        <PermissionCard key={r.id} request={r} name={agent.name} decide={decision =>
          props.onPermission!(r.id, decision)} />)}
    </div>}
    <div ref={scroll} id="cz-tab-panel" role="tabpanel" aria-labelledby={`cz-tab-${tab}`} className="cz-center-scroll" tabIndex={-1}>
      {props.firstRunWelcome && !agent
        ? <div className="cz-turn cz-turn-intro"><div><strong>Mirante</strong>{props.miranteIntro?.(setMiranteDraft)}</div></div>
        : agent ? <header className="cz-session-head"><Avatar src={agent.member.sprite} size="lg" agentId={agent.id} state={agent.state} /><div><h2 id="ade-session-title" tabIndex={-1}>{agent.name}</h2><StateText state={agent.state} /></div></header> : <p className="cz-empty">Selecione um agente.</p>}
      {agent && tab === 'chat' && agentWithoutTask && <section className="cz-empty" role="status">
        <p>Este agente ainda não tem uma tarefa. Peça ao Mirante para criar ou atribuir uma, ou use o terminal diretamente.</p>
        <div className="cz-actions">
          {mirante && <button type="button" className={requests.length ? 'cz-outline' : 'cz-primary is-primary'} onClick={() => { setTab('chat'); (props.onStartMiranteConversation ?? props.onOpenSession)(mirante.id) }}>Falar com o Mirante</button>}
          <button type="button" className="cz-outline" onClick={() => setTab('terminal')}>Abrir terminal</button>
        </div>
      </section>}
      {agent && tab === 'terminal' && agentWithoutTask && <section className="cz-empty" role="status">
        <p>Este agente ainda não tem uma tarefa. Peça ao Mirante para criar ou atribuir uma; a sessão do terminal continua aberta.</p>
        {mirante && <div className="cz-actions"><button type="button" className="cz-outline" onClick={() => { setTab('chat'); (props.onStartMiranteConversation ?? props.onOpenSession)(mirante.id) }}>Falar com o Mirante</button></div>}
      </section>}
      {agent && tab === 'chat' && !agentWithoutTask && <Timeline props={{ ...props, ...reviewNoticeProps }} agent={agent} onOpenFile={openFile} showPrepare={entry.card} />}
      {(tab === 'terminal' || terminalVisited) && <div className="cz-terminal" hidden={tab !== 'terminal'} inert={tab !== 'terminal' || undefined} aria-hidden={tab !== 'terminal' || undefined} style={tab !== 'terminal' ? { display: 'none' } : undefined}>{props.terminal}</div>}
      {tab === 'code' && (file ? <section className="cz-code" aria-label={`Alterações em ${file.path}`}>
        <header><code>{file.path}</code><span className="cz-added">+{file.added}</span><span className="cz-removed">−{file.removed}</span><small>Último diff registrado · somente leitura</small></header>
        <pre tabIndex={0}>{file.lines.filter((line) => !/^(---|\+\+\+|index |new file|deleted file)/.test(line.text)).map((line, index) => <span key={index} className={`is-${line.kind}`}>{line.text || ' '}{'\n'}</span>)}</pre>
      </section> : <p className="cz-empty">Sem alterações registradas para mostrar.</p>)}
    </div>
    {agent && tab === 'chat' && !agentWithoutTask && <>
      {props.selectedTaskTitle && <p className="cz-message-target" role="note">Mensagem destinada à tarefa: <strong>{props.selectedTaskTitle}</strong></p>}
      {warnsBeforeSending(Boolean(agent.member.mirante), props.agentWorking ?? false) && <aside className="cz-empty" role="note">
        <strong>Enviar uma orientação interrompe a execução de “{props.selectedTaskTitle ?? 'esta tarefa'}”.</strong>
        <div className="cz-actions"><button type="button" className="cz-outline" onClick={() => setTab('terminal')}>Abrir terminal</button></div>
      </aside>}
      <Composer id="agent-message" quick={quickFor(Boolean(agent.member.mirante))} label={agent.member.mirante ? 'Mensagem para o Mirante' : `Mensagem para ${agent.name}`} placeholder={agent.member.mirante ? 'Me diga o que você precisa...' : undefined} value={props.draft} onChange={props.onDraft} onSend={props.onSend} disabled={props.busy || !props.canSend || Boolean(agent.member.mirante && props.miranteLive)} hint={props.agentWorking ? undefined : props.sendHint} attach={() => props.onDrawer('agent')} />
    </>}
  </section>

  // Os pedidos do agente aberto já estão no centro; aqui fica só o que vem depois dele.
  // Sem pedido próprio, o centro mostra o primeiro da fila: ele também não se repete.
  const shownId = tab === 'chat' && agent && !agent.requests.length ? requests[0]?.id : undefined
  const after = requests.filter((request) => request.id !== shownId && !agent?.requests.some((item) => item.id === request.id))
  const queue = after.length ? <section className="cz-panel cz-after" aria-labelledby="cz-after-title">
    <header><h2 id="cz-after-title">Depois deste <span>{after.length}</span></h2>{props.nextRequestControl}</header>
    <ul className="cz-scroll">{after.map((request) => {
      const owner = agents.find((item) => item.id === request.agentId)
      return <li key={request.id}><button type="button" title={`${requestAction[request.kind]}: ${request.detail ?? request.label}`} onClick={() => props.onOpenRequest(request)}>{owner && <Avatar src={owner.member.sprite} size="sm" />}<span><strong>{owner?.name ?? request.agentId}</strong><small>{requestText(request)}</small></span></button></li>
    })}</ul>
  </section> : null

  const columnCount = (id: string) => projection.board.find((column) => column.id === id)?.tasks.length ?? 0
  const numbers = boardNumbers({ queued: columnCount('ideas'), running: projection.board.find((column) => column.id === 'doing')?.tasks.filter((item) => item.status !== 'failed').length ?? 0, reviewing: columnCount('review'), awaitingYou: projection.counters.awaitingYou, done: columnCount('done') })
  const board = <section className="cz-panel cz-board" aria-labelledby="cz-board-title">
    <header><h2 id="cz-board-title">Quadro</h2><IconButton icon="more" label="Abrir quadro completo" onClick={() => props.onDrawer('tasks')} /></header>
    <ul>{numbers.map((item) => <li key={item.id}><button type="button" data-stage={item.id} onClick={() => props.onDrawer('tasks')}><b>{item.count}</b><span>{item.label}</span></button></li>)}</ul>
  </section>

  const lastMirante = props.miranteMessages.slice(-6)
  const panelControls = props.miranteControls && { ...props.miranteControls, answering: Boolean(props.miranteLive) }
  // O cartão nunca vem pela coluna direita: lá ficam só as boas-vindas.
  const introContent = mode === 'ade' && !props.firstRunWelcome && !agent?.member.mirante ? props.miranteIntro?.(setMiranteDraft) : null
  const intro = introContent ? <div className="cz-turn cz-turn-intro">{mirante && <Avatar src={mirante.member.sprite} size="sm" />}<div><strong>Mirante</strong>{introContent}</div></div> : null
  const miranteSession = <section className={'cz-panel cz-mirante' + (miranteOpen ? '' : ' is-closed')} aria-labelledby="cz-mirante-title">
    <header><button type="button" className="cz-icon-button" aria-label={miranteOpen ? 'Recolher sessão do Mirante' : 'Mostrar sessão do Mirante'} aria-expanded={miranteOpen} onClick={() => setMiranteOpen(!miranteOpen)}><Icon name={miranteOpen ? 'down' : 'right'} /></button><h2 id="cz-mirante-title">Sessão do Mirante</h2><IconButton icon="more" label="Planejar com o Mirante" onClick={() => props.onDrawer('mirante')} /></header>
    {miranteOpen && <>
      {mirante && <div className="cz-mirante-head"><Avatar src={mirante.member.sprite} size="lg" agentId={mirante.id} state={mirante.state} /><div><strong>{mirante.name}</strong><StateText state={mirante.state} /></div></div>}
      <div ref={miranteLog} className="cz-scroll cz-mirante-log">{miranteChoicePending && <ReviewPreferenceChoice selected={props.reviewPreference ?? RECOMMENDED_REVIEW_PREFERENCE} onChoose={props.onChooseReviewPreference} onDismiss={reviewNoticeProps.onDismissReviewNotice} />}{intro}{lastMirante.length ? lastMirante.map((message) => message.from === 'human' ? <p key={message.id} className="cz-bubble"><span className="sr-only">Você: </span>{message.body}</p>
        : <div key={message.id} className="cz-turn">{mirante && <Avatar src={mirante.member.sprite} size="sm" />}<div><strong>Mirante</strong> <time dateTime={message.occurredAt}>{new Date(message.occurredAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</time><MiranteReplyBody message={message} controls={panelControls} /></div></div>) : !intro && !props.miranteLive && <p className="cz-empty">Descreva o resultado que você quer. O Mirante monta o plano.</p>}
        {props.miranteLive && panelControls && <div className="cz-turn">{mirante && <Avatar src={mirante.member.sprite} size="sm" />}<div><strong>Mirante</strong><MiranteLiveBody text={props.miranteLive.text} onStop={panelControls.onStop} /></div></div>}</div>
      <Composer id="mirante-message" quick={quickFor(true)} label="Mensagem para o Mirante" placeholder="Mensagem…" value={miranteDraft} onChange={setMiranteDraft} disabled={props.busy || Boolean(props.miranteLive)} onSend={() => { props.onMiranteSend(miranteDraft, () => setMiranteDraft('')) }} />
    </>}
  </section>

  const openPrepare = () => {
    if (!mirante) return
    setTab('chat')
    if (isOffice) (props.onStartMiranteConversation ?? props.onOpenSession)(mirante.id)
    else props.onSelectAgent(mirante.id)
  }
  const prepareButton = <button type="button" className="cz-prepare-open" onClick={openPrepare}>Preparar projeto</button>
  const distance = isOffice ? 'far' : 'near'
  const approached = isOffice && agent && needsApproach(agent.state)
  const deskSession = approached && agent ? (close: () => void) => <aside className="cz-desk-session" aria-label={`Sessão de ${agent.name}`}>
    <header className="cz-session-head"><Avatar src={agent.member.sprite} size="md" agentId={agent.id} state={agent.state} /><div><h2>{agent.name}</h2><StateText state={agent.state} /></div><button type="button" className="cz-icon-button" aria-label={t.office.closePanel} onClick={close}><Icon name="cross" /></button></header>
    <p>{agent.line || agent.reason}</p>
    {agent.requests.length > 0 && <div className="cz-actions">{agent.requests.map((request, index) => <button key={request.id} type="button" className={index ? 'cz-outline' : 'cz-primary is-primary'} onClick={() => props.onOpenRequest(request)}>{requestAction[request.kind]}</button>)}</div>}
    <div className="cz-distance" role="group" aria-label="Distância da sala">
      <button type="button" aria-pressed="true" onClick={() => props.onDistance?.('office')}>Longe</button>
      <button type="button" onClick={() => props.onOpenSession(agent.id)}>Perto</button>
    </div>
  </aside> : undefined
  return <div className={`cz-work-area is-${mode}`} data-distance={distance}>
    <div className="usage-limit-slot" hidden={!props.usageNotice}>{props.usageNotice}</div>
    {isOffice && <div className="cz-office-stage"><OfficeScene seats={seats} selectedAgentId={props.selectedAgentId} delegation={props.delegation} replayDelegation={props.demo} onCreateAgentAtSeat={props.onCreateAgent} card={deskSession} onSelect={(agentId) => { selectAgent(agentId); const picked = agents.find((item) => item.id === agentId); if (!picked || !needsApproach(picked.state)) props.onOpenSession(agentId) }} onStartConversation={(agentId) => { setTab('chat'); (props.onStartMiranteConversation ?? props.onOpenSession)(agentId) }} />{entry.button === 'office' && <div className="cz-prepare-cta">{prepareButton}</div>}</div>}
    {!isOffice && left}
    {center}
    {!isOffice && <aside className="cz-right" aria-label="Pedidos, quadro e Mirante">
      {entry.button === 'right' && <div className="cz-prepare-cta">{prepareButton}</div>}{queue}{board}{mode === 'ade' && !props.firstRunWelcome && !agent?.member.mirante && miranteSession}
      {props.usage.length > 0 && <details className="cz-usage"><summary>Uso</summary><ul>{props.usage.map((row) => <li key={row.provider}><b>{row.label}</b> entrada {row.inputTokens} · saída {row.outputTokens} · custo {row.cost}</li>)}</ul></details>}
    </aside>}
    <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{props.miranteAnnouncement ?? ''}</span>
  </div>
}

/** Gaveta modal com as ferramentas que saíram da tela principal. */
export function Drawer({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  const origin = useRef<Element | null>(null)
  useEffect(() => {
    origin.current = document.activeElement
    panel.current?.querySelector<HTMLElement>('h2')?.focus()
    return () => { if (origin.current instanceof HTMLElement && origin.current.isConnected) origin.current.focus() }
  }, [])
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return }
    if (event.key !== 'Tab') return
    const items = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary, [tabindex="0"]') ?? []).filter((item) => item.offsetParent)
    const edge = event.shiftKey ? items[0] : items.at(-1)
    if (items.length && (document.activeElement === edge || !panel.current?.contains(document.activeElement))) { event.preventDefault(); (event.shiftKey ? items.at(-1) : items[0])?.focus() }
  }
  return <div className="cz-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={panel} className={'cz-drawer' + (wide ? ' is-wide' : '')} role="dialog" aria-modal="true" aria-labelledby="cz-drawer-title" onKeyDown={onKeyDown}>
      <header><h2 id="cz-drawer-title" tabIndex={-1}>{title}</h2><button type="button" className="cz-icon-button" aria-label="Fechar" onClick={onClose}><Icon name="cross" /></button></header>
      <div className="cz-drawer-body">{children}</div>
    </div>
  </div>
}
