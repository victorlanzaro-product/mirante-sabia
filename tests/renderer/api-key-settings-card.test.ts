import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiKeyPublicStatus } from '../../src/shared/bridge'
import { MiniDocument, MiniEvent, type MiniElement } from './support/mini-dom'

let doc: MiniDocument
let container: MiniElement
let root: Root
let ApiKeySettingsCard: typeof import('../../src/renderer/src/ApiKeySettingsCard')['ApiKeySettingsCard']

const unavailableStatus: ApiKeyPublicStatus = {
  configured: false,
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  encryptionAvailable: false,
  persisted: false,
  plaintextCopyRemains: false
}

beforeEach(async () => {
  doc = new MiniDocument()
  const view = { document: doc, HTMLIFrameElement: class {}, event: undefined, addEventListener: () => {}, removeEventListener: () => {} }
  doc.defaultView = view
  vi.stubGlobal('window', view)
  vi.stubGlobal('document', doc)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.resetModules()
  const { createRoot } = await import('react-dom/client')
  ;({ ApiKeySettingsCard } = await import('../../src/renderer/src/ApiKeySettingsCard'))
  container = doc.createElement('div')
  doc.body.appendChild(container)
  root = createRoot(container as unknown as Element)
})

afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

const button = (label: string) => {
  const found = container.querySelectorAll('button').find((item) => item.textContent.trim() === label)
  expect(found, label).toBeDefined()
  return found!
}

const click = (element: MiniElement) => act(async () => { element.dispatchEvent(new MiniEvent('click', { button: 0 })) })

const typeKey = (value: string) => act(() => {
  const inputs = container.querySelectorAll('input')
  const input = inputs[inputs.length - 1]!
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value)
  input.dispatchEvent(new MiniEvent('input'))
})

describe('ApiKeySettingsCard', () => {
  it('avisa e pede confirmação antes de usar a chave só na sessão quando o cofre está indisponível', async () => {
    const configureApiKey = vi.fn(async (): Promise<ApiKeyPublicStatus> => ({
      configured: true,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      maskedKey: 'sk-t••••cdef',
      encryptionAvailable: false,
      persisted: false,
      plaintextCopyRemains: false
    }))
    Object.assign(window, {
      mirante: {
        commands: {
          getApiKeyStatus: async () => unavailableStatus,
          configureApiKey,
          clearApiKey: async () => unavailableStatus,
          testApiKey: async () => ({ available: false })
        }
      }
    })

    await act(async () => { root.render(createElement(ApiKeySettingsCard)) })
    expect(container.textContent).toContain('cofre seguro do sistema não está disponível')
    expect(container.textContent).toContain('não será gravada em disco')
    typeKey('sk-test-ficticia-1234')
    await click(button('Salvar API Key'))
    expect(configureApiKey).not.toHaveBeenCalled()
    expect(container.textContent).toContain('Usar a chave só nesta sessão?')

    await click(button('Usar só nesta sessão'))
    expect(configureApiKey).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('ativa só nesta sessão')
    expect(container.textContent).toContain('esquecida ao fechar o app')
  })

  it('não deixa salvar enquanto o status do cofre ainda não carregou', async () => {
    let resolveStatus: ((value: ApiKeyPublicStatus) => void) | undefined
    Object.assign(window, {
      mirante: {
        commands: {
          getApiKeyStatus: () => new Promise<ApiKeyPublicStatus>((resolve) => { resolveStatus = resolve }),
          configureApiKey: vi.fn(),
          clearApiKey: async () => unavailableStatus,
          testApiKey: async () => ({ available: false })
        }
      }
    })

    await act(async () => { root.render(createElement(ApiKeySettingsCard)) })
    typeKey('sk-test-ficticia-1234')
    expect(button('Salvar API Key').disabled).toBe(true)

    await act(async () => { resolveStatus?.(unavailableStatus) })
    expect(button('Salvar API Key').disabled).toBe(false)
  })
})
