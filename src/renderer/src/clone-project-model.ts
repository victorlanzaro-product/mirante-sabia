import { CLONE_URL_ERRORS, parseCloneUrl } from '../../shared/git-clone-url'
import type { CloneProgress } from '../../shared/bridge'

export type CloneCardPhase = 'idle' | 'choosing_parent' | 'starting' | 'running' | 'failed' | 'done'
export interface CloneDraft {
  url: string
  parentName: string | null
  phase: CloneCardPhase
  cloneId?: string
  urlError?: string
  error?: string
  notice?: string
  progress?: CloneProgress
  pendingProgress?: CloneProgress
}

export type CloneDraftAction =
  | { type: 'url_changed'; value: string }
  | { type: 'url_blurred' }
  | { type: 'parent_started' }
  | { type: 'parent_chosen'; name: string | null }
  | { type: 'parent_cleared' }
  | { type: 'start_started' }
  | { type: 'started'; cloneId: string }
  | { type: 'progress'; progress: CloneProgress }
  | { type: 'failed'; message: string }
  | { type: 'retry' }

const cancelNotice = 'Download cancelado. A pasta incompleta pode ter ficado no destino; confira antes de tentar de novo.'

export const emptyCloneDraft = (): CloneDraft => ({ url: '', parentName: null, phase: 'idle' })

function applyProgress(state: CloneDraft, progress: CloneProgress): CloneDraft {
  if (progress.phase === 'failed') return { ...state, phase: 'failed', progress, error: progress.message ?? 'Não foi possível baixar o projeto.' }
  if (progress.phase === 'cancelled') return { ...state, url: '', phase: 'idle', cloneId: undefined, progress: undefined, pendingProgress: undefined, error: undefined, notice: progress.message ?? cancelNotice }
  if (progress.phase === 'done') return { ...state, phase: 'done', progress, error: undefined }
  return { ...state, phase: 'running', progress, error: undefined }
}

/** Estado puro do formulário; mensagens inválidas nunca incluem o texto digitado. */
export function cloneDraft(state: CloneDraft, action: CloneDraftAction): CloneDraft {
  switch (action.type) {
    case 'url_changed': {
      const parsed = parseCloneUrl(action.value)
      return { ...state, url: action.value, urlError: parsed.ok ? undefined : CLONE_URL_ERRORS[parsed.reason], error: undefined, notice: undefined }
    }
    case 'url_blurred': {
      const parsed = parseCloneUrl(state.url)
      if (!parsed.ok && parsed.reason === 'credentials') return { ...state, url: '', urlError: CLONE_URL_ERRORS.credentials }
      return state
    }
    case 'parent_started': return { ...state, phase: 'choosing_parent', error: undefined, notice: undefined }
    case 'parent_chosen': return { ...state, parentName: action.name, phase: 'idle', error: undefined }
    case 'parent_cleared': return { ...state, parentName: null, notice: undefined }
    case 'start_started': return { ...state, phase: 'starting', error: undefined, notice: undefined, progress: undefined, pendingProgress: undefined }
    case 'started': {
      const next = { ...state, phase: 'running' as const, cloneId: action.cloneId }
      const pending = state.pendingProgress
      return pending?.cloneId === action.cloneId ? applyProgress({ ...next, pendingProgress: undefined }, pending) : next
    }
    case 'progress': {
      if (state.cloneId === action.progress.cloneId) return applyProgress(state, action.progress)
      if (state.phase === 'starting') return { ...state, pendingProgress: action.progress }
      return state
    }
    case 'failed': return { ...state, phase: 'failed', error: action.message, progress: undefined, pendingProgress: undefined }
    case 'retry': return { ...state, phase: 'idle', error: undefined, progress: undefined, pendingProgress: undefined }
  }
}

export function cloneStatusText(progress: CloneProgress): string {
  if (progress.message) return progress.message
  if (progress.phase === 'preparing') return 'Preparando o download…'
  if (progress.phase === 'receiving') return progress.percent === undefined ? 'Recebendo arquivos…' : `Recebendo arquivos… ${progress.percent}%`
  if (progress.phase === 'resolving') return progress.percent === undefined ? 'Organizando arquivos…' : `Organizando arquivos… ${progress.percent}%`
  if (progress.phase === 'checking_out') return progress.percent === undefined ? 'Montando o projeto…' : `Montando o projeto… ${progress.percent}%`
  if (progress.phase === 'done') return 'Projeto baixado.'
  if (progress.phase === 'cancelled') return cancelNotice
  return 'Não foi possível baixar o projeto.'
}

export function canStartClone(state: CloneDraft): boolean {
  return parseCloneUrl(state.url).ok && Boolean(state.parentName) && state.phase !== 'starting' && state.phase !== 'running' && state.phase !== 'choosing_parent' && state.phase !== 'done'
}
