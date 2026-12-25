import { describe, expect, it } from 'vitest'
import { redact } from '../../src/main/redaction'
import { redactReport } from '../../src/main/report-redaction'

// Todas as senhas são inventadas.
describe('senha escrita em frase no relato', () => {
  it.each([
    ['senha: batata', 'senha: [REDACTED]'],
    ['senha=batata', 'senha=[REDACTED]'],
    ['senha = batata', 'senha = [REDACTED]'],
    ['SENHA:batata', 'SENHA:[REDACTED]'],
    ['Minha senha é batata', 'Minha senha é [REDACTED]'],
    ['Minha senha é batata'.normalize('NFD'), 'Minha senha é [REDACTED]'],
    ['minha senha e batata', 'minha senha e [REDACTED]'],
    ['minha senha eh batata, e não entra', 'minha senha eh [REDACTED], e não entra'],
    ['MINHA SENHA É BATATA', 'MINHA SENHA É [REDACTED]'],
    ['a senha é "batata doce" e travou', 'a senha é [REDACTED] e travou'],
    ['a senha é “batata doce”.', 'a senha é [REDACTED].'],
    ["senha: 'batata doce' travou", 'senha: [REDACTED] travou'],
    ['a senha é a seguinte: batata', 'a senha é a seguinte: [REDACTED]'],
    ['senha do banco: batata', 'senha do banco: [REDACTED]'],
    ['nova senha -> batata', 'nova senha -> [REDACTED]'],
    ['senha:\nbatata\nDepois travou', 'senha:\n[REDACTED]\nDepois travou'],
    ['senha: Batata123 e depois travou', 'senha: [REDACTED] e depois travou'],
    ['senha: cavalo azul correto. Depois travou', 'senha: [REDACTED]. Depois travou'],
    ['digitei a senha Batata123 e travou', 'digitei a senha [REDACTED] e travou'],
    ['usuário e senha: joao / Batata123', 'usuário e senha: [REDACTED]'],
    ['credenciais: joao Batata123', 'credenciais: [REDACTED]'],
    ['DB_SENHA=batata', 'DB_SENHA=[REDACTED]'],
    ['minhaSenha: batata', 'minhaSenha: [REDACTED]'],
    ['chave: batata', 'chave: [REDACTED]'],
    ['Chave de API: batata', 'Chave de API: [REDACTED]'],
    ['minha chave da api é batata', 'minha chave da api é [REDACTED]'],
    ['chave de acesso = batata', 'chave de acesso = [REDACTED]'],
    ['o token é batata', 'o token é [REDACTED]'],
    ['token: batata', 'token: [REDACTED]'],
    ['meu segredo é batata', 'meu segredo é [REDACTED]'],
    ['credencial: batata', 'credencial: [REDACTED]'],
    ['Minha senha\u00a0é\u00a0batata', 'Minha senha\u00a0é\u00a0[REDACTED]'],
    ['minha senha é\nbatata', 'minha senha é\n[REDACTED]'],
    ['`senha`: batata', '`senha`: [REDACTED]'],
    ['“senha”: batata', '“senha”: [REDACTED]'],
    ['usei a senha "batata"', 'usei a senha [REDACTED]'],
    ['a senha que eu uso é batata', 'a senha que eu uso é [REDACTED]'],
    ['my password is potato', 'my password is [REDACTED]'],
    ['password: potato', 'password: [REDACTED]'],
    ['API key: potato', 'API key: [REDACTED]'],
    ['Password: S3nh@Forte!', 'Password: [REDACTED]'],
    ['password = hunter2', 'password = [REDACTED]'],
    ['pwd: hunter2', 'pwd: [REDACTED]'],
    ['senha=hunter2', 'senha=[REDACTED]'],
    ['a senha é hunter2', 'a senha é [REDACTED]']
  ])('esconde o valor em %j', (text, expected) => expect(redactReport(text)).toBe(expected))

  it.each([
    'esqueci a senha', 'a tela de senha travou', 'A senha não funciona', 'a senha é obrigatória', 'a senha está errada',
    'minha senha é recusada pelo app', 'digitei minha senha e cliquei em entrar', 'usuário e senha não aparecem',
    'a chave de API não foi aceita', 'o token expirou', 'cole a chave aqui', 'perdi a credencial', 'qual é a senha?',
    'a resenha: ótima', 'o app desenha: linhas tortas', 'palavra-chave: busca', 'The password is required', 'I forgot my password',
    'the token is not saved', 'A senha é a mesma de ontem', 'a senha é solicitada toda vez', 'a chave é única por projeto', 'a senha que digitei não funciona'
  ])('não mexe em %j', (text) => expect(redactReport(text)).toBe(text))

  it('esconde mais de uma na mesma frase e mantém o que o app já escondia', () => {
    expect(redactReport('esqueci a senha: batata, e o token é cenoura9')).not.toMatch(/batata|cenoura/)
    expect(redactReport('Falhou com API_KEY=valor-ficticio-123 na tela')).toBe('Falhou com API_KEY=[REDACTED] na tela')
  })

  it('não muda a regra compartilhada, usada em diffs, commits e auditoria', () => {
    for (const code of ['senha: string', 'const chave = mapa.get(id)', '<p>Sua senha é obrigatória</p>', 'token: batata']) expect(redact(code)).toBe(code)
  })
  it('responde rápido no maior texto aceito, mesmo repetitivo', () => {
    const started = performance.now()
    for (const part of ['senha ', 'senha de a ', 'usuario e ', 'a senha é ', 'senha\t(']) redactReport(part.repeat(2_000).slice(0, 2_000))
    expect(performance.now() - started).toBeLessThan(1_000)
  })
})
