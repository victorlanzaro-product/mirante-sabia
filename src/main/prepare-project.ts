import { ipcMain } from 'electron'
import type { IpcHandleTarget } from './ipc-hub'
import { projectEvents } from '../core/projector'
import type { EventBus } from '../core/event-bus'
import type { Agent } from '../shared/domain'
import type { PrepareProjectInput, PrepareProjectResult } from '../shared/bridge'
import { isVerificationCommand } from '../shared/verification-command'
import { autonomyModeForPolicy, autonomyRules } from '../shared/mirante-intent'
import { agentSuggestion } from '../renderer/src/agent-suggestions'
import { ipcScoped } from './active-project'
import { projectScope } from './project-context'
import { configurePolicy } from './policy-service'
import { configureAgent, configureProject, createAgent, optionalModel, selectRuntimePersonalProfile, setVerificationCommand } from './command-service'
import { CURSOR_WRITE_BLOCK_MESSAGE, providerCanImplement } from '../shared/provider-capabilities'

const PROVIDERS = ['claude-code', 'codex-cli', 'cursor-agent', 'openai-compatible'] as const
const ACTIVE_STATUSES = ['queued', 'starting', 'running']

/** Um preparo por vez em cada projeto: dois cliques seguidos não criam agentes repetidos. */
const queues = new Map<string, Promise<unknown>>()

function serialized<T>(projectId: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(projectId) ?? Promise.resolve()).catch(() => undefined).then(work)
  queues.set(projectId, next)
  void next.then(() => undefined, () => undefined).then(() => { if (queues.get(projectId) === next) queues.delete(projectId) })
  return next
}

/**
 * Deixa o projeto pronto para o primeiro pedido: ferramenta, modelo, teste, autonomia e,
 * se faltarem, o Desenvolvedor e o Revisor. Valida tudo antes de gravar o primeiro evento.
 * Agentes que já existem não são alterados.
 */
export function prepareProject(bus: EventBus, raw: PrepareProjectInput): Promise<PrepareProjectResult> {
  const { projectId } = projectScope(bus, raw?.projectId)
  return serialized(projectId, async () => {
    const { projection } = projectScope(bus, projectId)
    if (!PROVIDERS.includes(raw?.provider)) throw new Error('Escolha Claude Code, Codex, Cursor ou API Key compatível com OpenAI para continuar.')
    if (!providerCanImplement(raw.provider)) throw new Error(CURSOR_WRITE_BLOCK_MESSAGE)
    const provider = raw.provider
    const model = optionalModel(raw.model)
    if (typeof raw.verificationCommand !== 'string') throw new Error('O comando de teste deve ser um texto. Deixe vazio para não testar automaticamente.')
    const command = raw.verificationCommand.trim()
    if (command && !isVerificationCommand(command)) throw new Error('Informe um comando único, sem encadear, redirecionar ou usar curinga. Exemplo: npm test.')
    if (raw.autonomy !== 'autonomous' && raw.autonomy !== 'approval') throw new Error('Escolha se o Mirante age sozinho ou pede sua aprovação.')
    if (raw.reviewPreference !== undefined && raw.reviewPreference !== 'always' && raw.reviewPreference !== 'as-needed') throw new Error('Escolha quando o Revisor confere as entregas.')
    const dev = agentSuggestion('desenvolvedor')
    const reviewer = agentSuggestion('revisor')
    if (!dev || !reviewer) throw new Error('Sugestões de agentes indisponíveis.')

    const state = await projection(bus)
    const project = state.projects[projectId]
    if (!project.workspacePath) throw new Error('Escolha a pasta do projeto antes de começar.')
    const mirante: Agent | undefined = Object.values(state.agents).find((agent) => agent.role === 'maestro')
    const mirantePending = Boolean(mirante) && (mirante!.runtime !== provider || (mirante!.model ?? '') !== (model ?? ''))
    if (mirante && mirantePending && Object.values(state.executions).some((execution) => execution.agentId === mirante.id && ACTIVE_STATUSES.includes(execution.status))) {
      throw new Error('O Mirante está trabalhando agora; espere terminar para trocar a ferramenta ou o modelo.')
    }

    const profile = provider === 'claude-code' ? 'claude-personal' : provider === 'codex-cli' ? 'codex-personal' : provider === 'cursor-agent' ? 'cursor-personal' : 'openai-api-key'
    if (project.runtimeProfiles?.[provider] !== profile) await selectRuntimePersonalProfile(bus, provider, projectId)
    if ((project.verificationCommand ?? '') !== command) await setVerificationCommand(bus, command, projectId)
    if (mirante && mirantePending) await configureAgent(bus, { projectId, agentId: mirante.id, provider, model: model ?? '' })
    // Política que a pessoa já ajustou (por exemplo, integração pedindo confirmação) só muda se ela escolher outro modo.
    const currentPolicy = state.policies[`policy:${projectId}`]
    if (!currentPolicy || autonomyModeForPolicy(currentPolicy) !== raw.autonomy) await configurePolicy(bus, autonomyRules(raw.autonomy), undefined, projectId)

    if (raw.reviewPreference && project.reviewPreference !== raw.reviewPreference) await configureProject(bus, { projectId, name: project.name, goal: project.goal, reviewPreference: raw.reviewPreference })

    const createdAgentIds: string[] = []
    const agents = Object.values(state.agents)
    // O Dev nasce antes do Revisor: assim o revisor novo já recebe a rota de revisão do Dev.
    if (!agents.some((agent) => agent.role === 'developer')) {
      createdAgentIds.push((await createAgent(bus, { projectId, name: dev.name, role: 'developer', mission: dev.instructions, animal: dev.animal, provider, ...(model ? { model } : {}), autoReviewRoute: true })).agentId)
    }
    if (!agents.some((agent) => agent.role === 'reviewer')) {
      createdAgentIds.push((await createAgent(bus, { projectId, name: reviewer.name, role: 'reviewer', mission: reviewer.instructions, animal: reviewer.animal, provider, ...(model ? { model } : {}), autoReviewRoute: true })).agentId)
    }
    return { createdAgentIds }
  })
}

/** Fica aqui (e não em command-service) para não criar importação circular: este módulo já usa aquele. */
export function registerPrepareProjectIpc(bus: EventBus, ipc: IpcHandleTarget = ipcMain) {
  ipc.handle('mirante:commands:prepare-project', async (_event, input: PrepareProjectInput) => prepareProject(bus, ipcScoped(input)))
}
