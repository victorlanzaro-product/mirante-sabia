import { describe, expect, it } from 'vitest'
import viteConfig from '../../vite.web.config'
import vitestConfig from '../../vitest.config'

describe('local development server hosts', () => {
  it('keeps the web preview and Vitest UI bound to localhost', () => {
    expect(viteConfig.server?.host).toBe('localhost')
    expect(vitestConfig.test?.api).toEqual({ host: 'localhost' })
    expect(viteConfig.server?.host).not.toBe('0.0.0.0')
    expect(vitestConfig.test?.api?.host).not.toBe('0.0.0.0')
  })
})
