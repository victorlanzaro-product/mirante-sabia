import { describe, expect, it } from 'vitest'
import { CLONE_URL_ERRORS, parseCloneUrl } from '../../src/shared/git-clone-url'

describe('parseCloneUrl', () => {
  it.each([
    ['https://github.com/o/r', 'https://github.com/o/r.git', 'o', 'r', 'https'],
    [' https://github.com/owner/repo.git/ ', 'https://github.com/owner/repo.git', 'owner', 'repo', 'https'],
    ['git@github.com:o/r.git', 'git@github.com:o/r.git', 'o', 'r', 'ssh']
  ] as const)('normaliza %s sem reaproveitar o texto original', (input, canonical, owner, repo, transport) => {
    expect(parseCloneUrl(input)).toEqual({
      ok: true,
      host: 'github.com',
      owner,
      repo,
      canonical,
      transport
    })
  })

  it.each([
    ['-uploadpack=x', 'dash'],
    [' --upload-pack=touch /tmp/x', 'dash'],
    ['ext::sh -c touch% /tmp/x', 'transport'],
    ['file:///etc', 'transport'],
    ['/tmp/repo', 'transport'],
    ['~/repo', 'transport'],
    ['http://github.com/o/r', 'transport'],
    ['ssh://git@github.com:2222/o/r', 'transport'],
    ['ssh://other@github.com/o/r', 'transport'],
    ['https://user:pass@github.com/o/r', 'credentials'],
    ['https://token@github.com/o/r', 'credentials'],
    ['https://github.com.evil.com/o/r', 'host'],
    ['https://github.com/o/../r', 'shape'],
    ['https://github.com/o/r extra', 'shape'],
    ['https://github.com/o/r\nextra', 'shape'],
    ['https://gitlab.com/o/r', 'host'],
    ['https://github.com/o/r.git.git', 'shape'],
    ['https://github.com/o..bad/r', 'shape'],
    ['https://github.com:443/o/r', 'shape'],
    ['https://github.com/o/r\\extra', 'shape']
  ] as const)('recusa %s como %s', (input, reason) => {
    const result = parseCloneUrl(input)
    expect(result).toEqual({ ok: false, reason })
    expect(CLONE_URL_ERRORS[reason]).toBeTruthy()
  })

  it('recusa endereços vazios e longos', () => {
    expect(parseCloneUrl('  ')).toEqual({ ok: false, reason: 'empty' })
    expect(parseCloneUrl(`https://github.com/${'a'.repeat(400)}/r`)).toEqual({ ok: false, reason: 'length' })
  })

  it('não devolve senha nas mensagens de credencial e reconstrói o endereço canônico', () => {
    const input = 'https://vit123:segredo-ficticio@github.com/acme/app'
    const parsed = parseCloneUrl(input)
    expect(parsed).toEqual({ ok: false, reason: 'credentials' })
    expect(CLONE_URL_ERRORS.credentials).not.toContain('segredo-ficticio')
    expect(JSON.stringify(parsed)).not.toContain('segredo-ficticio')
    expect(parseCloneUrl('https://github.com/Acme/App/')).toMatchObject({ canonical: 'https://github.com/Acme/App.git' })
  })
})
