import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { boardColumns, taskStatusText } from '../../src/renderer/src/ade-model'
import { KANBAN_COLUMNS } from '../../src/renderer/src/kanban-model'
import { operationalColumns } from '../../src/renderer/src/operational-projection'
import { stateMeta as operationalStateMeta } from '../../src/renderer/src/operational-state-meta'
import { STAGE_NAMES } from '../../src/renderer/src/stage-names'
import { stateMeta } from '../../src/renderer/src/ui/state-meta'

const RENDERER = 'src/renderer/src'
const OLD_NAMES = /Ideias|Em curso|Em desenvolvimento|\b[Ee]m execução|\b[Ee]m revisão|[Aa]guardando (?:você|sua revisão)|[Gg]ate humano|gate →|Reviewer analisando|Precisa de você|precisa(?:m|ndo) de você|Concluídas|[Dd]espachar fila/
// Comentário não aparece para ninguém: só o resto da linha conta.
const COMMENT_LINE = /^\s*(?:\/\/|\/?\*)/

describe('um nome por etapa', () => {
  it('as três listas de colunas usam os mesmos nomes, na mesma etapa', () => {
    const { queue, doing, review, needsYou, done } = STAGE_NAMES
    expect(KANBAN_COLUMNS.map((column) => column.title)).toEqual([queue, doing, review, needsYou, done])
    expect(operationalColumns.map((column) => column.title)).toEqual([queue, doing, review, needsYou, done])
    expect(boardColumns.map((column) => column.title)).toEqual([queue, doing, review, done])
  })

  it('os ids internos não mudaram', () => {
    expect(KANBAN_COLUMNS.map((column) => column.id)).toEqual(['backlog', 'developing', 'reviewing', 'needs_you', 'done'])
    expect(operationalColumns.map((column) => column.id)).toEqual(['ideas', 'doing', 'review', 'awaiting', 'done'])
    expect(boardColumns.map((column) => column.id)).toEqual(['ideas', 'doing', 'review', 'done'])
  })

  it('o estado do agente e o da tarefa dizem o mesmo que a coluna', () => {
    for (const meta of [stateMeta, operationalStateMeta]) {
      expect([meta.running.label, meta.reviewing.label, meta.needs_you.label]).toEqual(['Trabalhando', 'Revisando', 'Esperando você'])
      expect([meta.delivery_ready.label, meta.blocked.label, meta.failed.label, meta.idle.label]).toEqual(['Entrega pronta', 'Bloqueado', 'Falhou', 'Ocioso'])
    }
    expect(operationalStateMeta.plan_pending.label).toBe('Plano esperando você')
    expect(taskStatusText).toEqual({
      draft: 'rascunho', queued: 'na fila', in_progress: 'trabalhando', failed: 'falhou', in_review: 'revisando', awaiting_human: 'esperando você', completed: 'entregue'
    })
  })

  it('nenhum nome antigo sobra na interface', () => {
    const files = readdirSync(RENDERER, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file))
    expect(files.length).toBeGreaterThan(50)
    const leftovers = files.flatMap((file) => readFileSync(join(RENDERER, file), 'utf8').split('\n')
      .flatMap((line, index) => !COMMENT_LINE.test(line) && OLD_NAMES.test(line) ? [`${file}:${index + 1} ${line.trim().slice(0, 120)}`] : []))
    expect(leftovers).toEqual([])
  })
})
