import { describe, expect, it } from 'vitest'
import { bounded, redact, redactBounded } from '../../src/main/redaction'

// Todos os valores abaixo são fictícios.
describe('redact · variáveis sensíveis', () => {
  const positivos: Array<[string, string, string]> = [
    ['token simples (já coberto)', 'token=abc123', 'token=[REDACTED]'],
    ['password (já coberto)', 'password=hunter2', 'password=[REDACTED]'],
    ['chave sk- (já coberta)', 'usa sk-abcdefghijklmnop agora', 'usa [REDACTED_API_KEY] agora'],
    ['prefixo: MY_TOKEN', 'MY_TOKEN=x', 'MY_TOKEN=[REDACTED]'],
    ['prefixo: GITHUB_TOKEN', 'GITHUB_TOKEN=ghp_fake123', 'GITHUB_TOKEN=[REDACTED]'],
    ['AWS_SECRET_ACCESS_KEY', 'AWS_SECRET_ACCESS_KEY=fake/abc+def', 'AWS_SECRET_ACCESS_KEY=[REDACTED]'],
    ['AWS_ACCESS_KEY_ID', 'AWS_ACCESS_KEY_ID=AKIAFAKE', 'AWS_ACCESS_KEY_ID=[REDACTED]'],
    ['OPENAI_API_KEY', 'OPENAI_API_KEY=fake-key', 'OPENAI_API_KEY=[REDACTED]'],
    ['DB_PASSWORD', 'DB_PASSWORD=fake', 'DB_PASSWORD=[REDACTED]'],
    ['PASSWD', 'MYSQL_PASSWD=fake', 'MYSQL_PASSWD=[REDACTED]'],
    ['private key', 'SSH_PRIVATE_KEY=fake', 'SSH_PRIVATE_KEY=[REDACTED]'],
    ['credential', 'GOOGLE_CREDENTIALS=fake', 'GOOGLE_CREDENTIALS=[REDACTED]'],
    ['auth como palavra', 'BASIC_AUTH=user:fake', 'BASIC_AUTH=[REDACTED]'],
    ['apikey junto', 'apikey=fake', 'apikey=[REDACTED]'],
    ['NOME: valor (MAIÚSCULAS)', 'GITHUB_TOKEN: fake', 'GITHUB_TOKEN: [REDACTED]'],
    ['NOME: valor com cara de segredo', 'GITHUB_TOKEN: ghp_xxxxxxxxxxxxxxxx', 'GITHUB_TOKEN: [REDACTED]'],
    ['chave JSON entre aspas', '"api_key": "abc123def456ghi789"', '"api_key": [REDACTED]'],
    ['nome comum com string literal', "password: 'hunter2'", 'password: [REDACTED]'],
    ['nome comum com sequência longa', 'apiKey: abc123def456ghi789', 'apiKey: [REDACTED]'],
    ['export NOME=valor', 'export STRIPE_SECRET_KEY=fake', 'export STRIPE_SECRET_KEY=[REDACTED]'],
    ['valor entre aspas', 'API_SECRET="com espaço"', 'API_SECRET=[REDACTED]'],
    ['--nome valor', 'cli --api-key fake123 run', 'cli --api-key [REDACTED] run'],
    ['--nome=valor', 'cli --access-token=fake123 run', 'cli --access-token=[REDACTED] run'],
    ['--password valor', 'login --password fake', 'login --password [REDACTED]'],
    ['--password=valor', 'login --password=fake', 'login --password=[REDACTED]'],
    ['--password com aspas duplas', 'login --password "minha senha ficticia"', 'login --password [REDACTED]'],
    ['--password com aspas simples', "login --password 'minha senha ficticia'", 'login --password [REDACTED]'],
    ['--password= com aspas simples', "login --password='minha senha ficticia'", 'login --password=[REDACTED]'],
    ['variável com aspas simples', "API_SECRET='com espaço ficticio'", 'API_SECRET=[REDACTED]'],
    ['Authorization Bearer', 'Authorization: Bearer fake.jwt.value', 'Authorization: Bearer [REDACTED]'],
    ['Authorization Bearer com aspas duplas no valor', 'Authorization: Bearer "fake.jwt.value"', 'Authorization: Bearer [REDACTED]'],
    ['Authorization Bearer com aspas simples no valor', "Authorization: Bearer 'fake.jwt.value'", 'Authorization: Bearer [REDACTED]'],
    ['curl -H Authorization Bearer aspas duplas', 'curl -H "Authorization: Bearer tok_ficticio_123" https://api.test', 'curl -H "Authorization: Bearer [REDACTED]" https://api.test'],
    ['curl -H Authorization Bearer aspas simples', "curl -H 'Authorization: Bearer tok_ficticio_123' https://api.test", "curl -H 'Authorization: Bearer [REDACTED]' https://api.test"],
    ['header X-Api-Key', 'curl -H "X-Api-Key: segredo-ficticio" https://api.test', 'curl -H "X-Api-Key: [REDACTED]" https://api.test'],
    ['Authorization Basic', 'Authorization: Basic ZmFrZTpmYWtl', 'Authorization: Basic [REDACTED]'],
    ['authorization minúsculo', 'authorization: basic ZmFrZTpmYWtl', 'authorization: basic [REDACTED]'],
    ['URL https com usuário e senha', 'git clone https://alice:senha-ficticia@repo.test/org/app.git', 'git clone https://alice:[REDACTED]@repo.test/org/app.git'],
    ['URL http com porta', 'curl http://admin:s3cr3t@127.0.0.1:8080/api', 'curl http://admin:[REDACTED]@127.0.0.1:8080/api'],
    ['URL postgres com usuário e senha', 'DATABASE_URL=postgres://dbuser:dbpass@db.test:5432/app', 'DATABASE_URL=postgres://dbuser:[REDACTED]@db.test:5432/app'],
    ['URL redis só com senha', 'redis://:senha-ficticia@localhost:6379/0', 'redis://:[REDACTED]@localhost:6379/0'],
    ['URL entre aspas simples', "curl 'https://alice:senha-ficticia@api.test/v1'", "curl 'https://alice:[REDACTED]@api.test/v1'"],
    ['URL entre aspas duplas', 'curl "https://alice:senha-ficticia@api.test/v1"', 'curl "https://alice:[REDACTED]@api.test/v1"'],
    ['várias na mesma linha', 'A_TOKEN=1 B_SECRET=2 ok', 'A_TOKEN=[REDACTED] B_SECRET=[REDACTED] ok'],
    ['query string de URL', 'curl "https://x.test?api_key=fake&q=1"', 'curl "https://x.test?api_key=[REDACTED]&q=1"']
  ]
  it.each(positivos)('redige: %s', (_nome, entrada, esperado) => {
    expect(redact(entrada)).toBe(esperado)
  })

  const negativos: Array<[string, string]> = [
    ['tokenizer em prosa', 'o tokenizer divide o texto'],
    ['tokenizer com atribuição', 'tokenizer=bpe'],
    ['authorization flow sem valor', 'o authorization flow do OAuth'],
    ['password reset em prosa', 'abra a tela de password reset para trocar'],
    ['author com valor', 'author: Maria Fictícia'],
    ['author como variável', 'AUTHOR=maria'],
    ['contagem de tokens', 'tokens: 120'],
    ['flag --author', 'git log --author maria'],
    ['URL com auth sem valor', 'redirect para auth://callback'],
    ['URL sem credenciais', 'git clone https://repo.test/org/app.git'],
    ['e-mail sem esquema', 'contato: alice@example.test'],
    ['texto comum', 'npm test passou em 3 arquivos'],
    ['--no-token sem valor', 'cli --no-token'],
    ['tipo TS string', 'password: string'],
    ['tipo TS com ponto e vírgula', 'apiKey: string;'],
    ['propriedade opcional TS', 'token?: string'],
    ['process.env', 'secret: process.env.X'],
    ['zod', 'password: z.string()'],
    ['Record', 'credentials: Record<string, string>'],
    ['variável camelCase', 'secret: mySecretValue,'],
    ['tipos number/boolean/any/unknown', 'token: number; secret: boolean; apiKey: any; password: unknown']
  ]
  it.each(negativos)('não altera: %s', (_nome, entrada) => {
    expect(redact(entrada)).toBe(entrada)
  })

  it('é idempotente', () => {
    const uma = redact('GITHUB_TOKEN=x --api-key y Authorization: Bearer z https://alice:senha-ficticia@repo.test')
    expect(redact(uma)).toBe(uma)
  })

  it('redige antes de cortar para não vazar metade de um segredo no limite', () => {
    const prefixo = 'x'.repeat(20)
    const entradaChave = `${prefixo} sk-ficticio1234567890`
    const saidaChave = redactBounded(entradaChave, 28)
    expect(saidaChave).not.toContain('sk-fict')
    expect(saidaChave.length).toBeLessThanOrEqual(29)

    const entradaUrl = `${prefixo} https://alice:senha-ficticia-longa@repo.test/app`
    const saidaUrl = redactBounded(entradaUrl, 42)
    expect(saidaUrl).not.toContain('senha')
    expect(saidaUrl).toContain('https://alice:')
    expect(bounded(redact(entradaUrl), 42)).toBe(saidaUrl)
  })
})

// Valores fictícios, montados em pedaços para não parecerem segredos reais em scanners de repositório.
const fake = (...parts: string[]) => parts.join('')
const GH = fake('ghp', '_', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8')
const PAT = fake('github', '_pat_', '11AAAAAAA0abcdefghijkl_mnopqrstuvwxyz0123456789')
const AWS = fake('AKIA', 'ABCDEFGHIJKLMNOP')
const SLACK = fake('xox', 'b-', '123456789012-abcdefghijklmnop')
const GOOGLE = fake('AIza', 'SyA1234567890abcdefghijklmnopqrstuv')
const NPM = fake('npm', '_', 'abcdefghijklmnopqrstuvwxyz0123456789')
const JWT = fake('eyJ', 'hbGciOiJIUzI1NiJ9.', 'eyJ', 'zdWIiOiJmaWN0aWNpbyJ9.', 'c2lnbmF0dXJhZmljdGljaWE')
const PEM = ['-----BEGIN RSA PRIVATE KEY-----', 'MIIBOgIBAAJBAKficticio', 'abcdef==', '-----END RSA PRIVATE KEY-----'].join('\n')

describe('redact · formatos conhecidos, atribuição com espaço, cookies e cabeçalhos', () => {
  const redigir: Array<[string, string, string]> = [
    ['GitHub ghp_', `usei ${GH} no push`, 'usei [REDACTED_TOKEN] no push'],
    ['GitHub gho_', `t ${GH.replace('ghp_', 'gho_')}`, 't [REDACTED_TOKEN]'],
    ['GitHub ghu_', `t ${GH.replace('ghp_', 'ghu_')}`, 't [REDACTED_TOKEN]'],
    ['GitHub ghs_', `t ${GH.replace('ghp_', 'ghs_')}`, 't [REDACTED_TOKEN]'],
    ['GitHub ghr_', `t ${GH.replace('ghp_', 'ghr_')}`, 't [REDACTED_TOKEN]'],
    ['GitHub fine-grained', `t ${PAT}`, 't [REDACTED_TOKEN]'],
    ['AWS AKIA', `chave ${AWS} fim`, 'chave [REDACTED_API_KEY] fim'],
    ['AWS ASIA', `chave ${AWS.replace('AKIA', 'ASIA')}`, 'chave [REDACTED_API_KEY]'],
    ['Slack xoxb-', `bot ${SLACK}`, 'bot [REDACTED_TOKEN]'],
    ['Google AIza', `k ${GOOGLE}`, 'k [REDACTED_API_KEY]'],
    ['npm', `//registry.test/:_authToken=${NPM}`, '//registry.test/:_authToken=[REDACTED]'],
    ['npm solto', `publicou com ${NPM}`, 'publicou com [REDACTED_TOKEN]'],
    ['JWT de três partes', `jwt ${JWT} ok`, 'jwt [REDACTED_TOKEN] ok'],
    ['PEM completo', `antes\n${PEM}\ndepois`, 'antes\n[REDACTED_PRIVATE_KEY]\ndepois'],
    ['PEM truncado (sem END)', `x\n-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0B`, 'x\n[REDACTED_PRIVATE_KEY]'],
    ['const apiKey com aspas', 'const apiKey = "abcd1234efgh5678"', 'const apiKey = [REDACTED]'],
    ['password com aspas simples e espaço', "password = 'hunter2'", 'password = [REDACTED]'],
    ['atribuição Python', 'db_password = "p4ssw0rd-ficticio"', 'db_password = [REDACTED]'],
    ['DB_PASS=', 'DB_PASS=fake', 'DB_PASS=[REDACTED]'],
    ['pwd=', 'mysql --host x pwd=fake', 'mysql --host x pwd=[REDACTED]'],
    ['client_secret em formulário', 'curl -d client_secret=fake&grant_type=x', 'curl -d client_secret=[REDACTED]&grant_type=x'],
    ['client_secret em JSON', '{"client_secret": "fake"}', '{"client_secret": [REDACTED]}'],
    ['Cookie:', 'Cookie: sessionid=abc; csrftoken=def', 'Cookie: [REDACTED]'],
    ['Set-Cookie:', 'Set-Cookie: sid=abc; HttpOnly; Path=/', 'Set-Cookie: [REDACTED]'],
    ['Cookie em curl -H', 'curl -H "Cookie: sid=abc" https://api.test', 'curl -H "Cookie: [REDACTED]" https://api.test'],
    ['X-Api-Key continua redigido', 'X-Api-Key: abc', 'X-Api-Key: [REDACTED]'],
    ['x-auth-token', 'x-auth-token: abc', 'x-auth-token: [REDACTED]'],
    ['Proxy-Authorization', 'Proxy-Authorization: Basic ZmFrZQ==', 'Proxy-Authorization: Basic [REDACTED]'],
    ['token no meio de x=y,token=abc', 'x=y,token=abc', 'x=y,token=[REDACTED]'],
    ['Authorization: Token sem [REDACTED] duplo', 'Authorization: Token abc', 'Authorization: Token [REDACTED]']
  ]
  it.each(redigir)('redige: %s', (_nome, entrada, esperado) => {
    expect(redact(entrada)).toBe(esperado)
  })

  const preservar: Array<[string, string]> = [
    ['CSS custom property token', '--token-color: red;'],
    ['CSS custom property password', '--password-strength: 3'],
    ['token-bucket', 'token-bucket: 5'],
    ['password-policy', 'password-policy: strict'],
    ['oauth-callback', 'oauth-callback: /cb'],
    ['chamada de função', 'const token = getToken()'],
    ['tipo TS com espaço', 'password: string'],
    ['campo recebendo variável', 'passwordField = input'],
    ['contagem', 'tokens = 3'],
    ['compass', 'compass: 5'],
    ['bypass', 'bypass = true'],
    ['pwd como comando', 'cd /tmp && pwd'],
    ['pwd em pipeline', 'pwd | cat'],
    ['PWD de ambiente', 'PWD=/Users/ficticio/projeto'],
    ['comparação ==', 'if (token == x) return'],
    ['comparação ===', 'if (token === "x") return'],
    ['diferente', 'if (password != "x") return'],
    ['arrow', 'const check = (token) => token.length > 0'],
    ['arrow com atribuição', 'const getToken = () => cache'],
    ['tipo alias', 'type Token = string'],
    ['propriedade de objeto', 'config.password.length = 8'],
    ['literal vazio', 'password = ""'],
    ['cookie como tipo', 'cookie: string;'],
    ['cookie como código', 'cookie: getCookie()'],
    ['pass sozinho (ambíguo)', 'pass = true'],
    ['flag -p com valor (ambíguo)', 'mysql -p valor'],
    ['JWT incompleto', 'eyJhbGci.apenas-duas'],
    ['chave pública PEM', '-----BEGIN PUBLIC KEY-----\nMIIB\n-----END PUBLIC KEY-----']
  ]
  it.each(preservar)('não altera: %s', (_nome, entrada) => {
    expect(redact(entrada)).toBe(entrada)
  })

  it('é idempotente nos novos formatos', () => {
    const uma = redact([GH, `apiKey = "abcd1234efgh5678"`, 'Cookie: a=b', PEM, JWT, 'Authorization: Token abc'].join('\n'))
    expect(redact(uma)).toBe(uma)
  })

  it('não produz dois [REDACTED] seguidos para Authorization: Token', () => {
    expect(redact('Authorization: Token abc')).not.toMatch(/\[REDACTED\]\s+\[REDACTED\]/)
  })

  const longa = 200_000
  const patologicas: Array<[string, string]> = [
    ['letras', 'a'.repeat(longa)],
    ['token repetido', 'token'.repeat(longa / 5)],
    ['token repetido terminando em ponto', `${'token'.repeat(longa / 5)}.`],
    ['atribuições encadeadas', 'a=a'.repeat(longa / 3)],
    ['password com espaços', 'password = '.repeat(longa / 11)],
    ['espaços', ' '.repeat(longa)],
    ['flags', '--token '.repeat(longa / 8)],
    ['dois-pontos', 'a:'.repeat(longa / 2)],
    ['dois-pontos sensíveis', 'token: '.repeat(longa / 7)],
    ['Bearer repetido', 'Bearer '.repeat(longa / 7)],
    ['PEM repetido', '-----BEGIN PRIVATE KEY-----'.repeat(longa / 27)],
    ['PEM com cabeçalho longo', `-----BEGIN ${'A '.repeat(longa / 2)}`],
    ['JWT parcial', 'eyJ'.repeat(longa / 3)],
    ['pontos', 'a.'.repeat(longa / 2)],
    ['hifens', '-'.repeat(longa)],
    ['Cookie repetido', 'Cookie: '.repeat(longa / 8)],
    ['URL', 'http://a:'.repeat(longa / 9)]
  ]
  it.each(patologicas)('linha de 200 mil caracteres (%s) em menos de 1 s', (_nome, entrada) => {
    const inicio = performance.now()
    redact(entrada)
    expect(performance.now() - inicio).toBeLessThan(1000)
  })
})
