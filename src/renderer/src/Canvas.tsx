import { Background, Controls, ReactFlow, type Edge, type Node } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useAppStore } from './store'

export function Canvas({ selectedAgentId, selectedTaskId, onSelectAgent }: { selectedAgentId?: string; selectedTaskId?: string; onSelectAgent: (agentId: string) => void }) {
  const { project, agents, connections, tasks } = useAppStore()
  const task = tasks.find((item) => item.id === selectedTaskId)
  const roleColumns: Record<string, number> = { maestro: 0, developer: 1, reviewer: 2, human: 3 }
  const roleRows = new Map<string, number>()
  const nodes: Node[] = agents.map((agent) => {
    const column = roleColumns[agent.role] ?? 1
    const row = roleRows.get(agent.role) ?? 0
    roleRows.set(agent.role, row + 1)
    const position = { x: 36 + column * 228, y: 52 + row * 142 }
    return { id: agent.id, position, selected: agent.id === selectedAgentId, data: { label: <div className="agent-node"><small>{agent.role}</small><strong>{agent.name}</strong>{agent.runtime !== 'human' && <small className="agent-model">{agent.runtime === 'codex-cli' ? 'Codex' : agent.runtime === 'claude-code' ? 'Claude Code' : agent.runtime} · {(project?.runtimeProfiles?.[agent.runtime as import('../../shared/domain').ProviderId] ?? (agent.runtime === 'codex-cli' ? project?.runtimeProfile : undefined)) ? 'pessoal' : 'perfil pendente'}{agent.model ? ` · ${agent.model}` : ''}{agent.specialistVersion ? ` · v${agent.specialistVersion}` : ''}</small>}<span className={'status ' + agent.status}>{agent.status}</span>{task?.assigneeId === agent.id && <em>{task.status.replace('_', ' ')}</em>}</div> }, type: 'default' }
  })
  const edgeColors: Record<string, string> = { delegates: '#0A1F44', reviews: '#009B3A', approves: '#E8B923' }
  const edges: Edge[] = connections.map((connection) => ({ id: connection.id, source: connection.sourceId, target: connection.targetId, label: connection.kind, animated: task?.status !== 'completed', style: { stroke: edgeColors[connection.kind] ?? '#A8A093', strokeWidth: 2 } }))
  if (!agents.length) return <div className="canvas-empty">Aguardando a projeção dos agentes…</div>
  return <div className="canvas"><ReactFlow nodes={nodes} edges={edges} fitView nodesDraggable={false} nodesConnectable={false} elementsSelectable onNodeClick={(_event, node) => onSelectAgent(node.id)}><Background color="#d8dee8" gap={24} /><Controls /></ReactFlow></div>
}
