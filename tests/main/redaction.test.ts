import { describe, expect, it } from 'vitest'
import { redact } from '../../src/main/redaction'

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
    ['Authorization Bearer', 'Authorization: Bearer fake.jwt.value', 'Authorization: Bearer [REDACTED]'],
    ['Authorization Basic', 'Authorization: Basic ZmFrZTpmYWtl', 'Authorization: Basic [REDACTED]'],
    ['authorization minúsculo', 'authorization: basic ZmFrZTpmYWtl', 'authorization: basic [REDACTED]'],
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
    const uma = redact('GITHUB_TOKEN=x --api-key y Authorization: Bearer z')
    expect(redact(uma)).toBe(uma)
  })
})
