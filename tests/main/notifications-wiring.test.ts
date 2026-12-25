import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('Avisos do sistema na abertura do app', () => {
  it('liga os avisos uma vez só: duas ligações dobram cada aviso e apagam o ouvinte de preferências', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/main/index.ts'), 'utf8')
    expect(source.match(/^\s*(?:const attention = )?startAttentionNotifications\(/gm)).toHaveLength(1)
    expect(source).toMatch(/^\s*(?:const attention = )?startAttentionNotifications\([\s\S]{0,200}keepAwakeManager\?\.update/m)
  })
})
