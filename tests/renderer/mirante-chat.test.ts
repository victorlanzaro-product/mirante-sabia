import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MiranteLiveBody, MiranteReplyBody } from '../../src/renderer/src/cerrado/MiranteChat'
import { applyMiranteChatEvent, createStampClock, demoChunks, demoMiranteReply, liveText, miranteAnnouncement, NO_BRIDGE_REPLY, retryableMessageId, type MiranteChatMessage } from '../../src/renderer/src/mirante-chat-model'

const noop = () => undefined
const controls = (retryableId?: string, answering = false) => ({ onAction: noop, onRetry: noop, onStop: noop, retryableId, answering })
const reply = (extra: Partial<MiranteChatMessage> = {}): MiranteChatMessage => ({ id: 'r1', from: 'maestro', body: 'Resposta fictícia.', occurredAt: '2026-12-18T10:00:00.000Z', ...extra })

describe('resposta do Mirante chegando aos poucos', () => {
  it('acumula o texto do turno, recomeça numa mensagem nova e some quando termina', () => {
    let live = applyMiranteChatEvent(null, { projectId: 'p', turnId: 't', kind: 'started' }, 'p')
    live = applyMiranteChatEvent(live, { projectId: 'p', turnId: 't', kind: 'text', text: 'Vou ' }, 'p')
    live = applyMiranteChatEvent(live, { projectId: 'p', turnId: 't', kind: 'text', text: 'ver.' }, 'p')
    expect(liveText(live)).toBe('Vou ver.')
    live = applyMiranteChatEvent(live, { projectId: 'p', turnId: 't', kind: 'text', text: 'Pronto.\n```mirante-actions\n{"actions":[', replace: true }, 'p')
    expect(liveText(live)).toBe('Pronto.')
    expect(applyMiranteChatEvent(live, { projectId: 'p', turnId: 't', kind: 'finished', status: 'succeeded' }, 'p')).toBeNull()
  })

  it('só a última mensagem oferece ação: um botão antigo repetiria um pedido já feito', () => {
    const message = reply({ actions: [{ type: 'propose_plan', goal: 'Fixture' }] })
    const html = (latestId?: string) => renderToStaticMarkup(createElement(MiranteReplyBody, { message, controls: { ...controls(), latestId } }))
    expect(html('r1')).toContain('<button')
    expect(html('r2')).not.toContain('<button')
  })

  it('ignora eventos de outro projeto', () => {
    expect(applyMiranteChatEvent(null, { projectId: 'outro', turnId: 't', kind: 'started' }, 'p')).toBeNull()
  })

  it('mostra "pensando", depois o texto, com "Parar" acessível por teclado (Esc)', () => {
    const thinking = renderToStaticMarkup(createElement(MiranteLiveBody, { text: '', onStop: noop }))
    expect(thinking).toContain('Mirante está pensando…')
    expect(thinking).toContain('aria-keyshortcuts="Escape"')
    expect(thinking).toMatch(/<button[^>]*type="button"[^>]*>.*Parar/)
    const writing = renderToStaticMarkup(createElement(MiranteLiveBody, { text: 'Olá', onStop: noop }))
    expect(writing).toContain('Olá')
    expect(writing).toContain('Mirante está escrevendo…')
    // O texto em andamento nunca fica numa região aria-live: o leitor de tela não lê palavra por palavra.
    expect(writing).not.toContain('aria-live')
  })

  it('o painel e a sessão não anunciam o log inteiro; o anúncio sai uma vez no fim', () => {
    const workspace = readFileSync(resolve(process.cwd(), 'src/renderer/src/cerrado/Workspace.tsx'), 'utf8')
    expect(workspace).not.toMatch(/cz-mirante-log" aria-live/)
    expect(workspace).toContain('role="status" aria-live="polite" aria-atomic="true">{props.miranteAnnouncement')
    expect(miranteAnnouncement('succeeded', reply({ actions: [{ type: 'open_office' }] }))).toBe('O Mirante respondeu: Resposta fictícia. Há 1 botão de ação.')
    expect(miranteAnnouncement('failed', reply({ outcome: 'failed', failureReason: 'O Codex pediu login de novo.' }))).toBe('A resposta do Mirante falhou: O Codex pediu login de novo.')
    expect(miranteAnnouncement('stopped')).toBe('Resposta do Mirante interrompida.')
  })
})

describe('botões de ação e falha', () => {
  it('desenha os botões com rótulos do app, como botões de verdade', () => {
    const html = renderToStaticMarkup(createElement(MiranteReplyBody, { message: reply({ actions: [{ type: 'create_agent', suggestion: 'revisor' }, { type: 'open_office' }] }), controls: controls() }))
    expect(html).toContain('>Criar agente: Revisor de código</button>')
    expect(html).toContain('>Abrir o Escritório</button>')
    expect(html.match(/<button type="button"/g)).toHaveLength(2)
  })

  it('falha mantém o texto escrito, mostra o motivo e "Tentar de novo" só na última', () => {
    const failed = reply({ body: 'Estava escrevendo', outcome: 'failed', failureReason: 'O Claude Code parou de responder no meio do caminho.' })
    const html = renderToStaticMarkup(createElement(MiranteReplyBody, { message: failed, controls: controls('r1') }))
    expect(html).toContain('Estava escrevendo')
    expect(html).toContain('O Claude Code parou de responder no meio do caminho.')
    expect(html).toContain('>Tentar de novo</button>')
    expect(renderToStaticMarkup(createElement(MiranteReplyBody, { message: failed, controls: controls('r1', true) }))).not.toContain('Tentar de novo')
    expect(retryableMessageId([failed])).toBe('r1')
    expect(retryableMessageId([failed, { ...reply({ id: 'h2' }), from: 'human' }])).toBeUndefined()
    expect(retryableMessageId([reply()])).toBeUndefined()
  })

  it('interrompida aparece como tal', () => {
    const html = renderToStaticMarkup(createElement(MiranteReplyBody, { message: reply({ body: '', outcome: 'stopped', failureReason: 'Você interrompeu a resposta.' }), controls: controls('r1') }))
    expect(html).toContain('Resposta interrompida.')
  })
})

describe('sem ponte e demonstração', () => {
  it('na web diz com honestidade que a conversa precisa do app desktop', () => {
    expect(NO_BRIDGE_REPLY).toContain('requer o app desktop')
  })

  it('a demonstração responde por roteiro fictício, com botões', () => {
    expect(demoMiranteReply('oi', { agentCount: 0 }).actions).toEqual([{ type: 'create_agent', suggestion: 'desenvolvedor' }, { type: 'create_agent', suggestion: 'revisor' }])
    expect(demoMiranteReply('quem está livre?', { agentCount: 3 }).actions).toEqual([{ type: 'open_office' }])
    expect(demoMiranteReply('Quero uma tela de login', { agentCount: 3 }).actions).toEqual([{ type: 'propose_plan', goal: 'Quero uma tela de login' }])
    expect(demoChunks('um dois  três').join('')).toBe('um dois  três')
  })

  it('a conversa do App não usa mais os comandos fixos', () => {
    const app = readFileSync(resolve(process.cwd(), 'src/renderer/src/App.tsx'), 'utf8')
    expect(app).not.toMatch(/resolveMiranteIntent|handleMiranteIntent|recordMiranteIntent/)
  })
})

describe('relógio da demonstração', () => {
  it('nunca volta no tempo: cada carimbo é posterior ao anterior, mesmo com o relógio real andando para trás', () => {
    const base = Date.parse('2026-12-18T10:00:00.000Z')
    const real = [5_000, 120, 99_999, 3, 3]
    let i = 0
    const stamp = createStampClock(base, () => real[i++])
    const stamps = real.slice(1).map(() => Date.parse(stamp()))
    for (let n = 1; n < stamps.length; n++) expect(stamps[n]).toBeGreaterThan(stamps[n - 1])
    expect(stamps[0]).toBeGreaterThanOrEqual(base)
  })
})
