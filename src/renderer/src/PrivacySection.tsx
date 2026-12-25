import { useContext, useRef, useState, type ReactNode } from 'react'
import { MAX_REPORT_CHARS, REPORTS_PAGE, TOOL_COMPANIES, type PreparedReport, type ReportKind } from '../../shared/privacy'
import { TOOL_CATALOG, type ToolProvider } from '../../shared/tool-detection'
import { LanguageContext, useTexts } from './idiomas/useTexts'
import type { PrivacyActions, SettingsSessionData } from './operator-session'
import { Button, EmptyState, Field, Notice, Panel, PanelHeader, Tabs } from './ui'

type Tab = 'privacy' | 'feedback'
const PANEL_ID = 'privacy-panel'
const tabId = (tab: Tab) => `privacy-tab-${tab}`

export function PrivacySection({ data, onConnectTool }: { data: SettingsSessionData; onConnectTool: () => void }) {
  const texts = useTexts().privacy
  const [tab, setTab] = useState<Tab>('privacy')
  return <>
    <Tabs<Tab>
      items={[{ id: 'privacy', label: texts.tabs.privacy }, { id: 'feedback', label: texts.tabs.feedback }]}
      selected={tab} onSelect={setTab} label={texts.title} tabId={tabId} panelId={PANEL_ID}
    />
    <div id={PANEL_ID} className="privacy-panel" role="tabpanel" aria-labelledby={tabId(tab)}>
      {tab === 'feedback' ? <Feedback actions={data.privacy} /> : <>
        <p className="privacy-lead">{texts.lead}</p>
        <Panel labelledBy="privacy-facts-title">
          <PanelHeader id="privacy-facts-title" title={texts.factsTitle} />
          <dl className="privacy-facts">
            {texts.facts.map((fact) => <div key={fact.title}>
              <dt>{fact.title}</dt>
              <dd>{fact.before}{fact.strong && <b>{fact.strong}</b>}{fact.after}</dd>
            </div>)}
          </dl>
        </Panel>
        <ConnectedTools data={data} onConnectTool={onConnectTool} />
        {data.project && <ProjectData key={data.project.id} name={data.project.name} working={data.activeAgentIds.length > 0} actions={data.privacy} />}
      </>}
    </div>
  </>
}

function ConnectedTools({ data, onConnectTool }: { data: SettingsSessionData; onConnectTool: () => void }) {
  const { ai, retry } = useTexts().privacy
  const [failedRules, setFailedRules] = useState<ToolProvider>()
  const ready = TOOL_CATALOG.filter(({ provider }) => data.toolDetections?.some((item) => item.provider === provider && item.state === 'ready'))
  const checking = data.checkingTools || Boolean(data.privacy && !data.toolDetections && !data.toolsError)
  // Sem resposta de uma ferramenta não dá para afirmar que nada sai do computador.
  const failed = Boolean(data.toolsError) || (!ready.length && Boolean(data.toolDetections?.some((item) => item.state === 'error')))

  const openRules = (provider: ToolProvider) => {
    setFailedRules(undefined)
    if (data.privacy) data.privacy.openRules(provider).catch(() => setFailedRules(provider))
    else window.open(TOOL_COMPANIES[provider].rulesUrl, '_blank', 'noopener,noreferrer')
  }

  let content: ReactNode
  if (checking) content = <p className="privacy-muted" role="status">{ai.loading}</p>
  else if (failed) content = <Notice tone="error" title={ai.errorTitle} actions={<Button size="sm" onClick={data.onRecheckTools}>{retry}</Button>}>{ai.errorText}</Notice>
  else if (!ready.length) content = <EmptyState title={ai.noneTitle} action={<Button size="sm" onClick={onConnectTool}>{ai.noneAction}</Button>}>{ai.noneText}</EmptyState>
  else content = <>
    <p className="privacy-muted">{ai.text}</p>
    {ready.map(({ provider, name }) => <div key={provider} className="privacy-row">
      <strong>{name} · {TOOL_COMPANIES[provider].company}</strong>
      <button type="button" className="privacy-link" onClick={() => openRules(provider)}>{ai.rules(TOOL_COMPANIES[provider].company)} <span aria-hidden="true">↗</span></button>
    </div>)}
    {failedRules && <p className="privacy-muted" role="alert">{ai.rulesError} <code>{TOOL_COMPANIES[failedRules].rulesUrl}</code></p>}
  </>

  return <Panel labelledBy="privacy-ai-title">
    <PanelHeader id="privacy-ai-title" title={ai.title} meta={!checking && !failed && ready.length ? ai.meta : undefined} />
    <div className="settings-panel-body">{content}</div>
  </Panel>
}

/** Fora do componente para o React chamar uma vez só, e não roubar o foco a cada atualização da tela. */
const focusOnMount = (node: HTMLElement | null) => node?.focus()

type DeleteStage = 'idle' | 'kept' | 'confirm' | 'deleting' | 'deleted' | 'busy' | 'error'

function ProjectData({ name, working, actions }: { name: string; working: boolean; actions?: PrivacyActions }) {
  const { data: texts, retry, demoOnly } = useTexts().privacy
  const [stage, setStage] = useState<DeleteStage>('idle')
  const [folderFailed, setFolderFailed] = useState(false)
  const [checking, setChecking] = useState(false)
  /** Arquivos antigos que podem guardar o texto. `[]` com `unsure`: não deu para conferir. */
  const [copies, setCopies] = useState<{ names: string[]; unsure?: boolean }>({ names: [] })
  const pending = actions?.pendingDeliveries ?? 0
  const hasCopies = copies.unsure || copies.names.length > 0

  const openFolder = () => {
    setFolderFailed(false)
    actions?.openDataFolder().catch(() => setFolderFailed(true))
  }
  // Confere antes de abrir a confirmação: a pessoa decide já sabendo o que não vai sumir.
  const ask = async () => {
    if (!actions || checking) return
    setChecking(true)
    try { setCopies({ names: await actions.oldCopies() }) } catch { setCopies({ names: [], unsure: true }) }
    setChecking(false)
    setStage('confirm')
  }
  const erase = async () => {
    if (!actions) return
    setStage('deleting')
    try {
      const result = await actions.deleteHistory()
      if (result.ok) setCopies({ names: result.oldCopies })
      setStage(result.ok ? 'deleted' : 'busy')
    } catch { setStage('error') }
  }

  const folder = <Button size="sm" disabled={!actions} onClick={openFolder}>{texts.openFolder}</Button>
  const hint = !actions ? demoOnly : working ? texts.deleteBlocked : undefined
  const copyNames = copies.names.length > 0 && <ul className="privacy-files">{copies.names.map((name) => <li key={name}><code>{name}</code></li>)}</ul>
  const confirming = stage === 'confirm' || stage === 'deleting'
  const failure = stage === 'busy' ? { title: texts.busyTitle, text: texts.busyText } : { title: texts.errorTitle, text: texts.errorText }

  return <Panel labelledBy="privacy-data-title">
    <PanelHeader id="privacy-data-title" title={texts.title} />
    <div className="settings-panel-body">
      {confirming && <div className="privacy-confirm" role="group" aria-labelledby="privacy-confirm-title" aria-describedby="privacy-confirm-text">
        <p id="privacy-confirm-title" className="ui-notice-title">{texts.confirmTitle(name)}</p>
        <div id="privacy-confirm-text" className="privacy-muted">
          <p>{texts.confirmText}</p>
          {pending > 0 && <p>{texts.confirmPending(pending)}</p>}
          {hasCopies && <><p><b>{texts.oldCopiesTitle}</b> {texts.oldCopiesBefore}</p>{copyNames}</>}
        </div>
        <div className="privacy-actions">
          <Button autoFocus disabled={stage === 'deleting'} onClick={() => setStage('kept')}>{texts.confirmNo}</Button>
          <Button disabled={stage === 'deleting' || working} onClick={() => void erase()}><span className="privacy-danger-text">{stage === 'deleting' ? texts.deleting : texts.confirmYes}</span></Button>
          {hasCopies && folder}
        </div>
      </div>}
      {stage === 'deleted' && hasCopies && <div tabIndex={-1} ref={focusOnMount} className="privacy-result">
        <Notice tone="warning" title={texts.oldCopiesTitle} actions={folder}>{texts.oldCopiesAfter}{copyNames}</Notice>
      </div>}
      {stage === 'deleted' && !hasCopies && <>
        <p className="privacy-ok" role="status" tabIndex={-1} ref={focusOnMount}>{texts.deleted}</p>
        <div className="privacy-actions">{folder}</div>
      </>}
      {(stage === 'busy' || stage === 'error') && <Notice tone={stage === 'busy' ? 'warning' : 'error'} title={failure.title}
        actions={<Button size="sm" autoFocus onClick={() => void ask()}>{retry}</Button>}>{failure.text}</Notice>}
      {!confirming && stage !== 'deleted' && <div className="privacy-row">
        <div><strong>{texts.history}</strong><p className="privacy-muted">{texts.historyText}</p></div>
        <div className="privacy-actions">
          {folder}
          <Button size="sm" autoFocus={stage === 'kept'} disabled={Boolean(hint) || checking} aria-describedby={hint ? 'privacy-delete-hint' : undefined} onClick={() => void ask()}>{texts.delete}</Button>
        </div>
        {hint && <p id="privacy-delete-hint" className="privacy-muted privacy-row-note">{hint}</p>}
      </div>}
      {folderFailed && <p className="privacy-muted" role="alert">{texts.openFolderError}</p>}
    </div>
  </Panel>
}

interface Draft { kind: ReportKind; text: string; includeVersions: boolean }
const EMPTY_DRAFT: Draft = { kind: 'problem', text: '', includeVersions: true }
/** O rascunho sobrevive à troca de aba e de seção, mas some ao fechar o app: nunca vai para o disco. */
let savedDraft = EMPTY_DRAFT

type FeedbackStage =
  | { name: 'write'; returning?: boolean; error?: 'empty' | 'prepare' }
  | { name: 'review' | 'openError'; report: PreparedReport }
  | { name: 'sent'; report: PreparedReport; textIncluded: boolean }

function Feedback({ actions }: { actions?: PrivacyActions }) {
  const { feedback, review, sent, openError, retry, demoOnly } = useTexts().privacy
  const language = useContext(LanguageContext)
  const [draft, setDraft] = useState(savedDraft)
  const [stage, setStage] = useState<FeedbackStage>({ name: 'write' })
  const [waiting, setWaiting] = useState(false)
  const [copy, setCopy] = useState<'copied' | 'failed'>()
  const form = useRef<HTMLFormElement>(null)

  const change = (patch: Partial<Draft>) => {
    savedDraft = { ...draft, ...patch }
    setDraft(savedDraft)
    if (stage.name === 'write' && stage.error) setStage({ name: 'write' })
  }
  const back = () => { setCopy(undefined); setStage({ name: 'write', returning: true }) }

  const prepare = async () => {
    if (!actions || waiting) return
    if (!draft.text.trim()) {
      setStage({ name: 'write', error: 'empty' })
      form.current?.querySelector('textarea')?.focus()
      return
    }
    setWaiting(true)
    try { setStage({ name: 'review', report: await actions.prepareReport({ ...draft, language }) }) }
    catch { setStage({ name: 'write', error: 'prepare' }) }
    finally { setWaiting(false) }
  }
  const open = async (report: PreparedReport) => {
    if (!actions || waiting) return
    setWaiting(true)
    try { setStage({ name: 'sent', report, ...await actions.openReport(report.id) }) }
    catch { setCopy(undefined); setStage({ name: 'openError', report }) }
    finally { setWaiting(false) }
  }
  const copyText = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopy('copied') } catch { setCopy('failed') }
  }

  if (stage.name === 'write') return <>
    <p className="privacy-lead">{feedback.lead}</p>
    <form ref={form} className="settings-panel-body" onSubmit={(event) => { event.preventDefault(); void prepare() }}>
      <fieldset>
        <legend className="ui-field-label privacy-legend">{feedback.kind}</legend>
        <div className="privacy-choices">
          {(['problem', 'idea'] as const).map((kind) => <label key={kind} className="privacy-choice">
            <input type="radio" name="privacy-report-kind" checked={draft.kind === kind} onChange={() => change({ kind })} />{feedback[kind]}
          </label>)}
        </div>
      </fieldset>
      <Field id="privacy-report-text" control="textarea" rows={6} maxLength={MAX_REPORT_CHARS} autoFocus={stage.returning}
        label={feedback.field} hint={feedback.hint} placeholder={feedback.placeholder} error={stage.error === 'empty' ? feedback.empty : undefined}
        value={draft.text} onChange={(event) => change({ text: event.target.value })} />
      <label className="privacy-choice">
        <input type="checkbox" checked={draft.includeVersions} onChange={(event) => change({ includeVersions: event.target.checked })} />
        <span>{feedback.versions}<small>{feedback.versionsHint}</small></span>
      </label>
      {stage.error === 'prepare' && <Notice tone="error" title={feedback.prepareError} />}
      <div className="privacy-actions is-end">
        {!actions && <p className="privacy-muted">{demoOnly}</p>}
        <Button type="submit" variant="primary" disabled={!actions || waiting}>{feedback.next}</Button>
      </div>
    </form>
  </>

  const { report } = stage
  if (stage.name === 'sent') return <Notice title={stage.textIncluded ? sent.title : sent.pasteTitle} actions={<>
    <Button size="sm" autoFocus disabled={waiting} onClick={() => void open(report)}>{sent.again}</Button>
    <Button size="sm" onClick={() => { savedDraft = EMPTY_DRAFT; setDraft(EMPTY_DRAFT); back() }}>{sent.another}</Button>
  </>}>{stage.textIncluded ? sent.text : sent.pasteText}</Notice>

  const failed = stage.name === 'openError'
  const exact = <pre className="privacy-exact" tabIndex={0} role="region" aria-label={review.title}>{report.text}</pre>
  const footer = <>
    {copy === 'failed' && <p className="privacy-muted" role="alert">{review.copyError}</p>}
    <div className="privacy-actions is-end">
      <Button onClick={back}>{review.back}</Button>
      <Button onClick={() => void copyText(report.text)}><span aria-live="polite">{copy === 'copied' ? review.copied : review.copy}</span></Button>
      <Button key={stage.name} variant="primary" autoFocus disabled={waiting} onClick={() => void open(report)}>{failed ? retry : review.open}</Button>
    </div>
  </>
  if (failed) return <div className="settings-panel-body">
    <Notice tone="error" title={openError.title}>{openError.text} <code>{REPORTS_PAGE}</code></Notice>
    {exact}
    {footer}
  </div>
  return <Panel labelledBy="privacy-review-title">
    <PanelHeader id="privacy-review-title" title={review.title} />
    <div className="settings-panel-body">
      <p className="privacy-muted">{review.text}</p>
      {report.maskedCount > 0 && <Notice title={review.masked(report.maskedCount)}>{review.maskedText}</Notice>}
      {exact}
      <div><strong className="ui-field-label">{review.publicTitle}</strong><p className="privacy-muted">{review.publicText}</p></div>
      {footer}
    </div>
  </Panel>
}
