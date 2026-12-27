import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Agent, Evidence, Execution, PullRequestPreview, Task } from '../../src/shared/domain'
import { projectEvents } from '../../src/core/projector'
import { createDemoOfficeEvents } from '../../src/renderer/src/demo-office'
import { contrastRatio } from '../../src/renderer/src/palette'
import { diffCompleteness, latestImplementationId, PATCH_TRUNCATION_MARKER, reviewActions, taskReview, type ReviewInput } from '../../src/renderer/src/task-review-model'
import { reviewAnnouncement, TaskReviewDialog } from '../../src/renderer/src/TaskReviewDialog'

const P = 'project-a'
const at = (n: number) => `2026-12-13T10:${String(n).padStart(2, '0')}:00.000Z`
const task = (id: string, executionIds: string[], projectId = P): Task => ({ id, projectId, title: `Tarefa ${id}`, objective: 'o', acceptanceCriteria: [], dependencyIds: [], assigneeId: 'dev', status: 'in_progress', artifactIds: [], executionIds, createdAt: at(0), updatedAt: at(0) })
const exec = (id: string, taskId: string, extra: Partial<Execution> = {}): Execution => ({ id, projectId: P, taskId, kind: 'implementation', agentId: 'dev', provider: 'codex-cli', status: 'succeeded', attempt: 1, ...extra })
const diffEvidence = (executionId: string, taskId: string, content: string, extra: Partial<Evidence> = {}): Evidence => ({ id: `evidence:${executionId}:git-diff`, projectId: P, taskId, executionId, kind: 'file', label: 'Diff Git · 1 arquivo(s)', content, createdAt: at(5), ...extra })
const agents: Agent[] = [{ id: 'dev', projectId: P, name: 'Dev Um', role: 'developer', runtime: 'codex-cli', status: 'working' }, { id: 'rev', projectId: P, name: 'Revisora', role: 'reviewer', runtime: 'claude-code', status: 'working' }]
const input = (t: Task | undefined, executions: Execution[], evidence: Evidence[] = [], projectId: string | undefined = P): ReviewInput => ({ projectId, task: t, executions, evidence, agents })
const html = (view: NonNullable<ReturnType<typeof taskReview>>) => renderToStaticMarkup(createElement(TaskReviewDialog, { review: view, onClose: () => {} }))

describe('G2 · fixa a implementação certa', () => {
  it('demo 12, tarefa 1: fixa demo-run-1 (implementação) e não a consulta demo-run-5 nem o agente selecionado', () => {
    const state = projectEvents(createDemoOfficeEvents(12))
    const t = state.tasks['demo-task-1']
    const view = taskReview({ projectId: 'project-demo-office', task: t, executions: Object.values(state.executions), evidence: Object.values(state.evidence), agents: Object.values(state.agents) })!
    expect(t.executionIds).toContain('demo-run-5')
    expect(view.execution?.id).toBe('demo-run-1')
    expect(view.execution?.provider).toBe('claude-code')
    expect(view.agentName).toBe(state.agents['demo-agent-1'].name)
    expect(view.state).toEqual({ kind: 'running' })
    expect(view.activity?.target).toBe('src/demo/calculadora.ts')
    expect(html(view)).toContain('Diff disponível ao concluir')
  })

  it('consulta e revisão posteriores não substituem a implementação', () => {
    const t = task('t1', ['i1', 'c1', 'r1'])
    const executions = [exec('i1', 't1'), exec('c1', 't1', { kind: 'consultation', agentId: 'rev' }), exec('r1', 't1', { kind: 'review', agentId: 'rev' })]
    expect(latestImplementationId(t, executions, P)).toBe('i1')
    expect(taskReview(input(t, executions))!.agentName).toBe('Dev Um')
  })

  it('nova tentativa não troca a execução fixada; avisa para fechar e reabrir', () => {
    const t = task('t1', ['i1', 'i2'])
    const executions = [exec('i1', 't1', { commitSha: 'a'.repeat(40) }), exec('i2', 't1', { attempt: 2, status: 'running' })]
    const pinned = taskReview(input(t, executions), 'i1')!
    expect(pinned.execution?.id).toBe('i1')
    expect(pinned.newerAttempt).toBe(true)
    expect(html(pinned)).toContain('Feche e reabra')
    expect(taskReview(input(t, executions))!.execution?.id).toBe('i2')
  })

  it('mostra o motivo e o horário quando a ferramenta pausou a tarefa', () => {
    const pausedTask = { ...task('t1', ['i1']), status: 'queued' as const }
    const view = taskReview(input(pausedTask, [exec('i1', 't1', { status: 'cancelled', error: 'Pausada: limite de uso' })]))!
    const shown = renderToStaticMarkup(createElement(TaskReviewDialog, {
      review: view, onClose: () => {}, pauseNotice: 'Pausada porque o Claude Code atingiu o limite. Volta às 15:00.'
    }))
    expect(view.state).toEqual({ kind: 'paused' })
    expect(reviewAnnouncement(view)).toBe('Tarefa pausada por limite de uso; ela continua na fila.')
    expect(shown).toContain('Pausada porque o Claude Code atingiu o limite. Volta às 15:00.')
    expect(shown).toContain('A tentativa foi pausada por limite de uso. A tarefa continua na fila.')
    expect(shown).not.toContain('Falha registrada ao preparar ou executar a entrega.')
    expect(shown).not.toContain('Motivo registrado: Pausada: limite de uso')
  })

  it('mantém outros cancelamentos no estado de falha', () => {
    const view = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { status: 'cancelled', error: 'Cancelada pelo usuário' })]))!
    expect(view.state).toMatchObject({ kind: 'failed', reason: 'Cancelada pelo usuário' })
  })

  it('empate de horário usa a ordem registrada em task.executionIds, não a do array', () => {
    const t = task('t1', ['i2', 'i1'])
    expect(latestImplementationId(t, [exec('i2', 't1', { startedAt: at(1) }), exec('i1', 't1', { startedAt: at(1) })], P)).toBe('i1')
  })

  it('sem implementação: informa os tipos que existem, sem atribuir diff', () => {
    const view = taskReview(input(task('t1', ['c1']), [exec('c1', 't1', { kind: 'consultation' })]))!
    expect(view.state).toEqual({ kind: 'no_implementation', otherKinds: ['consultation'] })
    expect(html(view)).toContain('Há consulta, que não escreve diff')
  })
})

describe('G2 · modo da cópia e SHAs só como registrados', () => {
  it.each([
    [{ isolation: 'git_worktree' as const }, 'Separada para esta tarefa'],
    [{ isolation: 'shared' as const }, 'Compartilhada'],
    [{}, 'Não informado']
  ])('%o → %s, sem inventar branch ou main', (extra, label) => {
    const view = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', extra)]))!
    expect(view.workspaceMode).toBe(label)
    const markup = html(view)
    expect(markup).toContain('Base indisponível')
    expect(markup).not.toMatch(/branch (atual|main)|\bmain\b/i)
  })

  it('SHA abreviado com o valor integral acessível', () => {
    const base = '1234567890abcdef1234567890abcdef12345678'
    const markup = html(taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { isolation: 'git_worktree', isolationBaseSha: base })]))!)
    expect(markup).toContain('>1234567<')
    expect(markup).toContain(`title="${base}"`)
  })
})

describe('teste salvo que o app não rodou nesta entrega', () => {
  const notRun = 'O app não rodou o teste nesta entrega.'
  const appResult: Evidence = { id: 'evidence:i1:verification:0', projectId: P, taskId: 't1', executionId: 'i1', kind: 'test', label: 'Teste do projeto', command: 'npm test', status: 'ok', exitCode: 0, content: 'ok', createdAt: at(4) }
  const diff = diffEvidence('i1', 't1', 'diff --git a/a.ts b/a.ts\n+ok')
  const build = (evidence: Evidence[], verificationCommand: string | undefined, status: Execution['status'] = 'succeeded') =>
    taskReview({ ...input(task('t1', ['i1']), [exec('i1', 't1', { status, isolation: 'git_worktree', commitSha: 'c'.repeat(40) })], evidence), verificationCommand })!
  it('com comando salvo e sem resultado do app, avisa', () => {
    const view = build([diff], 'npm test')
    expect(view.verificationNotRun).toBe(true)
    expect(html(view)).toContain(notRun)
  })
  it('com resultado do app, sem comando salvo ou execução ainda aberta, não avisa', () => {
    expect(build([diff, appResult], 'npm test').verificationNotRun).toBeFalsy()
    expect(html(build([diff, appResult], 'npm test'))).not.toContain(notRun)
    expect(build([diff], undefined).verificationNotRun).toBeFalsy()
    expect(build([diff], '   ').verificationNotRun).toBeFalsy()
    expect(build([diff], 'npm test', 'running').verificationNotRun).toBeFalsy()
  })
})

describe('revisão: resultado do app antes dos comandos do agente', () => {
  const agentFail: Evidence = { id: 'evidence:i1:command:1', projectId: P, taskId: 't1', executionId: 'i1', kind: 'test', label: 'Comando executado', command: 'npm test -- --watch', status: 'error', exitCode: 1, content: 'falhou no agente', createdAt: at(3) }
  const appOk: Evidence = { id: 'evidence:i1:verification:0', projectId: P, taskId: 't1', executionId: 'i1', kind: 'test', label: 'Teste do projeto', command: 'npm test', status: 'ok', exitCode: 0, content: 'passou no app', createdAt: at(4) }
  const diff = diffEvidence('i1', 't1', 'diff --git a/a.ts b/a.ts\n+ok')
  const view = (evidence: Evidence[]) => taskReview({ ...input(task('t1', ['i1']), [exec('i1', 't1', { isolation: 'git_worktree', commitSha: 'c'.repeat(40) })], evidence), verificationCommand: 'npm test' })!
  it('com resultado do app: ele vem primeiro e a falha do agente aparece num grupo separado', () => {
    const v = view([agentFail, appOk, diff])
    expect(v.verifications.map((item) => item.id)).toEqual(['evidence:i1:verification:0', 'evidence:i1:command:1'])
    expect(v.verifications.map((item) => item.source)).toEqual(['app', 'agent'])
    const markup = html(v)
    expect(markup.indexOf('Teste do projeto, rodado pelo app')).toBeGreaterThan(-1)
    expect(markup.indexOf('Teste do projeto, rodado pelo app')).toBeLessThan(markup.indexOf('Comandos do agente'))
    expect(markup.indexOf('passou no app')).toBeLessThan(markup.indexOf('Comandos do agente'))
    expect(markup.indexOf('falhou no agente')).toBeGreaterThan(markup.indexOf('Comandos do agente'))
    expect(markup).toContain('falhou')
  })
  it('sem resultado do app mantém a lista como hoje', () => {
    const markup = html(view([agentFail, diff]))
    expect(markup).toContain('Verificações registradas (1)')
    expect(markup).not.toContain('Comandos do agente')
    expect(markup).not.toContain('rodado pelo app')
  })
})

describe('G2 · estados e evidência da mesma execução', () => {
  it('em execução com commit já registrado: mostra o SHA e diz que a comparação não chegou', () => {
    const view = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { status: 'running', commitSha: 'b'.repeat(40) })]))!
    expect(view.state.kind).toBe('running')
    expect(html(view)).toContain('a comparação ainda não chegou')
  })

  it('exibe evidências de verificação e parecer do Reviewer no diálogo de revisão', () => {
    const t = task('t1', ['i1'])
    const testEv: Evidence = {
      id: 'evidence:i1:command:1', projectId: P, taskId: 't1', executionId: 'i1', kind: 'test',
      label: 'Comando executado', command: 'npm test', content: '12 passed', status: 'ok', exitCode: 0, createdAt: at(4)
    }
    const diffEv = diffEvidence('i1', 't1', 'diff --git a/a.ts b/a.ts\n+ok')
    const view = taskReview({
      ...input(t, [exec('i1', 't1', { isolation: 'git_worktree', commitSha: 'c'.repeat(40) })], [testEv, diffEv]),
      events: [{
        id: 'ev-rev-1', type: 'review.completed', projectId: P, actorId: 'rev', correlationId: 'r1', occurredAt: at(6),
        payload: { taskId: 't1', subjectExecutionId: 'i1', approved: true, notes: 'Critérios verificados com testes verdes.' }
      }]
    })!
    expect(view.verifications).toHaveLength(1)
    expect(view.reviewerVerdict).toMatchObject({ approved: true, notes: 'Critérios verificados com testes verdes.' })
    const markup = html(view)
    expect(markup).toContain('Parecer do Revisor: Aprovado')
    expect(markup).toContain('Critérios verificados com testes verdes.')
    expect(markup).toContain('Verificações registradas (1)')
    expect(markup).toContain('npm test')
    expect(markup).toContain('12 passed')
  })

  it('evidência de outra execução, tarefa ou projeto é ignorada; a tardia da execução fixada é aceita', () => {
    const t = task('t1', ['i1'])
    const executions = [exec('i1', 't1')]
    const foreign = [
      diffEvidence('i9', 't1', '+outra execução'),
      diffEvidence('i1', 't2', '+outra tarefa'),
      diffEvidence('i1', 't1', '+outro projeto', { projectId: 'project-b' }),
      { ...diffEvidence('i1', 't1', '+id errado'), id: 'evidence:i1:summary' }
    ]
    const before = taskReview(input(t, executions, foreign))!
    expect(before.state).toEqual({ kind: 'no_diff', shared: false })
    expect(html(before)).toContain('Ausência de diff não significa zero mudanças')
    const late = taskReview(input(t, executions, [...foreign, diffEvidence('i1', 't1', ' 1 file changed\n\n+certa')]), 'i1')!
    expect(late.state.kind).toBe('diff')
    expect(html(late)).toContain('+certa')
    expect(html(late)).not.toContain('outra')
  })

  it('projeto do painel diferente do projeto da tarefa: nada é mostrado', () => {
    expect(taskReview(input(task('t1', ['i1'], 'project-b'), [exec('i1', 't1')]))).toBeUndefined()
    expect(taskReview(input(task('t1', ['i1']), [exec('i1', 't1')], [], ''))).toBeUndefined()
  })

  it('duas tarefas simultâneas ficam separadas', () => {
    const executions = [exec('i1', 't1', { status: 'running' }), exec('i2', 't2')]
    const evidence = [diffEvidence('i2', 't2', '+só da t2')]
    expect(taskReview(input(task('t1', ['i1']), executions, evidence))!.state.kind).toBe('running')
    expect(html(taskReview(input(task('t2', ['i2']), executions, evidence))!)).toContain('+só da t2')
  })

  it('compartilhada sem Git: sucesso sem evidência não vira "sem mudanças"', () => {
    const view = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { isolation: 'shared' })]))!
    expect(view.state).toEqual({ kind: 'no_diff', shared: true })
    expect(html(view)).not.toMatch(/sem mudanças|0 arquivo/i)
  })

  it('falha registrada mostra o motivo; permissão só quando o motivo diz', () => {
    const fail = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { status: 'failed', error: 'Não foi possível preparar a entrega isolada: conflito' })]))!
    expect(fail.state).toMatchObject({ kind: 'failed', permission: false })
    expect(html(fail)).toContain('Motivo registrado: Não foi possível preparar a entrega isolada')
    const denied = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { status: 'failed', error: 'EACCES: permission denied, open' })]))!
    expect(denied.state).toMatchObject({ kind: 'failed', permission: true })
    expect(reviewAnnouncement(denied)).toBe('Falha registrada por falta de permissão.')
  })
})

describe('G2 · limites da evidência', () => {
  const patch60k = `${'+'.repeat(60_000)}\n${PATCH_TRUNCATION_MARKER}`
  it('marcador do corte de 60.000 → Diff parcial antes do código', () => {
    const markup = html(taskReview(input(task('t1', ['i1']), [exec('i1', 't1')], [diffEvidence('i1', 't1', ` 1 file changed\n\n${patch60k}`)]))!)
    expect(markup.indexOf('Diff parcial')).toBeGreaterThan(-1)
    expect(markup.indexOf('Diff parcial')).toBeLessThan(markup.indexOf('<pre'))
  })

  it('corte agregado de 64.000 esconde o marcador → Prévia possivelmente incompleta', () => {
    const aggregated = `${'x'.repeat(5_000)}\n\n${patch60k}`.slice(0, 64_000) + '…'
    expect(aggregated).not.toContain(PATCH_TRUNCATION_MARKER)
    expect(diffCompleteness(aggregated)).toBe('possibly_incomplete')
    expect(html(taskReview(input(task('t1', ['i1']), [exec('i1', 't1')], [diffEvidence('i1', 't1', aggregated)]))!)).toContain('Prévia possivelmente incompleta')
  })

  it('binário e rename aparecem como o texto registrado; conteúdo não confiável vira texto', () => {
    const content = ' img.png | Bin 0 -> 10 bytes\n\ndiff --git a/a.ts b/b.ts\nrename from a.ts\nrename to b.ts\nBinary files /dev/null and b/img.png differ\n+<img src=x onerror=alert(1)><script>x</script>'
    const view = taskReview(input(task('t1', ['i1']), [exec('i1', 't1')], [diffEvidence('i1', 't1', content)]))!
    expect(view.state).toMatchObject({ kind: 'diff', completeness: 'as_recorded' })
    const markup = html(view)
    expect(markup).toContain('rename from a.ts')
    expect(markup).toContain('Binary files /dev/null and b/img.png differ')
    expect(markup).not.toContain('<script>')
    expect(markup).not.toContain('<img')
    expect(markup).toContain('&lt;script&gt;')
    expect(markup).not.toMatch(/completo/i)
  })
})

describe('G2 · fronteira e acessibilidade', () => {
  const files = ['src/renderer/src/task-review-model.ts', 'src/renderer/src/TaskReviewDialog.tsx'].map((path) => readFileSync(path, 'utf8'))
  it('painel não chama Main, rede, shell nem injeta HTML', () => {
    for (const source of files) expect(source).not.toMatch(/window\.mirante|ipcRenderer|fetch\(|child_process|dangerouslySetInnerHTML|commands\.|events\.list/)
  })
  it('painel não importa a ponte do Main', () => {
    for (const source of files) expect(source).not.toMatch(/shared\/bridge|preload/)
  })
  it('diálogo nomeado, estado anunciado sem o diff, região rolável focável', () => {
    const markup = html(taskReview(input(task('t1', ['i1']), [exec('i1', 't1')], [diffEvidence('i1', 't1', '+a\n-b')]))!)
    expect(markup).toContain('role="dialog"')
    expect(markup).toContain('aria-modal="true"')
    expect(markup).toContain('aria-labelledby="task-review-title"')
    expect(markup).toMatch(/role="status"[^>]*>Diff registrado\.</)
    expect(markup).toContain('tabindex="0" role="region"')
    expect(markup).toContain('Linhas com + foram adicionadas; linhas com − foram removidas.')
  })
  it('cores do painel passam AA', () => {
    const pairs: Array<[string, string, number]> = [
      ['#f5f7fc', '#141d31', 4.5], ['#b4c2d9', '#141d31', 4.5], ['#f5f7fc', '#10182b', 4.5], ['#b4c2d9', '#10182b', 4.5],
      ['#8ec5ff', '#10182b', 4.5], ['#ff9db4', '#10182b', 4.5], ['#ffffff', '#1f7a4d', 4.5], ['#f5f7fc', '#141d31', 3]
    ]
    for (const [fg, bg, min] of pairs) expect(contrastRatio(fg, bg), `${fg} sobre ${bg}`).toBeGreaterThanOrEqual(min)
  })
  it('CSS do painel não anima', () => {
    const css = readFileSync('src/renderer/src/ade.css', 'utf8')
    const block = css.slice(css.indexOf('G2 · Revisar tarefa'))
    expect(block).not.toMatch(/transition|animation/)
    expect(block).toContain('.task-review h2 { margin: 0; font-size: 17px; color: var(--ade-text); }')
  })
})

describe('aprovar exige diff visível em worktree Git', () => {
  const decision = { busy: false, onDecide: () => {} }
  const htmlWithDecision = (view: NonNullable<ReturnType<typeof taskReview>>) =>
    renderToStaticMarkup(createElement(TaskReviewDialog, { review: view, onClose: () => {}, decision }))

  it('git_worktree sem diff registrado desabilita Aprovar entrega, explica o porquê e mantém Pedir ajustes', () => {
    const view = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { isolation: 'git_worktree', commitSha: 'a'.repeat(40) })]))!
    const markup = htmlWithDecision(view)
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Aprovar entrega<\/button>/)
    expect(markup).toMatch(/<button type="button" aria-describedby="review-adjust-notice">Pedir ajustes<\/button>/)
    expect(markup).toMatch(/Não é possível aprovar/i)
  })

  it('git_worktree sem commit (terminou sem alterar arquivo) bloqueia Aprovar entrega e orienta Pedir ajustes', () => {
    const view = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { isolation: 'git_worktree' })]))!
    const markup = htmlWithDecision(view)
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Aprovar entrega<\/button>/)
    expect(markup).toMatch(/<button type="button" aria-describedby="review-adjust-notice">Pedir ajustes<\/button>/)
    expect(markup).toMatch(/nenhum commit/i)
  })

  it('git_worktree com evidência de diff vazia trata como sem diff utilizável e desabilita Aprovar entrega', () => {
    const view = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { isolation: 'git_worktree', commitSha: 'a'.repeat(40) })], [diffEvidence('i1', 't1', '   \n  ')]))!
    expect(view.state.kind).toBe('no_diff')
    const markup = htmlWithDecision(view)
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Aprovar entrega<\/button>/)
    expect(markup).toMatch(/<button type="button" aria-describedby="review-adjust-notice">Pedir ajustes<\/button>/)
    expect(markup).toMatch(/vazio/i)
  })

  it('git_worktree com diff cortado continua aprovável com o aviso de diff parcial', () => {
    const patch60k = `${'+'.repeat(60_000)}\n${PATCH_TRUNCATION_MARKER}`
    const view = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { isolation: 'git_worktree', commitSha: 'a'.repeat(40) })], [diffEvidence('i1', 't1', ` 1 file\n\n${patch60k}`)]))!
    const markup = htmlWithDecision(view)
    expect(markup).toMatch(/<button type="button" class="is-primary">Aprovar entrega<\/button>/)
    expect(markup).toContain('Diff parcial')
  })

  it('projeto sem Git (shared) permite Aprovar entrega com aviso de ausência de diff', () => {
    const view = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { isolation: 'shared' })]))!
    const markup = htmlWithDecision(view)
    expect(markup).toMatch(/<button type="button" class="is-primary">Aprovar entrega<\/button>/)
    expect(markup).toMatch(/Projeto sem Git.*não há diff para conferir/i)
  })
})

it('explica tarefa rápida sem teste nem parecer',()=>{
  const view=taskReview(input({...task('t',['i']),mode:'quick'},[exec('i','t')]))!
  expect(view.quick).toBe(true)
  expect(html(view)).toContain('Modo Rápido: sem revisão de IA. Confira o diff antes de aprovar.')
  expect(html(view)).toContain('Este projeto não tem teste automático.')
  expect(html(view)).not.toContain('Parecer do Reviewer')
})

describe('continuação no terminal e editores', () => {
  const view = taskReview(input(task('t1', ['i1']), [exec('i1', 't1', { status: 'failed', isolation: 'git_worktree', workspacePath: '/pasta-ficticia' })]))!

  it('só mostra Continuar no terminal quando o Main confirma a retomada', () => {
    const hidden = html(view)
    expect(hidden).not.toContain('Continuar no terminal')
    const shown = renderToStaticMarkup(createElement(TaskReviewDialog, {
      review: view, onClose: () => {}, continuation: { allowed: true, onContinue: () => {} }
    }))
    expect(shown).toContain('Continuar no terminal')
  })

  it('oferece apenas os editores informados pelo Main e envia só o id escolhido', () => {
    const opened: string[] = []
    const shown = renderToStaticMarkup(createElement(TaskReviewDialog, {
      review: view, onClose: () => {},
      folder: { editors: [{ id: 'cursor', label: 'Cursor' }, { id: 'folder', label: 'Abrir pasta' }], onOpen: (editor) => opened.push(editor) }
    }))
    expect(shown).toContain('Abrir pasta desta tarefa')
    expect(shown).toContain('Cursor')
    expect(shown).toContain('Abrir pasta</button>')
    expect(opened).toEqual([])
  })
})

describe('reviewActions · uma ação principal por estado', () => {
  const run = (extra: Partial<Execution> = {}) => ({ execution: exec('i1', 't1', extra) })
  const github = { opening: false, preview: { hasGitHub: true } as PullRequestPreview }
  const pullRequest = { number: 12, url: 'https://github.com/ficticio/app/pull/12', branch: 'mirante/entrega', baseBranch: 'main', state: 'open' as const, openedAt: at(1) }

  it('pendente: aprovar é a principal; com GitHub, abrir o PR toma o lugar e aprovar vira secundária', () => {
    expect(reviewActions(run(), { pending: true, commentCount: 2 })).toEqual({
      primary: { id: 'approve', label: 'Aprovar entrega' }, secondary: [{ id: 'adjust', label: 'Pedir ajustes (2)' }], close: { label: 'Fechar' }
    })
    const online = reviewActions(run(), { pending: true, publish: github })
    expect(online.primary).toEqual({ id: 'open_pr', label: 'Aprovar e abrir PR' })
    expect(online.secondary.map((item) => item.label)).toEqual(['Só aprovar', 'Pedir ajustes'])
  })

  it('pendente e ainda conferindo o GitHub: espera em vez de oferecer uma ação que vai trocar', () => {
    const waiting = { opening: false, checking: true }
    expect(reviewActions(run(), { pending: true, integrableBranch: 'main', publish: waiting }).primary).toEqual({ id: 'approve', label: 'Conferindo o projeto…' })
    expect(reviewActions(run(), { pending: true, integrableBranch: 'main', publish: { opening: false, checking: false } }).primary).toEqual({ id: 'approve_integrate', label: 'Aprovar e integrar em main' })
  })

  it('aprovada e não integrada: integrar, ou abrir PR quando há GitHub', () => {
    expect(reviewActions(run(), { approved: true, integrationReady: true, integrableBranch: 'main' }).primary).toEqual({ id: 'integrate', label: 'Integrar em main' })
    expect(reviewActions(run(), { approved: true, integrationReady: true, publish: github }).primary).toEqual({ id: 'open_pr', label: 'Abrir PR' })
    expect(reviewActions(run(), { approved: true }).primary).toBeUndefined()
  })

  it('com PR aberto, devolvida ou só leitura não há principal', () => {
    const open = reviewActions(run({ pullRequest }), { approved: true, integrationReady: true, publish: github })
    expect(open.primary).toBeUndefined()
    expect(open.secondary.map((item) => item.id)).toEqual(['visit_pr', 'refresh_pr'])
    expect(reviewActions(run(), { canContinue: true })).toEqual({ secondary: [{ id: 'continue', label: 'Continuar no terminal' }], close: { label: 'Fechar' } })
    expect(reviewActions(run()).primary).toBeUndefined()
  })

  it('correção de um PR aberto: atualizar o PR é a principal', () => {
    const publish = { opening: false, preview: { hasGitHub: true, updates: { number: 12, url: pullRequest.url } } as PullRequestPreview }
    expect(reviewActions(run({ pullRequest }), { pending: true, publish }).primary?.label).toBe('Aprovar e atualizar PR #12')
  })
})
