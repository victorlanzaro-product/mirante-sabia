import { useEffect, useId, useRef, type ReactNode } from 'react'
import { agentSuggestion } from '../agent-suggestions'
import { FIRST_REQUESTS, modelLabel, ONBOARDING_LABELS, onboardingSteps, type OnboardingKind, type OnboardingStep } from '../onboarding-model'
import type { WelcomeModel } from '../welcome-model'
import { providerCanImplement } from '../../../shared/provider-capabilities'
import { Button } from '../ui'
import { miranteSprite, sceneArt, spriteForPose } from './cast'
import { ToolChecklist } from './MiranteWelcome'
import { canPrepare, NO_TEST_WARNING, PrepareProjectFields, type PrepareProjectCardProps } from './PrepareProjectCard'
import './onboarding.css'

export type ReviewPreference = 'always' | 'as-needed'

export interface OnboardingProps {
  kind: OnboardingKind
  step: OnboardingStep
  tools: { model: WelcomeModel; checking: boolean; onRecheck: () => void; demoHref?: string }
  project: { name?: string; ready: boolean; issue?: 'not_git'; busy: boolean; onChoose: () => void; clone?: ReactNode }
  prepare: PrepareProjectCardProps & { done: boolean; reviewPreference: ReviewPreference; onReviewPreference: (value: ReviewPreference) => void }
  request: { text: string; busy: boolean; onChange: (text: string) => void; onSend: () => void }
  error?: string
  /** A pessoa clicou em Continuar numa etapa que já está pronta. */
  onContinue: (step: OnboardingStep) => void
  onSkip: () => void
}

const TITLES: Record<OnboardingStep, string> = {
  tool: 'Oi! Eu sou o Mirante.',
  project: 'Em qual projeto vamos trabalhar?',
  team: 'Este é o seu time.',
  request: 'O que vamos fazer primeiro?'
}

function ToolStep({ tools, onContinue }: { tools: OnboardingProps['tools']; onContinue: () => void }) {
  const ready = tools.model.tools.find((tool) => tool.status === 'ready' && providerCanImplement(tool.provider))
  return <>
    <p>Você diz o que precisa. Eu organizo, um agente faz, outro revisa e nada entra no projeto sem a sua aprovação.</p>
    {ready
      ? <p className="ob-found"><span className="ob-check" aria-hidden="true">✓</span>Achei o {ready.label} neste computador.</p>
      : <p>{tools.checking ? 'Procurando as ferramentas de IA neste computador…' : 'Falta conectar uma ferramenta de IA. Rode o comando no seu terminal e depois confira aqui.'}</p>}
    {(!ready || tools.model.tools.length > 1) && (ready
      ? <details className="ob-more"><summary>Ver outras ferramentas</summary><ToolChecklist tools={tools.model.tools} /></details>
      : <ToolChecklist tools={tools.model.tools} />)}
    <div className="ob-actions">
      {ready
        ? <Button variant="primary" onClick={onContinue}>Continuar</Button>
        : <Button variant="primary" disabled={tools.checking} onClick={tools.onRecheck}>{tools.checking ? 'Conferindo…' : 'Conferir de novo'}</Button>}
      {!ready && tools.demoHref && <a href={tools.demoHref}>Ver demonstração</a>}
    </div>
  </>
}

function ProjectStep({ project, onContinue }: { project: OnboardingProps['project']; onContinue: () => void }) {
  return <>
    {project.ready
      ? <p className="ob-found"><span className="ob-check" aria-hidden="true">✓</span>{project.name ?? 'Projeto'} está aberto.</p>
      : <p role={project.issue ? 'alert' : undefined}>{project.issue === 'not_git'
        ? 'Essa pasta não usa Git. Escolha a pasta principal de um projeto que já use. Eu não ligo o Git sozinho.'
        : 'Escolha uma pasta que já use Git. Cada agente trabalha numa cópia separada, e a sua pasta só muda quando você aprovar.'}</p>}
    <div className="ob-actions">
      {project.ready
        ? <Button variant="primary" onClick={onContinue}>Continuar</Button>
        : <Button variant="primary" disabled={project.busy} onClick={project.onChoose}>{project.issue ? 'Escolher outra pasta' : 'Escolher pasta'}</Button>}
    </div>
    {!project.ready && project.clone}
  </>
}

function TeamStep({ prepare, onContinue }: { prepare: OnboardingProps['prepare']; onContinue: () => void }) {
  const base = useId()
  const { draft, readyTools, checkingTools, busy, notGit, error } = prepare
  const command = draft.verificationCommand.trim()
  const uses = draft.provider ? modelLabel(draft.provider, draft.model) : 'Procurando a ferramenta…'
  const members = [
    { id: 'desenvolvedor', name: 'Desenvolvedor', job: 'Faz a mudança e escreve o teste.' },
    { id: 'revisor', name: 'Revisor', job: 'Confere antes de chegar em você.' }
  ] as const
  return <form className="ob-form" onSubmit={(event) => { event.preventDefault(); if (prepare.done) onContinue(); else if (canPrepare(prepare)) prepare.onSubmit() }}>
    <ul className="ob-team">{members.map((member) => <li key={member.id}>
      <img src={spriteForPose(agentSuggestion(member.id)!.animal, 'trabalhando')} alt="" draggable={false} />
      <span><strong>{member.name}</strong><span>{member.job}</span><small>{uses}</small></span>
    </li>)}</ul>
    {command
      ? <p className="ob-found"><span className="ob-check" aria-hidden="true">✓</span>Antes da revisão, rodo <code>{command}</code> no seu computador.</p>
      : <p className="cz-prepare-warning">{NO_TEST_WARNING}</p>}
    {notGit && <p className="cz-prepare-warning" role="alert">Esta pasta não usa Git, então o teste não roda antes da revisão. {prepare.onChooseOtherFolder && <button type="button" disabled={busy} onClick={prepare.onChooseOtherFolder}>Escolher outra pasta</button>}</p>}
    {!prepare.done && <details className="ob-more"><summary>Ajustar</summary>
      <div className="cz-prepare">
        <PrepareProjectFields base={base} {...{ draft, readyTools, checkingTools, busy }} hasTestSuggestion={prepare.hasTestSuggestion} onChange={prepare.onChange} />
        <fieldset className="cz-prepare-autonomy" disabled={busy}>
          <legend>Quando o Revisor entra</legend>
          {([['as-needed', 'Quando fizer sentido', 'O Mirante decide no plano se outro agente confere.'], ['always', 'Em toda entrega', 'Outro agente confere tudo antes de chegar a você.']] as const).map(([value, label, detail]) => <label key={value}>
            <input type="radio" name={`${base}-review`} checked={prepare.reviewPreference === value} onChange={() => prepare.onReviewPreference(value)} /><span>{label}<small>{detail}</small></span>
          </label>)}
        </fieldset>
      </div>
    </details>}
    {error && <p className="cz-prepare-error" role="alert">{error}</p>}
    <div className="ob-actions"><Button type="submit" variant="primary" disabled={!prepare.done && !canPrepare(prepare)}>{prepare.done ? 'Continuar' : busy ? 'Preparando…' : 'Começar'}</Button></div>
  </form>
}

function RequestStep({ request }: { request: OnboardingProps['request'] }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const ready = Boolean(request.text.trim()) && !request.busy
  return <form className="ob-form" onSubmit={(event) => { event.preventDefault(); if (ready) request.onSend() }}>
    <p>Escolha uma sugestão ou escreva do seu jeito. Se for mexer no código, eu mostro o plano antes.</p>
    <div className="ob-ideas" role="group" aria-label="Sugestões para começar">{FIRST_REQUESTS.map((idea) => <button key={idea} type="button" aria-pressed={request.text === idea} onClick={() => { request.onChange(idea); field.current?.focus() }}>{idea}</button>)}</div>
    <label className="ob-request"><span>Seu pedido</span>
      <textarea ref={field} rows={2} value={request.text} onChange={(event) => request.onChange(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (ready) request.onSend() } }} />
    </label>
    <div className="ob-actions"><Button type="submit" variant="primary" disabled={!ready}>Enviar</Button></div>
  </form>
}

/**
 * Primeiro uso, uma decisão por tela. O sabiá voa até a etapa atual: é a única exceção à regra de que
 * bicho só se mexe executando ou revisando. Tudo é CSS e nada espera a animação acabar.
 */
export function Onboarding(props: OnboardingProps) {
  const { kind, step, error } = props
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
        <span className="ob-dot" aria-hidden="true">{position < index ? '✓' : ''}</span>{ONBOARDING_LABELS[item]}{position < index && <span className="sr-only"> (pronto)</span>}
      </li>)}</ol>
    </div>
    <p className="sr-only" role="status">Etapa {index + 1} de {steps.length}: {ONBOARDING_LABELS[step]}</p>
    <div key={step} className="ob-step">
      {kind === 'first' && step === 'request' && <span className="ob-cheer" aria-hidden="true">{Array.from({ length: 10 }, (_, piece) => <i key={piece} />)}</span>}
      <h2 id="ob-title" ref={heading} tabIndex={-1}>{TITLES[step]}</h2>
      {step === 'tool' && <ToolStep tools={props.tools} onContinue={next} />}
      {step === 'project' && <ProjectStep project={props.project} onContinue={next} />}
      {step === 'team' && <TeamStep prepare={props.prepare} onContinue={next} />}
      {step === 'request' && <RequestStep request={props.request} />}
      {error && <p className="cz-prepare-error" role="alert">{error}</p>}
      <button type="button" className="ob-skip is-quiet" onClick={props.onSkip}>Pular por enquanto</button>
    </div>
  </section>
}
