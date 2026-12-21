import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { ToolProvider } from '../../src/shared/tool-detection'
import type { PrepareProjectDraft } from '../../src/renderer/src/prepare-project-model'
import { PrepareProjectCard } from '../../src/renderer/src/cerrado/PrepareProjectCard'
import brandLogo from '../../src/brand/sabia-64.png'
import '../../src/renderer/src/tokens.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/ibm-plex-mono/600.css'
import '@fontsource/press-start-2p/400.css'
import '../../src/renderer/src/styles.css'
import '../../src/renderer/src/controls.css'
import '../../src/renderer/src/office.css'
import '../../src/renderer/src/natural-theme.css'
import '../../src/renderer/src/ade.css'
import '../../src/renderer/src/ui/ui.css'
import '../../src/renderer/src/settings.css'
import '../../src/renderer/src/cerrado/cerrado.css'

const demo = new URLSearchParams(location.search).get('demo') === 'ipe' ? 'ipe' : '12'
const projectName = demo === 'ipe' ? 'Loja Ipê (fictícia)' : 'Site da Padaria (fictício)'
const readyTools: ToolProvider[] = ['claude-code', 'codex-cli']

function PrepareProjectCapture() {
  const [draft, setDraft] = useState<PrepareProjectDraft>({ provider: 'claude-code', model: '', verificationCommand: 'npm test', autonomy: 'approval' })
  return <main className="app-shell cz">
    <header className="cz-top">
      <div className="cz-brand"><img className="cz-brand-logo" src={brandLogo} alt="" width="40" height="40" /><h1>Mirante Sabiá</h1><button type="button" className="cz-project"><span>{projectName}</span></button></div>
      <div className="ui-tabs" aria-label="Modo de trabalho">
        <button type="button" className="ui-tab is-selected">Trabalho</button>
        <button type="button" className="ui-tab">Escritório</button>
      </div>
      <div className="cz-top-end"><span>0 pedidos</span></div>
    </header>
    <div className="cz-projects-host"><div className="cz-projects"><ul><li className="cz-project-chip is-active"><button type="button" className="cz-project-switch"><span className="cz-project-mark">{demo === 'ipe' ? 'L' : 'S'}</span><span className="cz-project-name">{projectName}</span></button></li></ul></div></div>
    <section className="qa-work-area" aria-label="Trabalho">
      <aside className="cz-left" aria-label="Projeto e agentes">
        <section className="cz-explorer is-closed"><h2><button type="button">EXPLORADOR</button></h2></section>
        <section className="cz-agents"><h2><button type="button">AGENTES</button></h2><ul className="cz-scroll"><li className="cz-empty">Nenhum agente registrado ainda.</li></ul></section>
      </aside>
      <section className="cz-center" aria-label="Conversa">
        <div className="cz-center-tabs"><div role="tablist" aria-label="Conversa, terminal ou código"><button role="tab" aria-selected="true">Conversa</button><button role="tab" aria-selected="false">Terminal</button><button role="tab" aria-selected="false">Código</button></div></div>
        <div className="cz-center-scroll"><div className="cz-timeline">
          <div className="cz-turn cz-turn-intro"><div><strong>Mirante</strong><p>Para começar, escolha quem pode editar este projeto e confira o comando de teste.</p>
            <PrepareProjectCard draft={draft} readyTools={readyTools} hasTestSuggestion busy={false} onChange={setDraft} onSubmit={() => {}} />
          </div></div>
        </div></div>
      </section>
      <aside className="cz-right" aria-label="Pedidos e quadro">
        <section className="cz-queue"><header><h2>Esperando você</h2></header><p className="cz-empty">Nenhum pedido agora. O squad segue sozinho.</p></section>
        <section className="cz-board"><header><h2>Quadro</h2></header><ul><li>Na fila　0</li><li>Trabalhando　0</li><li>Revisando　0</li><li>Esperando você　0</li><li>Entregue　0</li></ul></section>
      </aside>
      <footer className="cz-footer"><span>0 agentes</span><span className="ui-state--running">0 trabalhando</span><span className="ui-state--review">0 revisando</span><span className="ui-state--needs-you">0 esperando você</span><span className="cz-demo">Dados fictícios</span></footer>
    </section>
    <style>{`
      .qa-work-area{flex:1;min-height:0;display:grid;grid-template-columns:240px minmax(0,1fr) 340px;grid-template-rows:minmax(0,1fr) 52px}
      .qa-work-area>.cz-left{grid-column:1;grid-row:1}.qa-work-area>.cz-center{grid-column:2;grid-row:1}.qa-work-area>.cz-right{grid-column:3;grid-row:1}.qa-work-area>.cz-footer{grid-column:1/-1;grid-row:2}
      .cz-board ul{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:10px;padding:10px;border:1px solid var(--color-border);border-radius:var(--radius-sm);color:var(--color-text-muted);font-size:14px}
      .cz-board li{list-style:none}.cz-board header,.cz-queue header{display:flex;align-items:center;min-height:46px;padding:0 16px;border-bottom:1px solid var(--color-border)}.cz-board h2,.cz-queue h2{font-size:18px}
      @media(max-width:1280px){.qa-work-area{grid-template-columns:240px minmax(0,1fr) 340px}}
    `}</style>
  </main>
}

createRoot(document.getElementById('root')!).render(<PrepareProjectCapture />)
