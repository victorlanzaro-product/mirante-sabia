import type { AutonomyMode } from '../../shared/maestro-intent'

export type { AutonomyMode }

export interface WelcomeOnboardingProps {
  step: 'welcome' | 'autonomy'
  busy: boolean
  onContinue: () => void
  onComplete: (mode: AutonomyMode) => void
}

export function WelcomeOnboarding({ step, busy, onContinue, onComplete }: WelcomeOnboardingProps) {
  return <div className="welcome-backdrop" role="presentation">
    <section className="welcome-panel" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
      <div className="welcome-copy">
        <p className="welcome-eyebrow">Mirante Sabiá</p>
        {step === 'welcome' ? <>
          <h1 id="welcome-title">Você está no comando.</h1>
          <p className="welcome-lede">Defina o resultado. O Maestro organiza o trabalho e o squad executa cada etapa no escritório.</p>
          <p className="welcome-detail">Cada missão vira um plano visível: responsáveis, dependências, decisões e evidências.</p>
          <ol className="welcome-loop" aria-label="Como o trabalho flui">
            <li className="welcome-loop-step">Maestro</li>
            <li className="welcome-loop-step">Dev</li>
            <li className="welcome-loop-step">Reviewer</li>
            <li className="welcome-loop-step" aria-current="step">Você</li>
          </ol>
          <button type="button" className="welcome-primary" onClick={onContinue}>Continuar</button>
          <small className="welcome-progress">1 de 2</small>
        </> : <>
          <h1 id="welcome-title">Como o Maestro deve agir?</h1>
          <p className="welcome-lede">Escolha o nível de autonomia. Você pode mudar isso depois.</p>
          <div className="welcome-choice-list">
            <button type="button" className="welcome-choice" disabled={busy} onClick={() => onComplete('autonomous')}>
              <span className="welcome-choice-mark">A</span>
              <span><strong>Executar sozinho</strong><small>O Maestro planeja, delega e segue o fluxo sem parar para pedir aprovação.</small></span>
            </button>
            <button type="button" className="welcome-choice" disabled={busy} onClick={() => onComplete('approval')}>
              <span className="welcome-choice-mark">P</span>
              <span><strong>Sempre pedir minha aprovação</strong><small>O Maestro prepara cada avanço e aguarda sua confirmação antes de executar.</small></span>
            </button>
          </div>
          <small className="welcome-progress">2 de 2</small>
        </>}
      </div>
    </section>
  </div>
}
