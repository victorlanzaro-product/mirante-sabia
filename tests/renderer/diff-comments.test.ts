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

  it('conteúdo que parece cabeçalho (`+++ `, `--- `) é linha adicionada ou removida, não outro arquivo', () => {
    const lines = diffLines([
      'diff --git a/docs/ficticio.md b/docs/ficticio.md',
      '--- a/docs/ficticio.md',
      '+++ b/docs/ficticio.md',
      '@@ -1,2 +1,3 @@ título',
      ' contexto',
      '--- b/removido.ts',
      '+++ b/falso.ts',
      '+depois',
      'diff --git a/src/b.ts b/src/b.ts',
      '--- a/src/b.ts',
      '+++ b/src/b.ts',
      '@@ -1 +1 @@',
      '-const b = 1',
      '+const b = 2'
    ].join('\n'))

    expect(lines.map((line) => line.kind)).toEqual([
      'meta', 'meta', 'meta', 'meta', 'context', 'removed', 'added', 'added',
      'meta', 'meta', 'meta', 'meta', 'removed', 'added'
    ])
    expect(diffFileForLine(lines, 6)).toBe('docs/ficticio.md')
    expect(diffFileForLine(lines, 7)).toBe('docs/ficticio.md')
    expect(diffFileForLine(lines, 13)).toBe('src/b.ts')
  })

  it('trecho cortado antes do fim não engole o cabeçalho do próximo trecho ou arquivo', () => {
    const lines = diffLines([
      'diff --git a/src/a.ts b/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,9 +1,9 @@',
      '+a',
      '@@ -20,9 +20,9 @@',
      '+b',
      'diff --git a/src/b.ts b/src/b.ts',
      '--- a/src/b.ts',
      '+++ b/src/b.ts'
    ].join('\n'))
    expect(lines.map((line) => line.kind)).toEqual(['meta', 'meta', 'meta', 'added', 'meta', 'added', 'meta', 'meta', 'meta'])
  })

  it('marca de arquivo sem quebra de linha final não conta como linha do trecho', () => {
    const lines = diffLines(['@@ -1 +1 @@', '-a', '\\ No newline at end of file', '+++ b/falso.ts'].join('\n'))
    expect(lines.at(-1)!.kind).toBe('added')
  })

  it('só linhas meta valem como cabeçalho de arquivo', () => {
    expect(diffFileForLine([
      { kind: 'meta', text: '+++ b/src/real.ts' },
      { kind: 'added', text: '+++ b/falso.ts' },
      { kind: 'added', text: '+x' }
    ], 2)).toBe('src/real.ts')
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
