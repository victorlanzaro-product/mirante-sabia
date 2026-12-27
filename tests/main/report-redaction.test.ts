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

  it.each([
    ['**Senha:** hunter2', '**Senha:** [REDACTED]'],
    ['**Password:** hunter2', '**Password:** [REDACTED]'],
    ['__Senha:__ hunter2', '__Senha:__ [REDACTED]'],
    ['*senha:* hunter2', '*senha:* [REDACTED]'],
    ['***Senha:*** hunter2', '***Senha:*** [REDACTED]'],
    ['_password:_ hunter2', '_password:_ [REDACTED]'],
    ['Senha:** Sabia@2026', 'Senha:** [REDACTED]'],
    ['**Senha**: hunter2', '**Senha**: [REDACTED]'],
    ['**Senha:**hunter2', '**Senha:[REDACTED]'],
    ['- **Senha:** `hunter2`', '- **Senha:** [REDACTED]'],
    ['**Senha:** cavalo azul', '**Senha:** [REDACTED]'],
    ['a **senha** é **hunter2**', 'a **senha** é [REDACTED]'],
    ['a senha foi hunter2', 'a senha foi [REDACTED]'],
    ['a senha foi batata', 'a senha foi [REDACTED]'],
    ['a senha que usei foi hunter2', 'a senha que usei foi [REDACTED]'],
    ['a senha do banco foi Sabia@2026', 'a senha do banco foi [REDACTED]'],
    ['minha senha agora é hunter2', 'minha senha agora é [REDACTED]'],
    ['minha senha é agora hunter2', 'minha senha é agora [REDACTED]'],
    ['minha senha agora é: hunter2', 'minha senha agora é: [REDACTED]'],
    ['a senha continua hunter2', 'a senha continua [REDACTED]'],
    ['a senha continua sendo hunter2', 'a senha continua sendo [REDACTED]'],
    ['a senha é a hunter2', 'a senha é [REDACTED]'],
    ['a senha é o meu cachorro Rex2019', 'a senha é [REDACTED]'],
    ['a senha é o meu cachorro Rex2019, e travou', 'a senha é [REDACTED], e travou'],
    ['troquei a senha para hunter2', 'troquei a senha para [REDACTED]'],
    ['troquei a senha para hunter2 ontem', 'troquei a senha para [REDACTED] ontem'],
    ['troquei a senha para batata.', 'troquei a senha para [REDACTED].'],
    ['troquei a senha de batata1 para hunter2', 'troquei a senha de [REDACTED] para [REDACTED]'],
    ['mudei minha senha pra Sabia@2026', 'mudei minha senha pra [REDACTED]'],
    ['mudei a senha de admin para hunter2', 'mudei a senha de admin para [REDACTED]'],
    ['a senha foi mudada para hunter2', 'a senha foi mudada para [REDACTED]'],
    ['the password was hunter2', 'the password was [REDACTED]'],
    ['my bank password was Sabia@2026', 'my bank password was [REDACTED]'],
    ['my password is now hunter2', 'my password is now [REDACTED]'],
    ['my password now is hunter2', 'my password now is [REDACTED]'],
    ['the password is still hunter2', 'the password is still [REDACTED]'],
    ['the password remains hunter2', 'the password remains [REDACTED]'],
    ['the password is the hunter2', 'the password is [REDACTED]'],
    ['my password is my dog Rex2019', 'my password is [REDACTED]'],
    ['I changed the password to hunter2', 'I changed the password to [REDACTED]'],
    ['I changed my password from potato1 to hunter2', 'I changed my password from [REDACTED] to [REDACTED]'],
    ['the password was changed to hunter2', 'the password was changed to [REDACTED]'],
    ['I set my password to potato', 'I set my password to [REDACTED]']
  ])('esconde também em negrito, no passado e na troca: %j', (text, expected) => expect(redactReport(text)).toBe(expected))

  it.each([
    'a senha foi recusada', 'a senha foi alterada ontem', 'a senha foi redefinida e não entra', 'a senha foi aceita', 'a chave foi encontrada',
    'a senha agora é obrigatória', 'minha senha agora é recusada', 'a senha continua aparecendo', 'a senha continua errada', 'a senha continua a mesma',
    'a senha é a mesma de 2019', 'a senha é o problema', 'a senha é a do banco', 'a senha é o que falta, e o erro 4012 aparece', 'a senha é a mesma mas o erro ABC123 aparece',
    'troquei a senha para testar', 'troquei a senha para uma mais forte', 'troquei a senha por engano', 'mudei a senha para 12 caracteres',
    'mudei a senha pra ver se funcionava', 'preciso trocar a senha para entrar', 'a mudança de senha para convidados travou', '**Senha** obrigatória',
    'the password was changed yesterday', 'the password was rejected', 'the token was revoked', 'a senha foi ontem', 'set the password to continue', 'my password is now required', 'the password is still failing', 'my password is still wrong',
    'I changed my password to test it', 'I changed the password to something stronger', 'the password remains visible', 'the password is the problem'
  ])('frase comum não muda: %j', (text) => expect(redactReport(text)).toBe(text))

  it.each([
    ['mudei a senha para: batata', 'mudei a senha para: [REDACTED]'],
    ['mudei a senha para: abc123xyz e travou', 'mudei a senha para: [REDACTED] e travou'],
    ['mudei a senha para:abc123xyz', 'mudei a senha para:[REDACTED]'],
    ['mudei a senha para:\nbatata\nDepois travou', 'mudei a senha para:\n[REDACTED]\nDepois travou'],
    ['a senha foi alterada para: cavalo azul. Depois travou', 'a senha foi alterada para: [REDACTED]. Depois travou'],
    ['troquei a senha de batata1 para: hunter2', 'troquei a senha de [REDACTED] para: [REDACTED]'],
    ['I changed my password to: potato', 'I changed my password to: [REDACTED]'],
    ['troquei a senha, agora é batata', 'troquei a senha, agora é [REDACTED]'],
    ['troquei a senha e agora é hunter2, mas travou', 'troquei a senha e agora é [REDACTED], mas travou'],
    ['Mudei a senha do banco. Agora é: batata', 'Mudei a senha do banco. Agora é: [REDACTED]'],
    ['I changed my password, now it is potato', 'I changed my password, now it is [REDACTED]'],
    ["I changed my password and now it's hunter2", "I changed my password and now it's [REDACTED]"],
    ['**Senha**\nbatata', '**Senha**\n[REDACTED]'],
    ['- **Senha do banco**\n\n  hunter2\nDepois travou', '- **Senha do banco**\n\n  [REDACTED]\nDepois travou'],
    ['## Senha\n`batata doce`', '## Senha\n[REDACTED]'],
    ['__Password__\nhunter2 não entra', '__Password__\n[REDACTED] não entra']
  ])('esconde com dois-pontos na troca, em "agora é" e na linha de baixo do rótulo: %j', (text, expected) => expect(redactReport(text)).toBe(expected))

  it.each([
    'mudei a senha para: 12 caracteres', 'troquei a senha, agora é obrigatória', 'troquei a senha e agora é recusada', 'troquei a senha, agora é impossível entrar',
    'troquei a senha, agora o app trava', 'I changed my password, now it is rejected', '**Senha**\nO campo não aceita acento', '**Senha**\nObrigatória', '## Senha\n\n## Login', 'a tela de senha\ntravou'
  ])('frase comum parecida não muda: %j', (text) => expect(redactReport(text)).toBe(text))

  it('esconde mais de uma na mesma frase e mantém o que o app já escondia', () => {
    expect(redactReport('esqueci a senha: batata, e o token é cenoura9')).not.toMatch(/batata|cenoura/)
    expect(redactReport('Falhou com API_KEY=valor-ficticio-123 na tela')).toBe('Falhou com API_KEY=[REDACTED] na tela')
  })

  it('não muda a regra compartilhada, usada em diffs, commits e auditoria', () => {
    for (const code of ['senha: string', 'const chave = mapa.get(id)', '<p>Sua senha é obrigatória</p>', 'token: batata']) expect(redact(code)).toBe(code)
  })
  it('responde rápido no maior texto aceito, mesmo repetitivo', () => {
    const started = performance.now()
    for (const part of ['senha ', 'senha de a ', 'usuario e ', 'a senha é ', 'senha\t(', 'troquei a senha ', 'a senha é o meu ', 'mudei a senha de a ', '**Senha:** ', 'senha foi foi ', 'mudei a senha para: ', 'troquei a senha, agora é ', '**Senha**\n', '# senha de a ']) redactReport(part.repeat(2_000).slice(0, 2_000))
    expect(performance.now() - started).toBeLessThan(1_000)
  })
})
