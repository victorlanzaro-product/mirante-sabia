import { closeSync, copyFileSync, existsSync, fsyncSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js'
import { LEGACY_PROJECT_ID, normalizeEventProjectId, type DomainEvent } from '../../shared/domain'
import type { EventRepository } from '../../core/event-bus'

function writeDurably(path: string, data: Uint8Array) {
  const fd = openSync(path, 'w')
  try { writeFileSync(fd, data); fsyncSync(fd) } finally { closeSync(fd) } // writeFileSync repete até gravar tudo
}

/** Outra janela do Mirante pode estar gravando agora: na dúvida, conta como em uso. */
function isRunning(pid: number): boolean {
  if (pid === process.pid) return false // a gravação deste processo é síncrona: aqui já terminou
  try { process.kill(pid, 0); return true } catch (error) { return (error as NodeJS.ErrnoException).code !== 'ESRCH' }
}

function openDatabaseIfValid(SQL: SqlJsStatic, filePath: string): Database | undefined {
  if (!existsSync(filePath)) return undefined
  let db: Database | undefined
  try {
    const source = readFileSync(filePath)
    if (!source.length) return undefined
    db = new SQL.Database(source)
    // quick_check percorre as páginas do banco; schema_version só lia o cabeçalho.
    const verdict = db.exec('PRAGMA quick_check')[0]?.values[0]?.[0]
    if (verdict !== 'ok') throw new Error(`quick_check: ${String(verdict)}`)
    return db
  } catch {
    try { db?.close() } catch { /* ignore */ }
    return undefined
  }
}

/** Main-process adapter. Never import this module from the renderer. */
export class SqliteEventRepository implements EventRepository {
  private constructor(private SQL: SqlJsStatic, private db: Database, private filePath: string) {
    this.migrate()
    this.flush()
  }
  static async open(filePath: string) {
    const SQL = await initSqlJs()
    const backupPath = `${filePath}.bak`
    const main = openDatabaseIfValid(SQL, filePath)
    if (main) return new SqliteEventRepository(SQL, main, filePath)
    // Banco principal ausente ou ilegível: preserva o arquivo suspeito antes que o próximo flush o sobrescreva.
    if (existsSync(filePath)) {
      const quarantine = `${filePath}.corrupt-${Date.now()}`
      try { renameSync(filePath, quarantine); console.warn(`[event-log] banco ilegível movido para ${quarantine}`) } catch { /* segue para a recuperação */ }
    }
    const recovered = openDatabaseIfValid(SQL, backupPath)
    if (recovered) console.warn('[event-log] recuperado a partir do backup .bak; eventos recentes podem ter se perdido')
    else if (existsSync(backupPath)) console.error('[event-log] banco e backup ilegíveis; iniciando com log vazio')
    const db = recovered ?? new SQL.Database()
    return new SqliteEventRepository(SQL, db, filePath)
  }
  private flush() {
    const data = this.db.export()
    const tmpPath = `${this.filePath}.${process.pid}.tmp`
    try {
      writeDurably(tmpPath, data)
      if (existsSync(this.filePath)) {
        try { copyFileSync(this.filePath, `${this.filePath}.bak`) } catch { /* best-effort backup */ }
      }
      renameSync(tmpPath, this.filePath)
    } catch (error) {
      try { unlinkSync(tmpPath) } catch { /* já removido */ }
      throw error
    }
  }

  /**
   * Apply migrations in the in-memory database before the first flush. The
   * original v0.1 schema did not have an insertion sequence, so the migration
   * derives one from SQLite's existing rowid. This preserves all existing
   * events while making replay order independent of timestamp ties.
   */
  private migrate() {
    this.db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
    const migration = this.db.prepare('SELECT 1 FROM schema_migrations WHERE version = 1')
    const alreadyApplied = migration.step()
    migration.free()
    if (alreadyApplied) return

    this.db.exec('BEGIN')
    try {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS events (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          type TEXT,
          body TEXT,
          occurred_at TEXT,
          sequence INTEGER
        )
      `)

      const columns = this.db.exec('PRAGMA table_info(events)')[0]?.values ?? []
      const hasSequence = columns.some((column) => column[1] === 'sequence')
      if (!hasSequence) this.db.exec('ALTER TABLE events ADD COLUMN sequence INTEGER')

      // Existing rows from the pre-sequence schema are assigned in their
      // original insertion order. Offset by current values to avoid clashes
      // if a partially migrated database already contains sequence values.
      const maxStatement = this.db.prepare('SELECT COALESCE(MAX(sequence), 0) AS value FROM events')
      maxStatement.step()
      const maxSequence = Number(maxStatement.getAsObject().value ?? 0)
      maxStatement.free()
      this.db.run('UPDATE events SET sequence = rowid + ? WHERE sequence IS NULL', [maxSequence])

      this.db.exec('CREATE UNIQUE INDEX IF NOT EXISTS events_sequence_unique ON events(sequence)')
      this.db.run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [1, new Date().toISOString()])
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /**
   * Apagar remove de fato: o texto sai do banco e do `.bak`, não só da lista. O trabalho é feito numa cópia;
   * se algo falhar antes da troca do arquivo principal, o banco em uso e o histórico continuam inteiros.
   */
  deleteEvents(projectId: string, keep: readonly string[]): void {
    const backupPath = `${this.filePath}.bak`
    const tmpPath = `${this.filePath}.${process.pid}.tmp`
    const tmpBackupPath = `${backupPath}.${process.pid}.tmp`
    const next = new this.SQL.Database(this.db.export())
    try {
      next.run(
        `DELETE FROM events WHERE (project_id = ? OR (? = ? AND (project_id IS NULL OR project_id = '')))
         AND (type IS NULL OR type NOT IN (${keep.map(() => '?').join(', ')}))`,
        [projectId, projectId, LEGACY_PROJECT_ID, ...keep]
      )
      next.run('VACUUM') // sem isto, o texto apagado continua legível nas páginas livres do arquivo
      const data = next.export()
      writeDurably(tmpPath, data)
      writeDurably(tmpBackupPath, data)
      renameSync(tmpBackupPath, backupPath)
      try { renameSync(tmpPath, this.filePath) } catch (error) {
        try { copyFileSync(this.filePath, backupPath) } catch { /* o principal continua inteiro */ }
        throw error
      }
    } catch (error) {
      next.close()
      for (const path of [tmpPath, tmpBackupPath]) try { unlinkSync(path) } catch { /* já removido */ }
      throw error
    }
    this.db.close()
    this.db = next
  }

  /** Só arquivos com o nome exato que este banco usa; pastas e atalhos ficam de fora. */
  private leftovers(): Array<{ name: string; path: string; removable: boolean }> {
    const folder = dirname(this.filePath)
    const prefix = `${basename(this.filePath)}.`
    return readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.startsWith(prefix)).flatMap(({ name }) => {
      const suffix = name.slice(prefix.length)
      const pid = /^(?:bak\.)?(\d+)\.tmp$/.exec(suffix)?.[1]
      if (!pid && !/^corrupt-\d+$/.test(suffix)) return []
      return [{ name, path: join(folder, name), removable: Boolean(pid) && !isRunning(Number(pid)) }]
    })
  }

  oldCopies(): string[] {
    return this.leftovers().filter(({ removable }) => !removable).map(({ name }) => name).sort()
  }

  /** `.corrupt-*` fica: pode ser a única cópia do histórico de outros projetos. Quem decide é a pessoa. */
  cleanOldCopies(): string[] {
    try {
      return this.leftovers().filter(({ path, removable }) => {
        if (!removable) return true
        try { unlinkSync(path); return false } catch { return existsSync(path) }
      }).map(({ name }) => name).sort()
    } catch {
      return [`${basename(this.filePath)}.*`] // sem conseguir olhar a pasta, não dá para dizer que não sobrou nada
    }
  }

  async append(event: DomainEvent): Promise<boolean> {
    const nextSequenceStatement = this.db.prepare('SELECT COALESCE(MAX(sequence), 0) + 1 AS value FROM events')
    nextSequenceStatement.step()
    const nextSequence = Number(nextSequenceStatement.getAsObject().value)
    nextSequenceStatement.free()

    this.db.run(
      'INSERT OR IGNORE INTO events (id, project_id, type, body, occurred_at, sequence) VALUES (?, ?, ?, ?, ?, ?)',
      [event.id, event.projectId, event.type, JSON.stringify(event), event.occurredAt, nextSequence]
    )
    const appended = this.db.getRowsModified() > 0
    if (appended) this.flush()
    return appended
  }
  async list(projectId: string): Promise<DomainEvent[]> {
    const statement = this.db.prepare('SELECT project_id, body FROM events WHERE project_id = ? OR (? = ? AND (project_id IS NULL OR project_id = \'\')) ORDER BY sequence ASC, occurred_at ASC, rowid ASC')
    statement.bind([projectId, projectId, LEGACY_PROJECT_ID])
    const events: DomainEvent[] = []
    while (statement.step()) {
      const row = statement.getAsObject()
      const event = JSON.parse(row.body as string) as DomainEvent
      events.push(normalizeEventProjectId({ ...event, projectId: event.projectId || row.project_id }))
    }
    statement.free()
    return events
  }
}
