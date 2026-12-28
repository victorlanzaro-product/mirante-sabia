/**
 * Registro central de canais de comando/consulta do processo principal.
 *
 * Mantém a fronteira única entre o domínio e qualquer transporte (IPC do Electron
 * ou servidor HTTP/SSE local), sem depender do pacote `electron`.
 */

export interface IpcSenderLike {
  id: number
  send(channel: string, ...args: unknown[]): void
  once?(event: 'destroyed', listener: () => void): void
}

export interface IpcEventLike {
  sender: IpcSenderLike
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type IpcHandlerLike = (event: any, ...args: any[]) => unknown

export interface IpcHandleTarget {
  handle(channel: string, handler: IpcHandlerLike): void
}

export interface IpcHub extends IpcHandleTarget {
  has(channel: string): boolean
  channels(): string[]
  invoke(channel: string, sender: IpcSenderLike, ...args: unknown[]): Promise<unknown>
}

export class UnknownChannelError extends Error {
  readonly channel: string
  constructor(channel: string) {
    super(`Canal não registrado: ${channel}`)
    this.name = 'UnknownChannelError'
    this.channel = channel
  }
}

export function createIpcHub(mirror?: IpcHandleTarget): IpcHub {
  const handlers = new Map<string, IpcHandlerLike>()

  return {
    handle(channel, handler) {
      handlers.set(channel, handler)
      mirror?.handle(channel, handler)
    },
    has(channel) {
      return handlers.has(channel)
    },
    channels() {
      return [...handlers.keys()]
    },
    async invoke(channel, sender, ...args) {
      const handler = handlers.get(channel)
      if (!handler) throw new UnknownChannelError(channel)
      return await handler({ sender }, ...args)
    }
  }
}
