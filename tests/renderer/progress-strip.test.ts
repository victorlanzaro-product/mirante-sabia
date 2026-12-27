import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Execution } from '../../src/shared/domain'
import { CurrentRequest } from '../../src/renderer/src/cerrado/CurrentRequest'
import { formatFailureReason } from '../../src/renderer/src/failure-message'
import { failureCause, failureHelp } from '../../src/renderer/src/failure-help-model'
import { renderInlineMarkdown } from '../../src/renderer/src/inline-markdown'
import type { OperationalRequest } from '../../src/renderer/src/operational-projection'
import { progressStrip } from '../../src/renderer/src/progress-strip-model'

const P = 'projeto-ficticio'
const agent = (id: string, name: string) => ({ id, projectId: P, name, role: 'developer', runtime: 'claude-code', status: 'idle' })
const task = (id: string, status: string, extra = {}) => ({ id, projectId: P, title: `Tarefa ${id}`, status, assigneeId: 'dev', ...extra })
const run = (kind: Execution['kind'], extra = {}) => ({ id: `run-${kind}`, projectId: P, taskId: 'a', agentId: kind === 'review' ? 'rev' : 'dev', kind, provider: 'claude-code', model: 'claude-haiku-5-5', status: 'running', ...extra })
const state = (input: { tasks?: object[]; runs?: object[]; route?: boolean }) => ({
  agents: { dev: agent('dev', 'Desenvolvedor'), rev: agent('rev', 'Revisor') },
  tasks: Object.fromEntries((input.tasks ?? []).map((item) => [(item as { id: string }).id, item])),
  executions: Object.fromEntries((input.runs ?? []).map((item) => [(item as { id: string }).id, item])),
  connections: input.route ? { r: { id: 'r', projectId: P, sourceId: 'dev', targetId: 'rev', kind: 'reviews' } } : {}
}) as never
const request = (kind: OperationalRequest['kind'], extra = {}) => ({ id: `${kind}:1`, kind, agentId: 'dev', taskId: 'a', label: 'execução falhou', since: '', targetId: '1', target: { type: 'execution', executionId: '1' }, needsYou: { action: 'view_error' }, ...extra }) as never as OperationalRequest

describe('faixa Agora, Próximo e Você', () => {
  it('projeto sem trabalho não mostra a faixa', () => expect(progressStrip(state({}), [], P)).toBeUndefined())

  it('diz quem trabalha, com ferramenta e modelo, e quem confere depois', () => {
    expect(progressStrip(state({ tasks: [task('a', 'in_progress')], runs: [run('implementation')], route: true }), [], P))
      .toEqual({ now: 'Desenvolvedor trabalha em “Tarefa a” · Claude Code · claude-haiku-5-5', next: 'Revisor confere a entrega', you: 'Nada a fazer por enquanto', needsYou: false })
  })

  it('no Rápido e sem revisor, a próxima etapa é você', () => {
    expect(progressStrip(state({ tasks: [task('a', 'in_progress', { mode: 'quick' })], runs: [run('implementation')], route: true }), [], P)?.next).toBe('Você revisa a entrega')
    expect(progressStrip(state({ tasks: [task('a', 'in_progress')], runs: [run('implementation')] }), [], P)?.next).toBe('Você revisa a entrega')
    // Plano aprovado sem revisor, mesmo com um revisor ligado ao agente.
    expect(progressStrip(state({ tasks: [task('a', 'in_progress', { skipReview: true })], runs: [run('implementation')], route: true }), [], P)?.next).toBe('Você revisa a entrega')
    expect(progressStrip(state({ tasks: [task('a', 'in_review')], runs: [run('review')] }), [], P)?.next).toBe('Você decide sobre a entrega')
  })

  it('sem modelo escolhido, não adivinha o nome', () => {
    expect(progressStrip(state({ tasks: [task('a', 'in_progress')], runs: [run('implementation', { model: undefined })] }), [], P)?.now).toContain('modelo padrão do Claude Code')
  })

  it('pedido pendente nunca convive com "Nada a fazer"', () => {
    for (const kind of ['permission', 'delivery_approval', 'delivery_integration', 'plan', 'failure', 'block', 'start_task', 'ci_fix', 'session'] as const) {
      const strip = progressStrip(state({ tasks: [task('a', 'queued')] }), [request(kind), request('plan')], P)!
      expect(strip.you).not.toContain('Nada a fazer')
      expect(strip.you).toContain('e mais 1')
      expect(strip.needsYou).toBe(true)
    }
  })

  it('ignora trabalho de outro projeto', () => {
    expect(progressStrip(state({ tasks: [{ ...task('a', 'in_progress'), projectId: 'outro' }], runs: [{ ...run('implementation'), projectId: 'outro' }] }), [], P)).toBeUndefined()
  })
})

describe('falha que se explica no próprio pedido', () => {
  const render = (failureInfo?: () => object) => renderToStaticMarkup(createElement(CurrentRequest, {
    requests: [request('failure', { detail: 'O tempo máximo acabou.' })], focus: { id: 'dev', name: 'Dev', sprite: '', state: 'failed' }, agents: [], workingCount: 0,
    requestAction: { failure: 'Ver erro' } as never, onOpenRequest: () => {}, failureInfo: failureInfo as never
  }))
  it('mostra o que houve, o que fazer, tentar de novo e o texto original recolhido', () => {
    const html = render(() => ({ technical: 'exit 1', retry: () => {} }))
    for (const text of ['O que houve', 'O tempo máximo acabou.', 'O que fazer', 'aumente o tempo máximo', 'Tentar de novo', 'Detalhes técnicos', 'exit 1']) expect(html).toContain(text)
    expect(html).not.toContain('<details open')
  })
  it('só oferece tentar de novo quando a tarefa pode recomeçar', () => expect(render(() => ({}))).not.toContain('Tentar de novo</button>'))
  it('modelo inexistente diz qual e onde trocar', () => {
    const detail = formatFailureReason("There's an issue with the selected model (modelo-ficticio). It may not exist or you may not have access to it. Run --model to pick a different model.")!
    expect(detail).toBe('O modelo “modelo-ficticio” não existe ou a sua conta não tem acesso a ele.')
    expect(failureHelp(detail)).toContain('Time e agentes')
  })
  it('erro em inglês não vai cru para o cartão; português passa como veio', () => {
    expect(failureCause('The request failed with an unknown error, please try again')).toContain('erro em inglês')
    expect(failureCause('O teste do projeto falhou.')).toBe('O teste do projeto falhou.')
    expect(failureCause('npm test exited with code 1')).toBe('npm test exited with code 1')
  })
  it('sem motivo registrado, não inventa a causa', () => expect(failureHelp()).toBe('Tente de novo. Se repetir, os detalhes técnicos ajudam a entender a causa.'))
})

describe('respostas formatadas', () => {
  const html = (text: string) => renderToStaticMarkup(createElement('div', null, renderInlineMarkdown(text)))
  it('título, lista numerada e bloco de código', () => {
    expect(html('## Plano\n1. Um\n2. **Dois**\n\n```ts\nconst a = "<b>"\n- não é lista\n```'))
      .toBe('<div><strong class="md-title">Plano</strong><ol><li>Um</li><li><strong>Dois</strong></li></ol><pre tabindex="0"><code>const a = &quot;&lt;b&gt;&quot;\n- não é lista</code></pre></div>')
  })
  it('bloco sem fechamento ainda aparece, e lista que troca de tipo não se mistura', () => {
    expect(html('```\nx')).toContain('<code>x</code>')
    expect(html('- a\n3. b')).toBe('<div><ul><li>a</li></ul><ol start="3"><li>b</li></ol></div>')
  })
})
