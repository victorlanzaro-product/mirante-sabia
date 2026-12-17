import type { Agent, ProviderId } from '../../shared/domain'

export interface SquadTemplateSpecialist {
  name: string
  role: 'developer' | 'reviewer'
  mission: string
  recommendedProvider?: ProviderId
}

export interface SquadTemplate {
  id: 'essencial' | 'web-fullstack' | 'backend-api' | 'qualidade-refactor'
  name: string
  tagline: string
  description: string
  specialists: readonly SquadTemplateSpecialist[]
  /** Nome do Reviewer padrão para ligar aos Devs deste template. */
  defaultReviewerName: string
}

export const SQUAD_TEMPLATES: readonly SquadTemplate[] = [
  {
    id: 'essencial',
    name: 'Squad Essencial',
    tagline: 'Enxuto · 1 Dev + 1 Reviewer',
    description: 'Ideal para projetos pequenos ou tarefas rápidas com revisão independente.',
    defaultReviewerName: 'Reviewer',
    specialists: [
      { name: 'Dev', role: 'developer', mission: 'Implementar a missão de forma direta com testes e evidências verificáveis.' },
      { name: 'Reviewer', role: 'reviewer', mission: 'Revisar clareza, regressões e aderência aos critérios de aceite.' }
    ]
  },
  {
    id: 'web-fullstack',
    name: 'Web Full-Stack',
    tagline: 'Interface + API + Arquitetura',
    description: 'Separa frontend e backend com um revisor focado em contratos, UX e testes.',
    defaultReviewerName: 'Reviewer Arquitetura',
    specialists: [
      { name: 'Dev Frontend', role: 'developer', mission: 'Construir interfaces acessíveis, responsivas e fiéis aos tokens visuais.' },
      { name: 'Dev Backend', role: 'developer', mission: 'Implementar endpoints, regras de negócio, validações e persistência segura.' },
      { name: 'Reviewer Arquitetura', role: 'reviewer', mission: 'Validar contratos entre front/back, acessibilidade, segurança e cobertura de testes.' }
    ]
  },
  {
    id: 'backend-api',
    name: 'Backend & API',
    tagline: 'Serviços + Segurança + Confiabilidade',
    description: 'Focado em serviços, bancos de dados, contratos de API e resiliência.',
    defaultReviewerName: 'Reviewer Confiabilidade',
    specialists: [
      { name: 'Dev API & Dados', role: 'developer', mission: 'Implementar modelos de dados, consultas eficientes e contratos de API claros.' },
      { name: 'Dev Segurança', role: 'developer', mission: 'Garantir autenticação, validação de entrada, redação de segredos e limites.' },
      { name: 'Reviewer Confiabilidade', role: 'reviewer', mission: 'Auditar tratamento de erros, idempotência, concorrência e performance.' }
    ]
  },
  {
    id: 'qualidade-refactor',
    name: 'Qualidade & Refatoração',
    tagline: 'Limpeza técnica + Cobertura de testes',
    description: 'Para reduzir dívida técnica com segurança e cobertura automatizada.',
    defaultReviewerName: 'Reviewer Qualidade',
    specialists: [
      { name: 'Dev Refatoração', role: 'developer', mission: 'Simplificar módulos complexos preservando comportamento e compatibilidade.' },
      { name: 'Reviewer Qualidade', role: 'reviewer', mission: 'Exigir testes de regressão, tipagem estrita e diffs pequenos e legíveis.' }
    ]
  }
]

export interface SquadTemplatePreviewItem {
  specialist: SquadTemplateSpecialist
  action: 'update' | 'create'
  existingAgentId?: string
}

export interface SquadTemplatePreview {
  template: SquadTemplate
  items: readonly SquadTemplatePreviewItem[]
  createCount: number
  updateCount: number
}

const norm = (value: string) => value.trim().toLocaleLowerCase('pt-BR')

export function previewSquadTemplate(template: SquadTemplate, existingAgents: readonly Agent[]): SquadTemplatePreview {
  const operational = existingAgents.filter((agent) => agent.role === 'developer' || agent.role === 'reviewer')
  const items: SquadTemplatePreviewItem[] = template.specialists.map((specialist) => {
    const match = operational.find((agent) => agent.role === specialist.role && norm(agent.name) === norm(specialist.name))
    return match
      ? { specialist, action: 'update', existingAgentId: match.id }
      : { specialist, action: 'create' }
  })
  return {
    template,
    items,
    createCount: items.filter((item) => item.action === 'create').length,
    updateCount: items.filter((item) => item.action === 'update').length
  }
}
