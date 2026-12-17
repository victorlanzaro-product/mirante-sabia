import { describe, expect, it } from 'vitest'
import { compileAdjustmentReason, diffFileForLine, diffLines } from '../../src/renderer/src/task-review-model'

describe('Comentários por linha no Diff da Revisão', () => {
  it('identifica o arquivo de cada linha a partir dos cabeçalhos do diff unificado', () => {
    const patch = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,2 +1,3 @@',
      ' export const a = 1',
      '+export const b = 2',
      'diff --git a/src/b.ts b/src/b.ts',
      '+++ b/src/b.ts',
      '+export const c = 3'
    ].join('\n')
    const lines = diffLines(patch)

    expect(diffFileForLine(lines, 5)).toBe('src/a.ts')
    expect(diffFileForLine(lines, 8)).toBe('src/b.ts')
  })

  it('compila resumo geral e comentários por trecho em texto estruturado para o Dev', () => {
    const compiled = compileAdjustmentReason('Revisar validações.', [
      { id: 'c1', lineIndex: 5, file: 'src/a.ts', excerpt: '+export const b = 2', body: 'Validar valor negativo.' },
      { id: 'c2', lineIndex: 8, file: 'src/b.ts', excerpt: '+export const c = 3', body: 'Adicionar teste unitário.' }
    ])

    expect(compiled).toContain('Revisar validações.')
    expect(compiled).toContain('Comentários no diff:')
    expect(compiled).toContain('- `src/a.ts` (`+export const b = 2`): Validar valor negativo.')
    expect(compiled).toContain('- `src/b.ts` (`+export const c = 3`): Adicionar teste unitário.')

    expect(compileAdjustmentReason('', [
      { id: 'c1', lineIndex: 5, file: 'src/a.ts', excerpt: '+x', body: 'Ajustar.' }
    ])).toBe('Comentários no diff:\n- `src/a.ts` (`+x`): Ajustar.')
  })
})
