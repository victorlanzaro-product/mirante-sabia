import { Background, Controls, ReactFlow, type Edge, type Node } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useAppStore } from './store'

const positions: Record<string, { x: number; y: number }> = { maestro: { x: 0, y: 90 }, dev: { x: 260, y: 0 }, reviewer: { x: 520, y: 90 }, human: { x: 780, y: 180 } }
export function Canvas({ selectedAgentId, selectedTaskId, onSelectAgent }: { selectedAgentId?: string; selectedTaskId?: string; onSelectAgent: (agentId: string) => void }) {
  const { agents, connections, tasks } = useAppStore()
  const task = tasks.find((item) => item.id === selectedTaskId)
  const nodes: Node[] = agents.map((agent, index) => ({ id: agent.id, position: positions[agent.id] ?? { x: index * 260, y: 90 }, selected: agent.id === selectedAgentId, data: { label: <div className="agent-node"><small>{agent.role}</small><strong>{agent.name}</strong>{agent.runtime !== 'human' && <small className="agent-model">{agent.model ?? 'Codex · padrão'}{agent.specialistVersion ? ` · v${agent.specialistVersion}` : ''}</small>}<span className={'status ' + agent.status}>{agent.status}</span>{task?.assigneeId === agent.id && <em>{task.status.replace('_', ' ')}</em>}</div> }, type: 'default' }))
  const edges: Edge[] = connections.map((connection) => ({ id: connection.id, source: connection.sourceId, target: connection.targetId, label: connection.kind, animated: task?.status !== 'completed' }))
  if (!agents.length) return <div className="canvas-empty">Aguardando a projeção dos agentes…</div>
  return <div className="canvas"><ReactFlow nodes={nodes} edges={edges} fitView nodesDraggable={false} nodesConnectable={false} elementsSelectable onNodeClick={(_event, node) => onSelectAgent(node.id)}><Background color="#c9c1b3" gap={24} /><Controls /></ReactFlow></div>
}
