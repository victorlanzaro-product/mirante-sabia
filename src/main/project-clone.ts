// Adaptado de stablyai/orca (MIT, © 2026 Lovecast Inc.), arquivos src/main/ipc/repos/repo-clone-progress.ts e repo-clone-abort-state.ts.
import { spawn, type ChildProcess } from 'node:child_process'
import { access, lstat, mkdir, open, realpath, rename, rm, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Project } from '../shared/domain'
import type { CloneProgress } from '../shared/bridge'
export type { CloneProgress } from '../shared/bridge'
import { CLONE_URL_ERRORS, parseCloneUrl } from '../shared/git-clone-url'
import { minimalEnv } from './terminal/terminal-sessions'
import { getGitCloneFailureMessage } from './git-clone-failure'

export type ClonePhase = 'preparing' | 'receiving' | 'resolving' | 'checking_out' | 'done' | 'failed' | 'cancelled'
export interface CloneProjectService {
  chooseParent(): Promise<string | null>
  startClone(input: { url: string }): Promise<{ cloneId: string; targetName: string }>
  cancelClone(input: { cloneId: string }): Promise<void>
  shutdown(): Promise<void>
}

interface CloneRun {
  id: string
  parent: string
  destination: string
  /** Pins the directory inode until cleanup so a replacement cannot reuse its identity. */
  destinationHandle: Awaited<ReturnType<typeof open>>
  targetName: string
  child?: ChildProcess
  stderr: string
  cancelled: boolean
  timedOut: boolean
  settled: boolean
  killTimer?: ReturnType<typeof setTimeout>
  idleTimer?: ReturnType<typeof setTimeout>
  totalTimer?: ReturnType<typeof setTimeout>
  lastPublishedAt: number
  pendingProgress?: CloneProgress
  throttleTimer?: ReturnType<typeof setTimeout>
  progressRemainder: string
  done: Promise<void>
  resolveDone: () => void
}

interface CloneStartReservation {
  cancelled: boolean
  done: Promise<void>
  resolveDone: () => void
}

export interface ProjectCloneDeps {
  pickParent: () => Promise<string | null>
  openFolder: (folder: string) => Promise<Project>
  publish: (progress: CloneProgress) => void
  sourceEnv: NodeJS.ProcessEnv
  /** Tests may map a validated github.com URL to a local bare repository. */
  resolveRemote?: (canonical: string) => string
  spawnProcess?: typeof spawn
  /** Tests can inject the destination swap at the final cleanup boundary. */
  movePath?: typeof rename
  killGroup?: (pid: number, signal: NodeJS.Signals) => void
  now?: () => number
  newId?: () => string
}

const privateMessage = 'Não consegui acessar este projeto. Se ele for privado, entre no GitHub com "gh auth login" no terminal e tente de novo.'
const emptyMessage = 'O projeto foi baixado, mas está vazio. Faça o primeiro commit e abra a pasta.'
const stalledMessage = 'O download parou de andar. Tente de novo.'
const cancelMessage = 'Download cancelado. Nada ficou na pasta.'
const isMissing = (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT')
const within = (parent: string, candidate: string) => {
  const rel = relative(parent, candidate)
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

function messageForProgress(phase: ClonePhase, percent?: number): string | undefined {
  if (phase === 'preparing') return 'Preparando o download…'
  if (phase === 'receiving') return percent === undefined ? 'Recebendo arquivos…' : `Recebendo arquivos… ${percent}%`
  if (phase === 'resolving') return percent === undefined ? 'Organizando arquivos…' : `Organizando arquivos… ${percent}%`
  if (phase === 'checking_out') return percent === undefined ? 'Montando o projeto…' : `Montando o projeto… ${percent}%`
  if (phase === 'done') return 'Projeto baixado.'
  if (phase === 'cancelled') return cancelMessage
  return undefined
}

function parseProgressLine(line: string): { phase: Extract<ClonePhase, 'receiving' | 'resolving' | 'checking_out'>; percent?: number } | undefined {
  const match = line.match(/^(Receiving objects|Resolving deltas|Checking out files):\s*(\d{1,3})%/i)
  if (!match) return undefined
  const phase = match[1].toLowerCase() === 'receiving objects' ? 'receiving'
    : match[1].toLowerCase() === 'resolving deltas' ? 'resolving' : 'checking_out'
  return { phase, percent: Math.min(100, Number(match[2])) }
}

/** O caminho escolhido e o processo Git ficam no Main; o renderer vê apenas o nome da pasta. */
export function createProjectCloneService(deps: ProjectCloneDeps): CloneProjectService {
  const spawnProcess = deps.spawnProcess ?? spawn
  const movePath = deps.movePath ?? rename
  const killGroup = deps.killGroup ?? ((pid, signal) => process.kill(process.platform === 'win32' ? pid : -pid, signal))
  const now = deps.now ?? Date.now
  const newId = deps.newId ?? randomUUID
  let parent: string | undefined
  let active: CloneRun | undefined
  let starting: CloneStartReservation | undefined

  const emit = (run: CloneRun, phase: ClonePhase, percent?: number, message?: string) => {
    const progress: CloneProgress = {
      cloneId: run.id,
      phase,
      ...(percent === undefined ? {} : { percent }),
      ...(message === undefined ? {} : { message })
    }
    deps.publish(progress)
  }

  const clearTimers = (run: CloneRun) => {
    if (run.killTimer) clearTimeout(run.killTimer)
    if (run.idleTimer) clearTimeout(run.idleTimer)
    if (run.totalTimer) clearTimeout(run.totalTimer)
    if (run.throttleTimer) clearTimeout(run.throttleTimer)
    run.killTimer = run.idleTimer = run.totalTimer = run.throttleTimer = undefined
  }

  const cleanupOwnedDestination = async (run: CloneRun) => {
    try {
      if (resolve(dirname(run.destination)) !== run.parent || !within(run.parent, run.destination)) return
      if (await realpath(run.parent) !== run.parent) return
      const entry = await lstat(run.destination)
      const ownedEntry = await run.destinationHandle.stat()
      if (entry.isSymbolicLink() || entry.dev !== ownedEntry.dev || entry.ino !== ownedEntry.ino) return
      const quarantine = resolve(run.parent, `.mirante-clone-cleanup-${randomUUID()}`)
      await movePath(run.destination, quarantine)
      const movedEntry = await lstat(quarantine)
      if (movedEntry.isSymbolicLink() || movedEntry.dev !== ownedEntry.dev || movedEntry.ino !== ownedEntry.ino) {
        try {
          await lstat(run.destination)
        } catch (error) {
          if (isMissing(error)) await movePath(quarantine, run.destination)
        }
        return
      }
      await rm(quarantine, { recursive: true, force: false })
    } catch {
      // A failed safe cleanup keeps the remaining files for the user; it must never widen its target.
    }
  }

  const terminate = (run: CloneRun) => {
    const child = run.child
    if (!child?.pid || run.settled) return
    try { killGroup(child.pid, 'SIGTERM') } catch { /* child may have ended between the close event and the signal */ }
    run.killTimer ??= setTimeout(() => {
      if (run.settled) return
      try { killGroup(child.pid!, 'SIGKILL') } catch { /* already gone */ }
    }, 2_000)
  }

  const cancelDueToTimeout = (run: CloneRun) => {
    if (active !== run || run.settled) return
    run.timedOut = true
    terminate(run)
  }

  const resetIdleTimer = (run: CloneRun) => {
    if (run.idleTimer) clearTimeout(run.idleTimer)
    run.idleTimer = setTimeout(() => cancelDueToTimeout(run), 120_000)
  }

  const publishParsedProgress = (run: CloneRun, phase: Extract<ClonePhase, 'receiving' | 'resolving' | 'checking_out'>, percent: number) => {
    const progress = { cloneId: run.id, phase, percent, message: messageForProgress(phase, percent) }
    const wait = 200 - (now() - run.lastPublishedAt)
    if (wait <= 0) {
      run.lastPublishedAt = now()
      emit(run, phase, percent, progress.message)
      return
    }
    run.pendingProgress = progress
    if (!run.throttleTimer) {
      run.throttleTimer = setTimeout(() => {
        run.throttleTimer = undefined
        const pending = run.pendingProgress
        run.pendingProgress = undefined
        if (!pending || run.settled) return
        run.lastPublishedAt = now()
        emit(run, pending.phase, pending.percent, pending.message)
      }, wait)
    }
  }

  const finish = async (run: CloneRun, code: number | null, signal: NodeJS.Signals | null) => {
    if (run.settled) return
    run.settled = true
    clearTimers(run)
    try {
      if (run.cancelled) {
        await cleanupOwnedDestination(run)
        emit(run, 'cancelled', undefined, cancelMessage)
        return
      }
      if (run.timedOut) {
        await cleanupOwnedDestination(run)
        emit(run, 'failed', undefined, stalledMessage)
        return
      }
      if (code !== 0) {
        await cleanupOwnedDestination(run)
        const detail = getGitCloneFailureMessage(run.stderr)
        emit(run, 'failed', undefined, detail || (signal ? 'O download foi interrompido.' : 'Não foi possível baixar o projeto.'))
        return
      }
      try {
        await deps.openFolder(run.destination)
        emit(run, 'done', 100, messageForProgress('done'))
      } catch (error) {
        const errorText = error instanceof Error ? error.message : ''
        if (/sem commits|vazio|empty/i.test(errorText)) {
          emit(run, 'failed', undefined, emptyMessage)
        } else {
          emit(run, 'failed', undefined, 'O projeto foi baixado, mas não consegui abrir. Abra a pasta pelo botão “Abrir pasta”.')
        }
      }
    } finally {
      await run.destinationHandle.close().catch(() => {})
      if (active === run) active = undefined
      run.resolveDone()
    }
  }

  return {
    async chooseParent() {
      if (active || starting) throw new Error('Já estou baixando um projeto.')
      const selected = await deps.pickParent()
      if (!selected) return null
      let canonical: string
      try {
        canonical = await realpath(selected)
        const info = await stat(canonical)
        if (!info.isDirectory()) throw new Error('invalid-parent')
        await access(canonical, constants.W_OK)
      } catch {
        throw new Error('Escolha uma pasta existente e com permissão para gravar.')
      }
      parent = canonical
      return basename(canonical) || 'Pasta escolhida'
    },

    async startClone(input) {
      const parsed = parseCloneUrl(input?.url as string)
      if (!parsed.ok) throw new Error(CLONE_URL_ERRORS[parsed.reason])
      if (!parent) throw new Error('Escolha uma pasta de destino.')
      const selectedParent = parent
      if (active || starting) throw new Error('Já estou baixando um projeto.')
      let resolveStart: () => void = () => {}
      const reservation: CloneStartReservation = {
        cancelled: false,
        done: new Promise<void>((resolve) => { resolveStart = resolve }),
        resolveDone: () => resolveStart()
      }
      starting = reservation
      try {
        if (await realpath(selectedParent).catch(() => undefined) !== selectedParent) throw new Error('Escolha outra pasta de destino.')
        if (reservation.cancelled) throw new Error('O download foi interrompido.')
        const destination = resolve(selectedParent, parsed.repo)
        try {
          await lstat(destination)
          throw new Error(`Já existe uma pasta chamada "${parsed.repo}" aqui. Escolha outra pasta ou apague a antiga você mesmo.`)
        } catch (error) {
          if (!isMissing(error)) throw error
        }
        if (reservation.cancelled) throw new Error('O download foi interrompido.')
        let destinationInfo
        let destinationHandle: Awaited<ReturnType<typeof open>> | undefined
        try {
          await mkdir(destination)
          destinationInfo = await lstat(destination)
          if (!destinationInfo.isDirectory() || destinationInfo.isSymbolicLink()) throw new Error('destination-replaced')
          destinationHandle = await open(destination, 'r')
          const openedInfo = await destinationHandle.stat()
          const currentInfo = await lstat(destination)
          if (!openedInfo.isDirectory() || currentInfo.isSymbolicLink() || openedInfo.dev !== destinationInfo.dev || openedInfo.ino !== destinationInfo.ino || currentInfo.dev !== openedInfo.dev || currentInfo.ino !== openedInfo.ino) {
            throw new Error('destination-replaced')
          }
          destinationInfo = openedInfo
        } catch (error) {
          await destinationHandle?.close().catch(() => {})
          if ((error as NodeJS.ErrnoException)?.code === 'EEXIST') throw new Error(`Já existe uma pasta chamada "${parsed.repo}" aqui. Escolha outra pasta ou apague a antiga você mesmo.`)
          throw new Error('Não consegui criar a pasta de destino. Escolha outra pasta.')
        }

        let resolveDone: () => void = () => {}
        const done = new Promise<void>((resolve) => { resolveDone = resolve })
        const run: CloneRun = {
          id: newId(), parent: selectedParent, destination, destinationHandle: destinationHandle!, targetName: parsed.repo, stderr: '', cancelled: false, timedOut: false,
          settled: false, lastPublishedAt: -Infinity, progressRemainder: '', done, resolveDone
        }
        if (reservation.cancelled) {
          await cleanupOwnedDestination(run)
          await run.destinationHandle.close().catch(() => {})
          throw new Error('O download foi interrompido.')
        }

        active = run
        if (starting === reservation) starting = undefined
        reservation.resolveDone()
        emit(run, 'preparing', undefined, messageForProgress('preparing'))
        run.idleTimer = setTimeout(() => cancelDueToTimeout(run), 120_000)
        run.totalTimer = setTimeout(() => cancelDueToTimeout(run), 30 * 60_000)

        const env = {
          ...minimalEnv(deps.sourceEnv),
          GIT_TERMINAL_PROMPT: '0',
          GIT_ASKPASS: '/usr/bin/true',
          SSH_ASKPASS: '/usr/bin/true',
          GCM_INTERACTIVE: 'never',
          GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o StrictHostKeyChecking=yes'
        }
        const remote = deps.resolveRemote?.(parsed.canonical) ?? parsed.canonical
        try {
          run.child = spawnProcess('git', [
            '-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always', '-c', 'protocol.ssh.allow=always',
            '-c', 'core.askPass=', '-c', 'credential.interactive=never', 'clone', '--progress', '--', remote, destination
          ], { cwd: selectedParent, env, detached: true, stdio: ['ignore', 'ignore', 'pipe'], shell: false })
        } catch {
          run.settled = true
          clearTimers(run)
          if (active === run) active = undefined
          await cleanupOwnedDestination(run)
          await run.destinationHandle.close().catch(() => {})
          emit(run, 'failed', undefined, 'Não foi possível iniciar o download.')
          run.resolveDone()
          return { cloneId: run.id, targetName: run.targetName }
        }

        run.child.stderr?.on('data', (data: Buffer | string) => {
          const chunk = data.toString()
          run.stderr = `${run.stderr}${chunk}`.slice(-8_000)
          const records = `${run.progressRemainder}${chunk}`.split(/[\r\n]/)
          run.progressRemainder = records.pop() ?? ''
          for (const line of records) {
            const parsedLine = parseProgressLine(line.trim())
            if (parsedLine) {
              resetIdleTimer(run)
              publishParsedProgress(run, parsedLine.phase, parsedLine.percent ?? 0)
            }
          }
        })
        run.child.once('error', () => { void finish(run, 1, null) })
        run.child.once('close', (code, signal) => { void finish(run, code, signal) })
        return { cloneId: run.id, targetName: run.targetName }
      } finally {
        if (starting === reservation) starting = undefined
        reservation.resolveDone()
      }
    },

    async cancelClone(input) {
      if (!input || typeof input.cloneId !== 'string' || input.cloneId.length > 100) throw new Error('Pedido de cancelamento inválido.')
      const run = active
      if (!run || run.id !== input.cloneId || run.settled) return
      run.cancelled = true
      terminate(run)
      if (!run.child) await finish(run, null, null)
      else await run.done
    },

    async shutdown() {
      const reservation = starting
      if (reservation) {
        reservation.cancelled = true
        await reservation.done
      }
      const run = active
      if (!run || run.settled) return
      run.cancelled = true
      terminate(run)
      if (!run.child) await finish(run, null, null)
      else await run.done
    }
  }
}

export function registerProjectCloneIpc(
  ipc: { handle: (channel: string, listener: (event: unknown, ...args: any[]) => unknown) => void },
  service: CloneProjectService
) {
  ipc.handle('mirante:projects:choose-clone-parent', async (_event, ...args) => {
    if (args.length) throw new Error('Pedido de pasta inválido.')
    return service.chooseParent()
  })
  ipc.handle('mirante:projects:start-clone', (_event, input: unknown) => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1 || typeof (input as { url?: unknown }).url !== 'string') {
      throw new Error('Endereço inválido.')
    }
    return service.startClone({ url: (input as { url: string }).url })
  })
  ipc.handle('mirante:projects:cancel-clone', (_event, input: unknown) => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1 || typeof (input as { cloneId?: unknown }).cloneId !== 'string') {
      throw new Error('Pedido de cancelamento inválido.')
    }
    return service.cancelClone({ cloneId: (input as { cloneId: string }).cloneId })
  })
}
