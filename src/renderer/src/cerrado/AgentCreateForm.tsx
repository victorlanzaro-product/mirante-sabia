import { useState } from 'react'
import { OFFICE_ANIMAL_LABELS, OFFICE_ANIMALS, type OfficeAnimal } from '../../../shared/animals'
import { providerCanImplement } from '../../../shared/provider-capabilities'
import { API_KEY_PROVIDER, API_KEY_TOOL_LABEL, preferredImplementableProvider, TOOL_CATALOG, type ConnectableProvider, type ToolDetection } from '../../../shared/tool-detection'
import { AGENT_SUGGESTIONS, agentSuggestion, suggestAnimal, type AgentSuggestion } from '../agent-suggestions'
import { spriteForPose } from './cast'

export interface AgentCreateSubmit {
  name: string
  mission: string
  role: 'developer' | 'reviewer'
  provider: ConnectableProvider
  model?: string
  animal: OfficeAnimal
}

export interface AgentCreateFormProps {
  /** Bichos já usados no projeto: a sugestão automática evita repetir. */
  usedAnimals: readonly string[]
  detections: readonly ToolDetection[] | null
  apiKeyConfigured?: boolean
  checking?: boolean
  toolsError?: string | null
  busy: boolean
  /** Abre direto no formulário com esta sugestão (ex.: cartão do Mirante). */
  initialSuggestionId?: AgentSuggestion['id']
  onSubmit: (input: AgentCreateSubmit) => void
  onCancel: () => void
  onOpenTools?: () => void
}

interface Draft { suggestionId?: AgentSuggestion['id']; name: string; mission: string; role: 'developer' | 'reviewer'; animal: OfficeAnimal }

function draftFor(suggestion: AgentSuggestion | undefined, used: readonly string[]): Draft {
  if (!suggestion) return { name: '', mission: '', role: 'developer', animal: suggestAnimal(used) }
  return { suggestionId: suggestion.id, name: suggestion.name, mission: suggestion.instructions, role: suggestion.role, animal: suggestAnimal(used, suggestion.animal) }
}

/** Criação de agente pela própria pessoa: de uma sugestão ou em branco. Tudo editável antes de salvar. */
export function AgentCreateForm({ usedAnimals, detections, apiKeyConfigured = false, checking = false, toolsError = null, busy, initialSuggestionId, onSubmit, onCancel, onOpenTools }: AgentCreateFormProps) {
  const initial = initialSuggestionId ? agentSuggestion(initialSuggestionId) : undefined
  const [draft, setDraft] = useState<Draft | null>(initial ? draftFor(initial, usedAnimals) : null)
  const readyCli = detections === null ? [] : TOOL_CATALOG.filter((tool) => providerCanImplement(tool.provider) && detections.some((item) => item.provider === tool.provider && item.state === 'ready'))
  const readyTools = [...readyCli.map((tool) => ({ provider: tool.provider as ConnectableProvider, name: tool.name })), ...(apiKeyConfigured ? [{ provider: API_KEY_PROVIDER, name: API_KEY_TOOL_LABEL }] : [])]
  const cursorReadyWithoutEditor = Boolean(detections?.some((item) => item.provider === 'cursor-agent' && item.state === 'ready')) && !readyTools.length
  const [provider, setProvider] = useState<ConnectableProvider>(() => preferredImplementableProvider(detections, apiKeyConfigured) || TOOL_CATALOG[0].provider)
  const selectedProvider = readyTools.some((tool) => tool.provider === provider) ? provider : readyTools[0]?.provider
  const [model, setModel] = useState('')

  if (!draft) {
    return <div className="cz-agent-create">
      <p>Comece de uma sugestão ou crie do zero. Você pode editar tudo antes de salvar.</p>
      <ul className="cz-agent-suggestions" aria-label="Agentes sugeridos">
        {AGENT_SUGGESTIONS.map((suggestion) => <li key={suggestion.id}>
          <button type="button" onClick={() => setDraft(draftFor(suggestion, usedAnimals))}>
            <img src={spriteForPose(suggestion.animal, 'trabalhando')} alt="" draggable={false} />
            <span><strong>{suggestion.name}</strong><small>{suggestion.summary}</small></span>
          </button>
        </li>)}
        <li>
          <button type="button" className="is-blank" onClick={() => setDraft(draftFor(undefined, usedAnimals))}>
            <span aria-hidden="true" className="cz-agent-blank">+</span>
            <span><strong>Em branco</strong><small>Você escreve as instruções do zero.</small></span>
          </button>
        </li>
      </ul>
      <div className="cz-agent-create-actions"><button type="button" onClick={onCancel}>Cancelar</button></div>
    </div>
  }

  const update = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch })
  const canSubmit = !busy && Boolean(selectedProvider) && draft.name.trim().length > 0 && draft.name.trim().length <= 60 && draft.mission.trim().length > 0
  const submit = () => {
    if (!canSubmit) return
    const trimmedModel = model.trim()
    if (!selectedProvider) return
    onSubmit({ name: draft.name.trim(), mission: draft.mission.trim(), role: draft.role, provider: selectedProvider, animal: draft.animal, ...(trimmedModel ? { model: trimmedModel } : {}) })
  }

  return <form className="cz-agent-create" onSubmit={(event) => { event.preventDefault(); submit() }}>
    <label className="cz-agent-field">
      <span>Nome</span>
      <input value={draft.name} maxLength={60} required onChange={(event) => update({ name: event.target.value })} />
    </label>
    <label className="cz-agent-field">
      <span>Instruções</span>
      <small>Como este agente deve trabalhar. É o que ele lê antes de cada tarefa.</small>
      <textarea rows={9} value={draft.mission} maxLength={2000} required onChange={(event) => update({ mission: event.target.value })} />
    </label>
    <label className="cz-agent-field">
      <span>Ferramenta</span>
      <select value={selectedProvider ?? ''} disabled={!readyTools.length} onChange={(event) => setProvider(event.target.value as ConnectableProvider)}>
        {readyTools.length
          ? readyTools.map((tool) => <option key={tool.provider} value={tool.provider}>{tool.name}</option>)
          : <option value="">Nenhuma ferramenta pronta</option>}
      </select>
      {!readyTools.length && <div className="cz-agent-tools-empty" role="status">
        <small>{checking
          ? 'Verificando quais ferramentas estão prontas…'
          : toolsError
            ? 'Não foi possível verificar as ferramentas. Tente de novo em Configurações.'
            : cursorReadyWithoutEditor
              ? 'O Cursor está pronto para conversar e ler, mas não pode editar. Para criar um agente executor, conecte Claude ou Codex.'
              : 'Conecte Claude, Codex ou uma chave de API para criar um agente executor. Só ferramentas prontas que podem editar aparecem aqui.'}</small>
        {onOpenTools && <button type="button" onClick={onOpenTools}>Abrir ferramentas locais</button>}
      </div>}
    </label>
    <fieldset className="cz-agent-field cz-agent-animals">
      <legend>Bicho no Escritório</legend>
      <div role="radiogroup" aria-label="Bicho no Escritório">
        {OFFICE_ANIMALS.map((animal) => {
          const selected = draft.animal === animal
          return <button key={animal} type="button" role="radio" aria-checked={selected} className={selected ? 'is-selected' : undefined} title={OFFICE_ANIMAL_LABELS[animal]} onClick={() => update({ animal })}>
            <img src={spriteForPose(animal, 'trabalhando')} alt="" draggable={false} />
            <span className="sr-only">{OFFICE_ANIMAL_LABELS[animal]}{usedAnimals.includes(animal) ? ' (já no time)' : ''}</span>
          </button>
        })}
      </div>
      <small>{OFFICE_ANIMAL_LABELS[draft.animal]}{usedAnimals.includes(draft.animal) ? ' · já tem um no time; o nome na placa diferencia os dois.' : ''}</small>
    </fieldset>
    <details className="cz-agent-advanced">
      <summary>Avançado</summary>
      <label className="cz-agent-field">
        <span>Modelo (opcional)</span>
        <input value={model} placeholder="Padrão da ferramenta" onChange={(event) => setModel(event.target.value)} />
      </label>
    </details>
    <div className="cz-agent-create-actions">
      {!initial && <button type="button" onClick={() => setDraft(null)}>Voltar</button>}
      <button type="button" onClick={onCancel}>Cancelar</button>
      <button type="submit" className="is-primary" disabled={!canSubmit}>Criar agente</button>
    </div>
  </form>
}
