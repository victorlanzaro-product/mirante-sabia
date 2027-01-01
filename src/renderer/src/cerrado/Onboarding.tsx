import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ApiKeySettingsCard } from '../ApiKeySettingsCard'
import { agentSuggestion } from '../agent-suggestions'
import { LANGUAGES, type Language } from '../idiomas/textos'
import { LanguageContext, useTexts } from '../idiomas/useTexts'
import { modelLabel, onboardingSteps, type OnboardingKind, type OnboardingStep } from '../onboarding-model'
import type { WelcomeModel } from '../welcome-model'
import type { ProjectInspection } from '../../../shared/bridge'
import { providerCanImplement } from '../../../shared/provider-capabilities'
import { Button } from '../ui'
import { miranteSprite, sceneArt, spriteForPose } from './cast'
import { GitMissingNotice } from './GitMissingNotice'
import { ToolChecklist } from './MiranteWelcome'
import { canPrepare, PrepareProjectFields, type PrepareProjectCardProps } from './PrepareProjectCard'
import './onboarding.css'

export type ReviewPreference = 'always' | 'as-needed'

export interface OnboardingProps {
  kind: OnboardingKind
  step: OnboardingStep
  tools: { model: WelcomeModel; checking: boolean; onRecheck: () => void; demoHref?: string; apiKeyConfigured?: boolean; onApiKeyChanged?: () => void }
  project: { name?: string; ready: boolean; issue?: 'not_git' | 'git_missing'; onGitFound?: (inspection: ProjectInspection) => void; busy: boolean; onChoose: () => void; clone?: ReactNode }
  prepare: PrepareProjectCardProps & { done: boolean; reviewPreference: ReviewPreference; onReviewPreference: (value: ReviewPreference) => void }
  request: { text: string; busy: boolean; onChange: (text: string) => void; onSend: () => void }
  error?: string
  /** A pessoa clicou em Continuar numa etapa que já está pronta. */
  onContinue: (step: OnboardingStep) => void
  onSkip: () => void
  /** Troca o idioma já na primeira tela, antes de a pessoa conhecer Configurações. */
  onLanguage?: (language: Language) => void
}

function ToolStep({ tools, onContinue }: { tools: OnboardingProps['tools']; onContinue: () => void }) {
  const { next, tool: t } = useTexts().onboarding
  const [apiKeyOpen, setApiKeyOpen] = useState(false)
  const readyCli = tools.model.tools.find((tool) => tool.status === 'ready' && providerCanImplement(tool.provider))
  const ready = Boolean(readyCli) || Boolean(tools.apiKeyConfigured)
  return <>
    <p>{t.intro}</p>
    {readyCli
      ? <p className="ob-found"><span className="ob-check" aria-hidden="true">✓</span>{t.found(readyCli.label)}</p>
      : ready
        ? <p className="ob-found"><span className="ob-check" aria-hidden="true">✓</span>{t.foundApiKey}</p>
        : <p>{tools.checking ? t.searching : t.missing}</p>}
    {(!readyCli || tools.model.tools.length > 1) && (readyCli
      ? <details className="ob-more"><summary>{t.others}</summary><ToolChecklist tools={tools.model.tools} /></details>
      : <ToolChecklist tools={tools.model.tools} />)}
    <div className="ob-api-key">
      <button type="button" className="ob-skip is-quiet" aria-expanded={apiKeyOpen} onClick={() => setApiKeyOpen((open) => !open)}>{t.apiKeyLink}</button>
      {apiKeyOpen && <ApiKeySettingsCard onChanged={() => { if (tools.onApiKeyChanged) tools.onApiKeyChanged(); else tools.onRecheck() }} />}
    </div>
    <div className="ob-actions">
      {ready
        ? <Button variant="primary" onClick={onContinue}>{next}</Button>
        : <Button variant="primary" disabled={tools.checking} onClick={tools.onRecheck}>{tools.checking ? t.checking : t.recheck}</Button>}
      {!ready && tools.demoHref && <a href={tools.demoHref}>{t.demo}</a>}
    </div>
  </>
}

function ProjectStep({ project, onContinue }: { project: OnboardingProps['project']; onContinue: () => void }) {
  const { next, project: t } = useTexts().onboarding
  if (!project.ready && project.issue === 'git_missing' && project.onGitFound) return <GitMissingNotice onFound={project.onGitFound} />
  return <>
    {project.ready
      ? <p className="ob-found"><span className="ob-check" aria-hidden="true">✓</span>{t.open(project.name ?? t.unnamed)}</p>
      : <p role={project.issue ? 'alert' : undefined}>{project.issue === 'not_git'
        ? t.notGit
        : t.choose}</p>}
    <div className="ob-actions">
      {project.ready
        ? <Button variant="primary" onClick={onContinue}>{next}</Button>
        : <Button variant="primary" disabled={project.busy} onClick={project.onChoose}>{project.issue ? t.chooseOther : t.chooseFolder}</Button>}
    </div>
    {!project.ready && project.clone}
  </>
}

function TeamStep({ prepare, onContinue }: { prepare: OnboardingProps['prepare']; onContinue: () => void }) {
  const base = useId()
  const { next, project, team: t } = useTexts().onboarding
  const { draft, readyTools, checkingTools, busy, notGit, error } = prepare
  const command = draft.verificationCommand.trim()
  const uses = draft.provider ? modelLabel(draft.provider, draft.model, t.defaultModel) : t.findingTool
  const members = [
    { id: 'desenvolvedor', name: t.developer, job: t.developerJob },
    { id: 'revisor', name: t.reviewer, job: t.reviewerJob }
  ] as const
  return <form className="ob-form" onSubmit={(event) => { event.preventDefault(); if (prepare.done) onContinue(); else if (canPrepare(prepare)) prepare.onSubmit() }}>
    <ul className="ob-team">{members.map((member) => <li key={member.id}>
      <img src={spriteForPose(agentSuggestion(member.id)!.animal, 'trabalhando')} alt="" draggable={false} />
      <span><strong>{member.name}</strong><span>{member.job}</span><small>{uses}</small></span>
    </li>)}</ul>
    {command
      ? <p className="ob-found"><span className="ob-check" aria-hidden="true">✓</span>{t.testBefore} <code>{command}</code> {t.testAfter}</p>
      : <p className="cz-prepare-warning">{t.noTest}</p>}
    {prepare.onGitFound && <GitMissingNotice onFound={prepare.onGitFound} />}
    {notGit && <p className="cz-prepare-warning" role="alert">{t.notGit} {prepare.onChooseOtherFolder && <button type="button" disabled={busy} onClick={prepare.onChooseOtherFolder}>{project.chooseOther}</button>}</p>}
    {!prepare.done && <details className="ob-more"><summary>{t.adjust}</summary>
      <div className="cz-prepare">
        <PrepareProjectFields base={base} {...{ draft, readyTools, checkingTools, busy }} hasTestSuggestion={prepare.hasTestSuggestion} onChange={prepare.onChange} />
        <fieldset className="cz-prepare-autonomy" disabled={busy}>
          <legend>{t.reviewLegend}</legend>
          {([['as-needed', t.reviewAsNeeded, t.reviewAsNeededDetail], ['always', t.reviewAlways, t.reviewAlwaysDetail]] as const).map(([value, label, detail]) => <label key={value}>
            <input type="radio" name={`${base}-review`} checked={prepare.reviewPreference === value} onChange={() => prepare.onReviewPreference(value)} /><span>{label}<small>{detail}</small></span>
          </label>)}
        </fieldset>
      </div>
    </details>}
    {error && <p className="cz-prepare-error" role="alert">{error}</p>}
    <div className="ob-actions"><Button type="submit" variant="primary" disabled={!prepare.done && !canPrepare(prepare)}>{prepare.done ? next : busy ? t.preparing : t.start}</Button></div>
  </form>
}

function RequestStep({ request }: { request: OnboardingProps['request'] }) {
  const t = useTexts().onboarding.request
  const field = useRef<HTMLTextAreaElement>(null)
  const ready = Boolean(request.text.trim()) && !request.busy
  return <form className="ob-form" onSubmit={(event) => { event.preventDefault(); if (ready) request.onSend() }}>
    <p>{t.intro}</p>
    <div className="ob-ideas" role="group" aria-label={t.ideasLabel}>{t.ideas.map((idea) => <button key={idea} type="button" aria-pressed={request.text === idea} onClick={() => { request.onChange(idea); field.current?.focus() }}>{idea}</button>)}</div>
    <label className="ob-request"><span>{t.field}</span>
      <textarea ref={field} rows={2} value={request.text} onChange={(event) => request.onChange(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (ready) request.onSend() } }} />
    </label>
    <div className="ob-actions"><Button type="submit" variant="primary" disabled={!ready}>{t.send}</Button></div>
  </form>
}

/**
 * Primeiro uso, uma decisão por tela. O sabiá voa até a etapa atual: é a única exceção à regra de que
 * bicho só se mexe executando ou revisando. Tudo é CSS e nada espera a animação acabar.
 */
export function Onboarding(props: OnboardingProps) {
  const { kind, step, error } = props
  const t = useTexts().onboarding
  const language = useContext(LanguageContext)
  const steps = onboardingSteps(kind, step)
  const index = steps.indexOf(step)
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step) return
    shown.current = step
    heading.current?.focus()
  }, [step])
  const next = () => props.onContinue(step)
  return <section className="ob" data-onboarding={kind} aria-labelledby="ob-title">
    <div className="ob-track" style={{ '--ob-steps': steps.length, '--ob-index': index } as React.CSSProperties}>
      <div className="ob-bird" aria-hidden="true"><span key={step} className="ob-hop">
        <i className="ob-flying" style={{ backgroundImage: `url(${sceneArt.miranteFlight})` }} />
        <img className="ob-perched" src={miranteSprite} alt="" draggable={false} />
      </span></div>
      <ol>{steps.map((item, position) => <li key={item} data-done={position < index || undefined} aria-current={item === step ? 'step' : undefined}>
        <span className="ob-dot" aria-hidden="true">{position < index ? '✓' : ''}</span>{t.steps[item]}{position < index && <span className="sr-only"> {t.stepDone}</span>}
      </li>)}</ol>
    </div>
    <p className="sr-only" role="status">{t.progress(index + 1, steps.length, t.steps[step])}</p>
    <div key={step} className="ob-step">
      {kind === 'first' && step === 'request' && <span className="ob-cheer" aria-hidden="true">{Array.from({ length: 10 }, (_, piece) => <i key={piece} />)}</span>}
      <h2 id="ob-title" ref={heading} tabIndex={-1}>{t.titles[step]}</h2>
      {step === 'tool' && <ToolStep tools={props.tools} onContinue={next} />}
      {step === 'project' && <ProjectStep project={props.project} onContinue={next} />}
      {step === 'team' && <TeamStep prepare={props.prepare} onContinue={next} />}
      {step === 'request' && <RequestStep request={props.request} />}
      {error && <p className="cz-prepare-error" role="alert">{error}</p>}
      <div className="ob-foot">
        <button type="button" className="ob-skip is-quiet" onClick={props.onSkip}>{t.skip}</button>
        {props.onLanguage && LANGUAGES.filter(({ id }) => id !== language).map(({ id, label }) =>
          <button key={id} type="button" lang={id} className="ob-skip is-quiet" onClick={() => props.onLanguage?.(id)}>{label}</button>)}
      </div>
    </div>
  </section>
}
