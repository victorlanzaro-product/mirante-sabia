import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AGENT_SUGGESTIONS, suggestAnimal } from '../../src/renderer/src/agent-suggestions'
import { AgentCreateForm } from '../../src/renderer/src/cerrado/AgentCreateForm'
import { miranteSprite, spriteForPose, type CastMember } from '../../src/renderer/src/cerrado/cast'
import { MiranteAgentPrompt } from '../../src/renderer/src/cerrado/MiranteWelcome'
import { OfficeScene, type SceneSeat } from '../../src/renderer/src/cerrado/OfficeScene'
import type { ToolDetection } from '../../src/shared/tool-detection'

const noop = () => {}
const ready = (provider: ToolDetection['provider']): ToolDetection => ({ provider, state: 'ready', checkedAt: '2026-12-18T10:00:00.000Z', nextAction: 'Nada a fazer.' })
const seat = (agentId: string, castSeat: number, mirante = false): SceneSeat => {
  const animal = mirante ? 'mirante' : 'capivara'
  const member: CastMember = { agentId, animal, sprite: mirante ? miranteSprite : spriteForPose(animal, 'trabalhando'), mirante, seat: castSeat }
  return { member, name: mirante ? 'Mirante' : `Agente ${castSeat}`, state: 'idle' }
}

describe('agentes sugeridos', () => {
  it('são os 5 combinados, cada um com instruções completas e bicho próprio', () => {
    expect(AGENT_SUGGESTIONS.map((item) => [item.name, item.animal, item.role])).toEqual([
      ['Desenvolvedor', 'onca-pintada', 'developer'],
      ['Revisor de código', 'coruja', 'reviewer'],
      ['Testes', 'tatu-bola', 'developer'],
      ['Interface', 'arara-azul', 'developer'],
      ['Documentação', 'tamandua', 'developer']
    ])
    for (const item of AGENT_SUGGESTIONS) expect(item.instructions.split('\n').length).toBeGreaterThanOrEqual(5)
  })

  it('sugere um bicho livre, preferindo o da sugestão', () => {
    expect(suggestAnimal([], 'coruja')).toBe('coruja')
    expect(suggestAnimal(['coruja'], 'coruja')).toBe('capivara')
    expect(suggestAnimal(['capivara', 'arara-azul'])).toBe('onca-pintada')
  })
})

describe('gaveta Novo agente', () => {
  it('começa oferecendo as sugestões ou em branco', () => {
    const html = renderToStaticMarkup(createElement(AgentCreateForm, { usedAnimals: [], detections: null, busy: false, onSubmit: noop, onCancel: noop }))
    for (const item of AGENT_SUGGESTIONS) expect(html).toContain(`<strong>${item.name}</strong>`)
    expect(html).toContain('<strong>Em branco</strong>')
    expect(html).not.toContain('Instruções')
  })

  it('aberta com uma sugestão, vem preenchida e editável, sem perguntar papel', () => {
    const html = renderToStaticMarkup(createElement(AgentCreateForm, { usedAnimals: [], detections: [ready('codex-cli')], busy: false, initialSuggestionId: 'revisor', onSubmit: noop, onCancel: noop }))
    expect(html).toContain('value="Revisor de código"')
    expect(html).toContain('Você é o revisor de código do time.')
    expect(html).toContain('aria-checked="true" class="is-selected" title="Coruja"')
    expect(html).toMatch(/<option value="codex-cli" selected="">Codex<\/option>/)
    expect(html).not.toContain('Claude Code')
    expect(html).not.toContain('Cursor')
    expect(html).not.toMatch(/papel|reviewer|developer/i)
  })

  it('só oferece provedores prontos que podem editar; mantém Claude/Codex disponíveis', () => {
    const html = renderToStaticMarkup(createElement(AgentCreateForm, {
      usedAnimals: [],
      detections: [
        ready('codex-cli'),
        { provider: 'claude-code', state: 'missing', checkedAt: '2026-12-18T10:00:00.000Z', nextAction: 'Instale o Claude Code.' },
        ready('cursor-agent')
      ],
      busy: false,
      initialSuggestionId: 'desenvolvedor',
      onSubmit: noop,
      onCancel: noop
    }))
    expect(html).toContain('<option value="codex-cli" selected="">Codex</option>')
    expect(html).not.toContain('<option value="cursor-agent"')
    expect(html).not.toContain('<option value="claude-code"')
  })

  it('com só Cursor pronto, explica o limite e abre Ferramentas locais', () => {
    const html = renderToStaticMarkup(createElement(AgentCreateForm, {
      usedAnimals: [], detections: [ready('cursor-agent')], busy: false, initialSuggestionId: 'desenvolvedor',
      onSubmit: noop, onCancel: noop, onOpenTools: noop
    }))
    expect(html).toContain('O Cursor está pronto para conversar e ler, mas não pode editar')
    expect(html).toContain('conecte Claude ou Codex')
    expect(html).toContain('Abrir ferramentas locais')
    expect(html).not.toContain('<option value="cursor-agent"')
    expect(html).toContain('<button type="submit" class="is-primary" disabled="">Criar agente</button>')
  })

  it('sem ferramenta pronta, bloqueia a criação e oferece abrir Ferramentas locais', () => {
    const html = renderToStaticMarkup(createElement(AgentCreateForm, { usedAnimals: [], detections: [], busy: false, initialSuggestionId: 'desenvolvedor', onSubmit: noop, onCancel: noop, onOpenTools: noop }))
    expect(html).toContain('Conecte Claude, Codex ou uma chave de API para criar um agente executor')
    expect(html).toContain('Abrir ferramentas locais')
    expect(html).toContain('<button type="submit" class="is-primary" disabled="">Criar agente</button>')
    expect(html).toMatch(/<select disabled=""><option value="" selected="">Nenhuma ferramenta pronta<\/option><\/select>/)
  })
})

describe('criar agente pelo Escritório e pelo Mirante', () => {
  it('cada lugar livre vira "Criar agente", inclusive a vaga entre dois agentes, na posição certa', () => {
    const seats = [seat('m', 0, true), seat('a', 1), seat('b', 3)]
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats, onSelect: noop, onCreateAgentAtSeat: noop }))
    const wing = html.slice(html.indexOf('cz-office-wings'))
    const order = [...wing.matchAll(/aria-label="(Agente \d|Criar agente neste lugar livre)[^"]*"/g)].map((match) => match[1])
    expect(order.slice(0, 4)).toEqual(['Agente 1', 'Criar agente neste lugar livre', 'Agente 3', 'Criar agente neste lugar livre'])
  })

  it('sem quem crie, o lugar livre continua só decorativo', () => {
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats: [seat('m', 0, true), seat('a', 1)], onSelect: noop }))
    expect(html).not.toContain('Criar agente neste lugar livre')
    expect(html).toContain('Lugar livre')
  })

  it('Escritório vazio convida a conversar com o Mirante', () => {
    const html = renderToStaticMarkup(createElement(OfficeScene, { seats: [seat('m', 0, true)], onSelect: noop, onCreateAgentAtSeat: noop }))
    expect(html).toContain('<strong>0</strong> agentes · converse com o Mirante para começar')
  })

  it('o Mirante pede um agente quando o squad está vazio', () => {
    const html = renderToStaticMarkup(createElement(MiranteAgentPrompt, { onCreate: noop }))
    expect(html).toContain('preciso de pelo menos um agente')
    expect(html).toContain('Criar um Desenvolvedor')
    expect(html).toContain('Ver todas as sugestões')
  })
})
