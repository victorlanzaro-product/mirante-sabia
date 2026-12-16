import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DomainEvent } from '../../src/shared/domain'
import { SqliteEventRepository } from '../../src/infrastructure/sqlite/event-repository'

const paths: string[] = []
const event = (id: string, projectId = 'project-a', occurredAt = '2026-08-23T12:00:00.000Z'): DomainEvent => ({
  id,
  type: 'message.sent',
  projectId,
  actorId: 'agent-a',
  correlationId: 'run-a',
  occurredAt,
  payload: { body: id }
})

afterEach(() => {
  while (paths.length) rmSync(paths.pop()!, { force: true, recursive: true })
})

describe('SqliteEventRepository', () => {
  it('persists events across reopen and ignores duplicate IDs', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const first = await SqliteEventRepository.open(file)

    await expect(first.append(event('one'))).resolves.toBe(true)
    await expect(first.append(event('one', 'project-b'))).resolves.toBe(false)
    await expect(first.append(event('two', 'project-b'))).resolves.toBe(true)

    const reopened = await SqliteEventRepository.open(file)
    await expect(reopened.list('project-a')).resolves.toEqual([event('one')])
    await expect(reopened.list('project-b')).resolves.toEqual([event('two', 'project-b')])
  })

  it('uses insertion sequence when occurredAt values tie', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-'))
    paths.push(directory)
    const repository = await SqliteEventRepository.open(join(directory, 'events.db'))
    const first = event('first')
    const second = event('second')

    await repository.append(first)
    await repository.append(second)

    await expect(repository.list('project-a')).resolves.toEqual([first, second])
  })

  it('migrates the original schema without losing events', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const SQL = await (await import('sql.js')).default()
    const legacy = new SQL.Database()
    legacy.exec('CREATE TABLE events (id TEXT PRIMARY KEY, project_id TEXT, type TEXT, body TEXT, occurred_at TEXT)')
    const original = event('legacy')
    legacy.run('INSERT INTO events VALUES (?, ?, ?, ?, ?)', [original.id, original.projectId, original.type, JSON.stringify(original), original.occurredAt])
    const { writeFileSync } = await import('node:fs')
    writeFileSync(file, legacy.export())

    const repository = await SqliteEventRepository.open(file)
    await expect(repository.list('project-a')).resolves.toEqual([original])
    await expect(repository.append(event('new'))).resolves.toBe(true)
    await expect(repository.list('project-a')).resolves.toEqual([original, event('new')])
  })

  it('flushes atomically with backup and recovers from .bak if the primary database is corrupted', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-bak-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const first = await SqliteEventRepository.open(file)
    const saved = event('saved-before-crash')
    await first.append(saved)
    await first.append(event('second-write'))

    const { existsSync, writeFileSync } = await import('node:fs')
    expect(existsSync(`${file}.bak`)).toBe(true)
    expect(existsSync(`${file}.${process.pid}.tmp`)).toBe(false)

    // Simula arquivo principal corrompido/truncado após queda brusca.
    writeFileSync(file, Buffer.from('corrupted-sqlite-bytes'))

    const recovered = await SqliteEventRepository.open(file)
    const items = await recovered.list('project-a')
    expect(items).toContainEqual(saved)
  })
  it('quarantines the corrupt file and starts empty (with a warning) when database and backup are both unreadable', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const { readdirSync, writeFileSync } = await import('node:fs')
    writeFileSync(file, Buffer.from('corrupted-main'))
    writeFileSync(`${file}.bak`, Buffer.from('corrupted-backup'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const repository = await SqliteEventRepository.open(file)
      await expect(repository.list('project-a')).resolves.toEqual([])
      expect(readdirSync(directory).some((name) => name.startsWith('events.db.corrupt-'))).toBe(true)
      expect(error).toHaveBeenCalled()
    } finally {
      error.mockRestore(); warn.mockRestore()
    }
  })
  it('treats a database with a valid header but damaged pages as corrupt and falls back to the backup', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const saved = event('before-damage')
    const first = await SqliteEventRepository.open(file)
    await first.append(saved)
    await first.append(event('second'))
    const { readFileSync, writeFileSync } = await import('node:fs')
    const bytes = readFileSync(file)
    const damaged = Buffer.from(bytes)
    damaged.fill(0xff, 4096) // cabeçalho intacto, páginas de dados destruídas
    writeFileSync(file, damaged)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const recovered = await SqliteEventRepository.open(file)
      expect(await recovered.list('project-a')).toContainEqual(saved)
    } finally { warn.mockRestore() }
  })
})
