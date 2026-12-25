import type { ProjectInspection } from '../../shared/bridge'
import type { ToolProvider } from '../../shared/tool-detection'
import { GitMissingNotice } from './cerrado/GitMissingNotice'
import { ProjectPicker } from './ProjectPicker'
import { PROFILE_DECLARATION_NOTICE } from './tool-status-model'
import { VerificationCommandField } from './VerificationCommandField'
import { Button, Notice, Panel, PanelHeader } from './ui'

export interface ProjectPreparationPanelProps {
  projectId?: string
  workspacePath?: string
  inspection: ProjectInspection | null
  profiles: Partial<Record<ToolProvider, string>>
  verificationCommand?: string
  busy: boolean
  isDemo?: boolean
  onChooseOtherFolder?: () => void
  onGitFound?: (inspection: ProjectInspection) => void
  onSaveVerificationCommand: (command: string) => void
}

function localChangesText(inspection: ProjectInspection | null): string {
  if (!inspection || !inspection.hasGit) return '—'
  if (inspection.localChangesCount === undefined) return 'Não foi possível verificar'
  if (inspection.localChangesCount === 0) return 'Nenhuma alteração local'
  return inspection.localChangesCount === 1 ? '1 alteração local' : `${inspection.localChangesCount} alterações locais`
}

export function ProjectPreparationPanel({
  projectId,
  workspacePath,
  inspection,
  profiles,
  verificationCommand,
  busy,
  isDemo = false,
  onChooseOtherFolder,
  onGitFound,
  onSaveVerificationCommand
}: ProjectPreparationPanelProps) {
  const pathDisplay = workspacePath ?? inspection?.workspacePath
  const hasGit = inspection ? inspection.hasGit : false
  const hasFolder = Boolean(pathDisplay)
  const localChanges = hasGit ? inspection?.localChangesCount ?? 0 : 0
  const hasProjectsBridge = typeof window !== 'undefined' && Boolean(window.mirante?.projects) && !isDemo

  return <Panel labelledBy="project-prep-title" className="project-prep-panel">
    <PanelHeader
      id="project-prep-title"
      title="Preparação do projeto"
      meta={!inspection ? 'Ainda não verificado' : !hasFolder ? 'Sem pasta vinculada' : hasGit ? 'Pronto para pastas de trabalho' : inspection.gitMissing ? 'Falta o Git no computador' : 'Sem Git'}
    />
    <dl className="project-prep-facts">
      <div><dt>Caminho</dt><dd>{pathDisplay ?? 'Nenhuma pasta vinculada'}</dd></div>
      <div><dt>Git</dt><dd>{!inspection ? 'Ainda não verificado' : !hasFolder ? '—' : hasGit ? 'Repositório Git' : inspection.gitMissing ? 'Não encontrado no computador' : 'Sem Git'}</dd></div>
      <div><dt>Branch</dt><dd>{hasGit ? (inspection?.branch ?? '—') : '—'}</dd></div>
      <div><dt>Alterações locais</dt><dd>{localChangesText(inspection)}</dd></div>
      <div>
        <dt>Perfil declarado</dt>
        <dd>
          Codex: <strong>{profiles['codex-cli'] ?? 'não declarado'}</strong>
          {' · '}
          Claude: <strong>{profiles['claude-code'] ?? 'não declarado'}</strong>
          {' · '}
          Cursor: <strong>{profiles['cursor-agent'] ?? 'não declarado'}</strong>
        </dd>
      </div>
    </dl>
    <small className="project-prep-profile-note">{PROFILE_DECLARATION_NOTICE}</small>

    {inspection && !hasFolder && <Notice tone="warning" title="Nenhuma pasta vinculada">
      Escolha a pasta de um repositório Git para este projeto.
    </Notice>}

    {localChanges > 0 && <Notice tone="warning" title="Alterações locais fora da cópia do agente">
      As alterações locais ({localChanges}) não entram na cópia de trabalho do agente: ele parte do último commit. Faça commit antes de iniciar se o agente precisar delas.
    </Notice>}

    {inspection?.gitMissing && onGitFound && <GitMissingNotice onFound={onGitFound} />}

    {inspection && hasFolder && !hasGit && !inspection.gitMissing && <Notice
      tone="warning"
      title="Pasta sem Git"
      actions={hasProjectsBridge
        ? undefined
        : <Button variant="secondary" size="sm" disabled={busy || !onChooseOtherFolder} onClick={onChooseOtherFolder}>Escolher outra pasta</Button>}
    >
      Escolha a raiz de um repositório Git existente para continuar. Inicialização automática fica fora — o Mirante não executa git init.
    </Notice>}

    {projectId && hasProjectsBridge && <ProjectPicker
      activeId={projectId}
      busy={busy}
      chooseLabel={hasGit ? 'Abrir outra pasta' : 'Escolher outra pasta'}
    />}

    <VerificationCommandField
      id="project-verification-command"
      savedCommand={verificationCommand}
      suggestedCommand={inspection?.suggestedVerificationCommand}
      busy={busy}
      disabled={!pathDisplay || !hasGit}
      onSave={onSaveVerificationCommand}
    />
  </Panel>
}
