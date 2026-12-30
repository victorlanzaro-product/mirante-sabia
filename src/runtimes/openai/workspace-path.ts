import { constants as fsConstants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, type FileHandle } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'

/**
 * Resolução e I/O do workspace do adapter OpenAI.
 *
 * O Windows ignora pontos e espaços no fim de cada segmento, trata `arquivo:fluxo`
 * como Alternate Data Stream e pode expor `.git` pelo nome 8.3 `GIT~1`.
 * A escrita não trunca o arquivo até o descritor aberto ser conferido.
 */

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'out', 'release'])
/**
 * macOS 11+: recusa symlink em qualquer componente do caminho, não só no último.
 * O kernel devolve EINVAL se O_NOFOLLOW_ANY vier junto com O_NOFOLLOW.
 */
const O_NOFOLLOW_ANY = 0x20000000

const noFollowFlag = process.platform === 'darwin'
  ? O_NOFOLLOW_ANY
  : (fsConstants.O_NOFOLLOW ?? 0)
const directoryFlag = fsConstants.O_DIRECTORY ?? 0

export function isInsideRoot(root: string, candidate: string): boolean {
  if (candidate === root || candidate.startsWith(root + sep)) return true
  if (process.platform === 'win32') {
    const rootNorm = root.toLowerCase()
    const candidateNorm = candidate.toLowerCase()
    return candidateNorm === rootNorm || candidateNorm.startsWith(rootNorm + sep)
  }
  return false
}

/** Remove ADS (`:fluxo`), pontos e espaços finais que o Windows descarta em cada segmento. */
export function normalizePathSegment(segment: string): string {
  let value = segment
  // `C:` é letra de unidade, não um fluxo NTFS.
  if (!/^[A-Za-z]:$/.test(value)) {
    const ads = value.indexOf(':')
    if (ads !== -1) value = value.slice(0, ads)
  }
  while (value.endsWith('.') || value.endsWith(' ') || value.endsWith('\u00a0')) {
    value = value.slice(0, -1)
  }
  return value
}

export function isBlockedGitSegment(segment: string): boolean {
  const normalized = normalizePathSegment(segment).toLowerCase()
  if (normalized === '.git') return true
  // Nome 8.3 típico de `.git` e variantes com ponto inicial.
  return /^\.?git~\d+$/.test(normalized)
}

export function hasBlockedGitSegment(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  const parts = (rel || candidate).split(/[\\/]/).filter(Boolean)
  return parts.some((segment) => isBlockedGitSegment(segment))
}

function assertInsideWorkspace(root: string, candidate: string): void {
  if (!isInsideRoot(root, candidate)) {
    throw new Error('Caminho fora do workspace não é permitido.')
  }
  if (hasBlockedGitSegment(root, candidate)) {
    throw new Error('Acesso à pasta .git não é permitido.')
  }
}

async function realpathIfExists(target: string): Promise<string | undefined> {
  try {
    return await realpath(target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

async function assertExistingRealPath(root: string, target: string): Promise<string> {
  const realTarget = await realpath(target)
  assertInsideWorkspace(root, realTarget)
  return realTarget
}

function directoryOpenFlags(): number {
  return fsConstants.O_RDONLY | directoryFlag | noFollowFlag
}

function fileReadFlags(): number {
  return fsConstants.O_RDONLY | noFollowFlag
}

function fileWriteFlags(): number {
  return fsConstants.O_WRONLY | fsConstants.O_CREAT | noFollowFlag
}

async function openDirectoryNoFollow(path: string): Promise<FileHandle | undefined> {
  // No Windows, abrir diretório com fs.open costuma falhar; a conferência segue por lstat/realpath.
  if (process.platform === 'win32') return undefined
  return open(path, directoryOpenFlags())
}

export async function resolveInsideWorkspace(
  cwd: string,
  targetPath: string,
  options: { forWrite?: boolean } = {}
): Promise<{ root: string; fullPath: string }> {
  if (targetPath.includes('\0')) {
    throw new Error('Caminho inválido.')
  }
  const root = await realpath(cwd)
  const candidate = resolve(root, targetPath || '.')
  assertInsideWorkspace(root, candidate)
  if (options.forWrite && candidate === root) {
    throw new Error('Informe um caminho de arquivo dentro do workspace.')
  }

  const rel = relative(root, candidate)
  if (!rel) return { root, fullPath: root }

  const segments = rel.split(/[\\/]/).filter(Boolean)
  let cursor = root
  for (let i = 0; i < segments.length; i++) {
    const next = resolve(cursor, segments[i])
    assertInsideWorkspace(root, next)
    let info
    try {
      info = await lstat(next)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        if (options.forWrite) {
          const remaining = resolve(cursor, ...segments.slice(i))
          assertInsideWorkspace(root, remaining)
          cursor = remaining
          break
        }
        throw error
      }
      throw error
    }
    if (info.isSymbolicLink()) {
      if (options.forWrite && i === segments.length - 1) {
        throw new Error('Não é permitido gravar através de links simbólicos.')
      }
      let realTarget: string
      try {
        realTarget = await realpath(next)
      } catch {
        throw new Error('Link simbólico inválido ou fora do workspace não é permitido.')
      }
      assertInsideWorkspace(root, realTarget)
      cursor = realTarget
    } else {
      const realNext = await realpathIfExists(next)
      if (realNext) assertInsideWorkspace(root, realNext)
      cursor = realNext ?? next
    }
  }

  if (!options.forWrite) {
    const realFinal = await realpath(cursor)
    assertInsideWorkspace(root, realFinal)
    return { root, fullPath: realFinal }
  }

  const existing = await realpathIfExists(cursor)
  if (existing) {
    assertInsideWorkspace(root, existing)
    return { root, fullPath: existing }
  }

  const parentReal = await realpathIfExists(dirname(cursor))
  if (parentReal) assertInsideWorkspace(root, parentReal)
  return { root, fullPath: cursor }
}

export async function listWorkspaceFiles(cwd: string, relDir: string, limit = 150): Promise<string[]> {
  const { root, fullPath: start } = await resolveInsideWorkspace(cwd, relDir)
  const found: string[] = []

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (found.length >= limit || depth > 5) return
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (found.length >= limit) break
      if (IGNORED_DIRS.has(entry.name.toLowerCase()) || isBlockedGitSegment(entry.name)) continue
      if (entry.isSymbolicLink()) continue
      const full = resolve(dir, entry.name)
      const rel = relative(root, full)
      if (entry.isDirectory()) {
        await walk(full, depth + 1)
      } else {
        found.push(rel)
      }
    }
  }

  await walk(start, 0)
  return found
}

async function closeHandle(handle: FileHandle | undefined): Promise<void> {
  if (handle) await handle.close().catch(() => undefined)
}

async function ensureParentDirectories(root: string, parent: string): Promise<FileHandle | undefined> {
  assertInsideWorkspace(root, parent)
  let cursorHandle = await openDirectoryNoFollow(root)
  if (parent === root) return cursorHandle

  const rel = relative(root, parent)
  const segments = rel.split(/[\\/]/).filter(Boolean)
  let cursor = root
  try {
    for (const segment of segments) {
      const next = resolve(cursor, segment)
      assertInsideWorkspace(root, next)
      try {
        const info = await lstat(next)
        if (info.isSymbolicLink()) {
          const realTarget = await realpath(next)
          assertInsideWorkspace(root, realTarget)
          const nextHandle = await openDirectoryNoFollow(realTarget)
          await closeHandle(cursorHandle)
          cursorHandle = nextHandle
          cursor = realTarget
          continue
        }
        if (!info.isDirectory()) {
          throw new Error('Informe um caminho de arquivo dentro do workspace.')
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        await mkdir(next)
      }
      const realNext = await assertExistingRealPath(root, next)
      const nextHandle = await openDirectoryNoFollow(realNext)
      await closeHandle(cursorHandle)
      cursorHandle = nextHandle
      cursor = realNext
    }
    return cursorHandle
  } catch (error) {
    await closeHandle(cursorHandle)
    throw error
  }
}

async function realpathOfHandle(handle: FileHandle, fallbackPath: string): Promise<string> {
  const fdPaths = process.platform === 'linux'
    ? [`/proc/self/fd/${handle.fd}`, `/dev/fd/${handle.fd}`]
    : process.platform === 'darwin'
      ? [`/dev/fd/${handle.fd}`]
      : []
  for (const fdPath of fdPaths) {
    try {
      const resolved = await realpath(fdPath)
      if (resolved && !resolved.startsWith('/proc/') && !resolved.startsWith('/dev/fd')) return resolved
    } catch {
      /* tenta o próximo caminho do descritor */
    }
  }
  return realpath(fallbackPath)
}

async function assertOpenedPathInsideWorkspace(
  root: string,
  fullPath: string,
  handle: FileHandle,
  options: { allowHardLinks?: boolean } = {}
): Promise<void> {
  const handleStat = await handle.stat()
  if (!handleStat.isFile()) {
    throw new Error('Informe um caminho de arquivo dentro do workspace.')
  }
  if (!options.allowHardLinks && handleStat.nlink > 1) {
    throw new Error('Não é permitido gravar em arquivos com hard link.')
  }

  let pathInfo
  try {
    pathInfo = await lstat(fullPath)
  } catch {
    throw new Error('Caminho fora do workspace não é permitido.')
  }
  if (pathInfo.isSymbolicLink()) {
    throw new Error('Não é permitido gravar através de links simbólicos.')
  }
  if (handleStat.ino && pathInfo.ino && (handleStat.ino !== pathInfo.ino || handleStat.dev !== pathInfo.dev)) {
    throw new Error('Caminho fora do workspace não é permitido.')
  }

  const openedReal = await realpathOfHandle(handle, fullPath)
  assertInsideWorkspace(root, openedReal)
  const parentReal = await realpath(dirname(fullPath))
  assertInsideWorkspace(root, parentReal)
}

export async function readWorkspaceFile(root: string, fullPath: string, maxBytes: number): Promise<string> {
  const handle = await open(fullPath, fileReadFlags())
  try {
    // Hard link dentro do workspace só lê o inode já alcançável por esse nome.
    // A escrita continua bloqueada para não alterar outro nome, inclusive fora da pasta.
    await assertOpenedPathInsideWorkspace(root, fullPath, handle, { allowHardLinks: true })
    const buf = await handle.readFile()
    return buf.subarray(0, maxBytes).toString('utf8')
  } finally {
    await handle.close()
  }
}

export async function writeWorkspaceFile(root: string, fullPath: string, content: string): Promise<void> {
  const parentHandle = await ensureParentDirectories(root, dirname(fullPath))
  try {
    const parentReal = await realpath(dirname(fullPath))
    assertInsideWorkspace(root, parentReal)

    // Sem O_TRUNC: o arquivo só é esvaziado depois de conferir o descritor aberto.
    const handle = await open(fullPath, fileWriteFlags(), 0o666)
    try {
      await assertOpenedPathInsideWorkspace(root, fullPath, handle)
      await handle.truncate(0)
      await handle.writeFile(content, 'utf8')
      await assertOpenedPathInsideWorkspace(root, fullPath, handle)
    } finally {
      await handle.close()
    }
  } finally {
    await closeHandle(parentHandle)
  }
}
