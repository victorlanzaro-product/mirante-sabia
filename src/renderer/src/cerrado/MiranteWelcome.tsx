import { useState } from 'react'
import { EXPLAIN_PROJECT_SUGGESTION, type WelcomeModel, type WelcomeToolRow } from '../welcome-model'
import { CloneProjectCard } from '../CloneProjectCard'

export type WelcomeDisplay = 'open' | 'done' | 'demo'

export interface MiranteWelcomeProps {
  model: WelcomeModel
  display: WelcomeDisplay
  projectIssue?: 'not_git'
  checking?: boolean
  onRecheck?: () => void
  onChooseProject?: () => void
  onRecheckProject?: () => void
  /** Presente só quando há terminal embutido (app desktop com projeto aberto). Cola o comando sem executar. */
  onRunInTerminal?: (command: string) => void
  /** Link da demonstração, oferecido quando nenhuma ferramenta está pronta. */
  demoHref?: string
}

const STATUS_MARK: Record<WelcomeToolRow['status'], { mark: string; label: string; tone: string }> = {
  ready: { mark: '✓', label: 'pronto', tone: 'is-ok' },
  missing: { mark: '!', label: 'precisa de ação', tone: 'is-todo' },
  signed_out: { mark: '!', label: 'precisa de ação', tone: 'is-todo' },
  incompatible: { mark: '!', label: 'precisa de ação', tone: 'is-todo' },
  error: { mark: '×', label: 'com erro', tone: 'is-error' },
  checking: { mark: '…', label: 'verificando', tone: 'is-wait' },
  desktop_only: { mark: '·', label: 'só no app desktop', tone: 'is-wait' }
}

function CommandLine({ command, onRunInTerminal }: { command: string; onRunInTerminal?: (command: string) => void }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(command).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }).catch(() => undefined)
  }
  return <span className="cz-welcome-command">
    <code>{command}</code>
    <button type="button" onClick={copy}>{copied ? 'Copiado' : 'Copiar'}</button>
    {onRunInTerminal && <button type="button" onClick={() => onRunInTerminal(command)}>Abrir no terminal</button>}
  </span>
}

/** Estado real de cada ferramenta, com o comando que resolve. */
export function ToolChecklist({ tools, onRunInTerminal }: { tools: readonly WelcomeToolRow[]; onRunInTerminal?: (command: string) => void }) {
  return <ul className="cz-welcome-tools">
    {tools.map((tool) => {
      const status = STATUS_MARK[tool.status]
      return <li key={tool.provider} className={status.tone}>
        <span className="cz-welcome-mark" aria-hidden="true">{status.mark}</span>
        <span><b>{tool.label}</b> <span className="sr-only">({status.label})</span>· {tool.detail}</span>
        {tool.capabilityNote && <small className="cz-welcome-capability">{tool.capabilityNote}</small>}
        {tool.command && <CommandLine command={tool.command} onRunInTerminal={onRunInTerminal} />}
      </li>
    })}
  </ul>
}

function WelcomeBody({ model, projectIssue, checking, onRecheck, onChooseProject, onRecheckProject, onRunInTerminal, demoHref, allowProjectDownload, downloadOpen, downloadBusy, onToggleDownload, onDownloadBusyChange }: Omit<MiranteWelcomeProps, 'display'> & {
  allowProjectDownload: boolean
  downloadOpen: boolean
  downloadBusy: boolean
  onToggleDownload: () => void
  onDownloadBusyChange: (busy: boolean) => void
}) {
  return <div className="cz-welcome">
    <p>Oi! Eu sou o Mirante, o sabiá que cuida deste escritório. 🐦</p>
    <p>Funciona assim: você me conta o que quer fazer no seu projeto e eu organizo o trabalho. Divido em tarefas, distribuo para os agentes do seu squad e te aviso quando algo precisar de você.</p>
    <p>Para começar, preciso de duas coisas:</p>
    <ul className="cz-welcome-steps">
      <li>
        <strong>Uma ferramenta conectada</strong>
        <ToolChecklist tools={model.tools} onRunInTerminal={onRunInTerminal} />
      </li>
      <li>
        <strong>Uma pasta de projeto</strong>
        {model.hasProject
          ? <span className="cz-welcome-done"><span aria-hidden="true">✓ </span>pasta escolhida</span>
          : model.desktop
            ? <div className="cz-welcome-project-setup">
                <p role={projectIssue ? 'alert' : 'status'}>{projectIssue === 'not_git'
                  ? 'Esta pasta não tem Git. Escolha a raiz de um projeto Git existente; o Mirante não inicia o Git automaticamente.'
                  : 'Nenhum projeto está aberto. Escolha uma pasta que já use Git; você também pode baixar um projeto do GitHub.'}</p>
                <div className="cz-welcome-project-actions">
                <button type="button" className="cz-welcome-primary is-primary" disabled={downloadBusy} onClick={onChooseProject}>{projectIssue ? 'Conferir de novo' : 'Escolher pasta do projeto'}</button>
                {!projectIssue && onRecheckProject && <button type="button" disabled={downloadBusy} onClick={onRecheckProject}>Conferir de novo</button>}
                {allowProjectDownload && <button type="button" disabled={downloadBusy} aria-expanded={downloadOpen} onClick={onToggleDownload}>Baixar do GitHub</button>}
                </div>
              </div>
            : <span className="cz-welcome-note">dá para escolher no app desktop</span>}
        {allowProjectDownload && downloadOpen && <CloneProjectCard onClose={onToggleDownload} onBusyChange={onDownloadBusyChange} />}
      </li>
    </ul>
    {model.miranteTool && <p>Vou usar o {model.miranteTool} para pensar.</p>}
    <p>Depois disso, é só me dizer o que você precisa. Se ainda não tiver agentes, eu te ajudo a pensar em quais fazem sentido.</p>
    {(onRecheck || (!model.hasReadyTool && demoHref)) && <div className="cz-welcome-actions">
      {onRecheck && model.desktop && <button type="button" disabled={checking} onClick={onRecheck}>{checking ? 'Conferindo…' : 'Conferir de novo'}</button>}
      {!model.hasReadyTool && demoHref && <a href={demoHref}>Ver demonstração</a>}
    </div>}
  </div>
}

/** Primeira mensagem do Mirante: mostra o estado real das ferramentas e do projeto, com o que fazer em cada caso. */
export function MiranteWelcome({ display, ...props }: MiranteWelcomeProps) {
  const [downloadOpen, setDownloadOpen] = useState(false)
  const [downloadBusy, setDownloadBusy] = useState(false)
  const bodyProps = {
    ...props,
    allowProjectDownload: display !== 'demo',
    downloadOpen,
    downloadBusy,
    onToggleDownload: () => setDownloadOpen((value) => !value),
    onDownloadBusyChange: setDownloadBusy
  }
  if (display === 'done') {
    return <details className="cz-welcome-recap">
      <summary>Boas-vindas do Mirante · rever</summary>
      <WelcomeBody {...bodyProps} />
    </details>
  }
  return <WelcomeBody {...bodyProps} />
}

/** Mensagem curta ao abrir um projeto com a conversa vazia. Clicar só preenche o campo; nada roda sozinho. */
export function MiranteProjectIntro({ projectName, onSuggest }: { projectName: string; onSuggest: (text: string) => void }) {
  return <div className="cz-welcome">
    <p>Abri o projeto <b>{projectName}</b>. Quer que eu te explique como ele está organizado?</p>
    <div className="cz-welcome-suggestions" role="group" aria-label="Sugestões do Mirante">
      <button type="button" onClick={() => onSuggest(EXPLAIN_PROJECT_SUGGESTION)}>{EXPLAIN_PROJECT_SUGGESTION}</button>
    </div>
  </div>
}

/** Quando o projeto ainda não tem agentes: o Mirante só organiza; quem executa são os agentes que a pessoa cria. */
export function MiranteAgentPrompt({ onCreate }: { onCreate: (suggestionId?: 'desenvolvedor') => void }) {
  return <div className="cz-welcome">
    <p>Para trabalhar, preciso de pelo menos um agente no squad. Quer criar um agora? Dá para começar de uma sugestão e ajustar do seu jeito.</p>
    <div className="cz-welcome-suggestions" role="group" aria-label="Criar agente">
      <button type="button" className="cz-welcome-primary is-primary" onClick={() => onCreate('desenvolvedor')}>Criar um Desenvolvedor</button>
      <button type="button" onClick={() => onCreate()}>Ver todas as sugestões</button>
    </div>
  </div>
}
