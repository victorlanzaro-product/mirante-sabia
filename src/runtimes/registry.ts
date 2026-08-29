import type { ProviderId, RuntimeAdapter, RuntimeAdapterFactory, RuntimeAdapterOptions, RuntimeAvailability } from './domain'

/**
 * Resolve adapters por `ProviderId`. A orquestracao pede um provider e recebe um
 * adapter pronto; ela nunca instancia um runtime concreto nem sabe qual CLI
 * existe por tras dele.
 *
 * Generico sobre o tipo de adapter para que testes possam registrar dubles com
 * superficie propria sem afrouxar o contrato em producao, onde o parametro
 * assume `RuntimeAdapter`.
 */
export class RuntimeRegistry<TAdapter = RuntimeAdapter> {
  private readonly factories = new Map<ProviderId, RuntimeAdapterFactory<TAdapter>>()

  register(factory: RuntimeAdapterFactory<TAdapter>): this {
    if (this.factories.has(factory.provider)) {
      throw new Error(`O provider ${factory.provider} ja possui um adapter registrado.`)
    }
    this.factories.set(factory.provider, factory)
    return this
  }

  has(provider: ProviderId): boolean {
    return this.factories.has(provider)
  }

  /** Providers registrados, em ordem estavel de registro. */
  providers(): ProviderId[] {
    return [...this.factories.keys()]
  }

  create(provider: ProviderId, options: RuntimeAdapterOptions): TAdapter {
    const factory = this.factories.get(provider)
    if (!factory) {
      const known = this.providers().join(', ') || 'nenhum'
      throw new Error(`Nenhum adapter registrado para o provider ${provider}. Registrados: ${known}.`)
    }
    return factory.create(options)
  }
}

/**
 * Disponibilidade por provider. Um provider ausente da maquina nao e erro: e uma
 * capacidade indisponivel, e a UI precisa conseguir dizer isso ao operador.
 */
export async function checkProviderAvailability<TAdapter extends { checkAvailability(cwd?: string): Promise<RuntimeAvailability>; shutdown(): Promise<void> }>(
  registry: RuntimeRegistry<TAdapter>,
  provider: ProviderId,
  options: RuntimeAdapterOptions
): Promise<RuntimeAvailability> {
  if (!registry.has(provider)) return { available: false, error: `Nenhum adapter registrado para o provider ${provider}.` }
  const adapter = registry.create(provider, options)
  try {
    return await adapter.checkAvailability(options.cwd)
  } finally {
    await adapter.shutdown()
  }
}
