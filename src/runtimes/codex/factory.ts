import type { RuntimeAdapterFactory, RuntimeAdapterOptions, TransitionalRuntimeAdapter } from '../domain'
import { RuntimeRegistry } from '../registry'
import { CodexRuntime } from './runtime'

/**
 * Fabrica do adapter Codex. Mora em modulo proprio de proposito: os testes de
 * orquestracao substituem `./runtime` inteiro, entao a fabrica precisa estar
 * fora daquele modulo para continuar recebendo o duble.
 */
export const codexAdapterFactory: RuntimeAdapterFactory<TransitionalRuntimeAdapter> = {
  provider: 'codex-cli',
  create: (options: RuntimeAdapterOptions) => new CodexRuntime(options) as unknown as TransitionalRuntimeAdapter
}

/**
 * Registry padrao do Main. Novos providers entram aqui — e apenas aqui — sem que
 * a orquestracao precise saber que eles existem.
 */
export function createDefaultRuntimeRegistry(): RuntimeRegistry<TransitionalRuntimeAdapter> {
  return new RuntimeRegistry<TransitionalRuntimeAdapter>().register(codexAdapterFactory)
}
