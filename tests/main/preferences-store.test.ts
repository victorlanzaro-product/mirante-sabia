import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { getNotificationPreferences, loadNotificationPreferences, saveNotificationPreferences } from '../../src/main/preferences-store'

const dirs: string[] = []
const tempPreferences = () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirante-awake-prefs-'))
  dirs.push(dir)
  return join(dir, 'preferences.json')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('preferência de manter o Mac acordado', () => {
  it('liga por padrão, inclusive ao abrir preferências antigas sem o campo', async () => {
    const path = tempPreferences()
    await loadNotificationPreferences(path)
    expect(getNotificationPreferences().keepAwake).toBe(true)

    writeFileSync(path, JSON.stringify({ enabled: false, showBadge: true, mutedProjectIds: [] }))
    expect((await loadNotificationPreferences(path)).keepAwake).toBe(true)
  })

  it('salva e carrega a preferência desligada', async () => {
    const path = tempPreferences()
    await loadNotificationPreferences(path)
    await saveNotificationPreferences({ keepAwake: false })
    expect(getNotificationPreferences().keepAwake).toBe(false)
    expect(JSON.parse(readFileSync(path, 'utf8')).keepAwake).toBe(false)
    expect((await loadNotificationPreferences(path)).keepAwake).toBe(false)
  })
})
