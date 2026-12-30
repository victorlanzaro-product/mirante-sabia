# Como contribuir

Obrigado pelo interesse no Mirante Sabiá. Este é um projeto pessoal e open source, mantido no tempo livre: respostas podem demorar, mas toda issue e todo PR são lidos.

## Antes de começar

- **Bug ou ideia pequena:** abra uma [issue](https://github.com/victorlanzaro-product/mirante-sabia/issues/new/choose) usando um dos modelos.
- **Mudança grande** (nova tela, novo provider, mudança de arquitetura): abra uma issue antes e combine a direção. Assim você não perde tempo com um PR que não vai entrar.
- **Vulnerabilidade:** não abra issue pública. Siga o [SECURITY.md](SECURITY.md).

Issues e PRs podem ser escritos em português ou inglês.

## Preparar o ambiente

Você precisa de Node.js 22.12 ou mais novo e Git. Para rodar o app de verdade, veja o [README](README.md).

```bash
git clone https://github.com/victorlanzaro-product/mirante-sabia.git
cd mirante-sabia
npm ci --ignore-scripts   # só código e testes; não baixa o Electron
npm run dev:web           # demonstração em http://localhost:5174/?demo=ipe
```

Para rodar o app completo, com Electron e terminal embutido, use `npm run setup` e `npm run dev`.

## Fazer uma mudança

1. Faça um fork e crie uma branch a partir da `main`, com um nome curto (`fix/…`, `feat/…`, `docs/…`).
2. Faça commits pequenos e com um significado claro. A mensagem diz o que mudou e por quê.
3. Confira localmente o mesmo que o CI confere:

   ```bash
   npm run typecheck
   npm test
   git diff --check
   ```

   `npm run test:pty` testa o terminal real dentro do Electron. Rode-o se mexer em `src/main` no que toca o terminal.

   O teste **Mac** instala o app em um Mac limpo do GitHub, roda o terminal e o ciclo completo e gera e confere o `.dmg`, que é descartado no fim: nada fica para baixar.

   O teste **Windows** instala o app em um Windows limpo do GitHub, roda o typecheck e os testes e gera o instalador `.exe` sem assinatura. O arquivo fica disponível como artefato do workflow, sem publicar release. Testes que dependem de scripts `#!/bin/sh` ou de sinais Unix são pulados nesse sistema, com o motivo no próprio teste.
4. Abra o PR contra a `main` e preencha o modelo. Mudanças visíveis ganham print ou GIF.

Nos PRs abertos a partir de uma branch deste repositório, o `mirante-sabia[bot]` deixa um comentário com a revisão feita por IA e o atualiza a cada commit. Ele pode errar e não decide nada. PRs de forks não recebem esse comentário.

O CI precisa passar para o PR ser integrado. Se a `main` avançar, atualize a sua branch antes da revisão final.

## Regras do projeto

- **Sem segredos.** Nunca inclua chaves, tokens, `.env` nem dados de empresas ou pessoas. Os testes e a demonstração usam **dados fictícios**, sempre identificados como tais.
- **O app não faz push nem merge sozinho.** A decisão de integrar é sempre do usuário. Mudanças que enfraqueçam isso não serão aceitas.
- **O renderer não executa nada.** Comandos, pastas e processos ficam no processo principal (`src/main`). Veja o modelo de isolamento no [SECURITY.md](SECURITY.md).
- **Novas ferramentas de IA** entram por um adaptador em `src/runtimes`, sem tocar no restante.
- **Textos da interface** ficam em português do Brasil.

## Sobre o AGENTS.md

O [AGENTS.md](AGENTS.md) tem as regras para os **agentes de IA** que trabalham neste repositório, como a identidade dos commits e o script `ferramentas/checa_entrega.sh`. Elas **não valem para contribuidores**: use o seu próprio nome e e-mail nos commits.

## Licença

Ao contribuir, você concorda que sua contribuição será distribuída sob a licença [MIT](LICENSE) do projeto.
