import type { AutonomyMode } from '../../shared/maestro-intent'

export type { AutonomyMode }

export const onboardingStorageKey = 'mirante-sabia:onboarding:v1'

/** Primeira abertura (fora do modo demo) e ainda sem escolha de autonomia salva. */
export function onboardingPending(search: string, stored: string | null): boolean {
  if (new URLSearchParams(search).get('demo')) return false
  return stored !== 'complete'
}

export interface WelcomeOnboardingProps {
  busy: boolean
  onComplete: (mode: AutonomyMode) => void
  onDismiss: () => void
}

/** Faixa no fluxo da página: a ADE continua visível e usável enquanto ela está aberta. */
export function WelcomeOnboarding({ busy, onComplete, onDismiss }: WelcomeOnboardingProps) {
  return <section className="welcome-strip" role="region" aria-labelledby="welcome-title">
    <div className="welcome-strip-copy">
      <h2 id="welcome-title">Você está no comando. Como o Maestro deve agir?</h2>
      <p>Você pode mudar isso depois em Configurações.</p>
    </div>
    <div className="welcome-strip-actions">
      <button type="button" disabled={busy} onClick={() => onComplete('approval')}>Sempre pedir minha aprovação</button>
      <button type="button" disabled={busy} onClick={() => onComplete('autonomous')}>Executar sozinho</button>
      <button type="button" className="welcome-strip-later" onClick={onDismiss}>Decidir depois</button>
    </div>
  </section>
}
