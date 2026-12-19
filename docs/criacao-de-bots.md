# Criação de bots

Spec de produto para **criar** bots no Mirante Sabiá. Não descreve overnight, loop, ketchup, conectores nem mudança do Maestro em runtime. Quem for implementar o always-on lê isto só como o objeto que nasce na criação.

Hoje o app já cria agente com nome, papel (`developer` | `reviewer`), missão, provider e modelo. O bot é esse agente mais um **contrato** e uma **lista de playbooks**. Sem contrato, não é bot — é o specialist atual.

## Fora deste corte

- Heartbeat, `/loop`, babysit em execução, ketchup de manhã
- Slack, GitHub, Linear, “quem pode pedir”
- 22 playbooks do pstack, merge sozinho, push
- Maestro inventando bots no plano (o plano continua só com Dev e Reviewer)

O operador cria. O Maestro não registra Sabiá.

## O que um bot é

Um bot vive no projeto, numa máquina, com o provider que o operador já configurou. Tem:

1. Identidade (nome, sprite, uma frase de missão)
2. Papel
3. Playbooks que ele pode receber
4. Contrato (quatro campos, com defaults na criação)
5. Allowlist de eventos que ele pode emitir — **derivada do papel**, não editável no formulário

Criar o bot não o liga. Ele nasce `idle`. Armar look-around ou overnight é outro corte.

## Papéis

| Papel | Template | Always-on depois? | Worktree |
| --- | --- | --- | --- |
| `sentinel` | Sabiá | observação, se alguém armar | não |
| `developer` | Dev | não | sim |
| `reviewer` | Reviewer | não | não (lê a do Dev) |

`maestro` e `human` não são bots. Continuam no seed do projeto. No máximo um `sentinel` por projeto; criar o segundo falha com erro claro.

`developer` e `reviewer` já existem em `createAgent`. O corte acrescenta o contrato e os playbooks; não muda as rotas `delegates` / `reviews` / `approves`.

## Playbooks permitidos na criação

Só estes seis. O formulário marca um subconjunto; vazio é inválido.

| Playbook | Quem pode ter |
| --- | --- |
| `investigation` | sentinel |
| `babysit` | sentinel |
| `ketchup` | sentinel |
| `bug` | developer (reviewer entra pela rota `reviews`) |
| `feature` | developer (idem) |
| `vou-embora` | não é playbook do bot — é contrato do **projeto**, fora deste corte |

O Sabiá **não** pode ter `bug` nem `feature`. Dev e Reviewer **não** podem ter os três do sentinel.

## Contrato na criação

Quatro campos, iguais ao overnight do pstack, preenchidos com default. O operador pode editar texto; não pode afrouxar a allowlist.

| Campo | Sentinel | Developer / Reviewer |
| --- | --- | --- |
| **Meta** | Olhar o registro e a fila; empurrar atenção. | A missão de uma frase (já existe). |
| **Done** | Opcional. Vazio = bot criado, não armado. Se preenchido, tem que ser um predicado testável (comando ou estado da fila). | Opcional na criação. A tarefa é que carrega o done depois. |
| **Permissões** | Só leitura. Sem commit, sem fila de tarefa, sem plano. | Commit na worktree segue a política do projeto (`ask` / `allow`). Integrar e push: sempre `deny` no bot. |
| **Escape** | Copia `consecutiveFailureLimit` do projeto. Não pede um número novo. | Igual. |

Done vazio é válido. Done que não dá para passar ou falhar (“ficar de olho”, “melhorar o código”) é rejeitado na criação.

## Allowlist de eventos (não aparece na UI)

O bot só pode ser fonte (`actorId`) disto. Qualquer outro tipo o processo principal recusa.

**Sentinel**

- `message.sent` com `act` `inform` ou `propose`, destino `human`
- `context.shared` com `kind` `consultation_summary`
- `agent.status.changed` para si (`idle` / `waiting` / `blocked`)
- `approval.requested` só no sentido de **atenção** (item em Precisa de você), nunca como entrega para integrar

Não emite: `task.created`, `task.queued`, `plan.proposed`, `execution.*`, `execution.commit.created`, `execution.integrated`, `plan.applied`.

**Developer / Reviewer**

A allowlist atual do runtime (execução, evidência, review). Continua sem `execution.integrated` e sem `plan.applied` — isso é comando do operador.

## Formulário

Campos, nesta ordem:

1. Template: Sabiá / Dev / Reviewer
2. Nome
3. Missão (uma frase; “who it is and what it does”)
4. Playbooks (checkboxes filtrados pelo template)
5. Provider e modelo (os que o projeto já tem prontos)
6. Meta do contrato (texto; default do template)
7. Done (texto; pode ficar vazio)
8. Confirmação visível e não editável: “não integra, não faz push” +, no Sabiá, “não cria tarefa nem plano”

Não pede sprite à parte neste corte: o escritório escolhe o animal como já faz com agente novo.

Não pede pasta. O bot não ganha diretório próprio; o projeto já tem workspace.

Confirmar grava, nesta ordem, no registro:

1. `specialist.registered` (missão + papel)
2. `agent.created` (status `idle`, contrato e playbooks no payload ou num evento irmão — o importante é o replay enxergar os dois)
3. Conexões:
   - Sabiá → `human` com `kind` `approves` (atenção chega em Precisa de você)
   - Dev: `delegates` do Maestro, se ainda não houver
   - Reviewer: `reviews` a partir do Dev escolhido + `approves` para `human`, como hoje

Nada é executado no `create`. Sem `execution.created`.

## Validação

- Projeto existe e tem workspace
- Provider do bot está na lista de prontos do projeto
- Papel `sentinel` só se ainda não houver outro
- Pelo menos um playbook, todos compatíveis com o papel
- Done, se houver, não é frase vaga (regra simples: tem verbo de checagem ou nomeia comando/estado; senão recusa)
- Nome não vazio, não colide com outro agente do projeto

## O que o seed não muda

Projeto novo continua Maestro, Dev, Reviewer, Você. Sabiá não nasce sozinho. Quem quiser o look-around cria o bot.

## Pronto quando

- Dá para criar um Sabiá e um Dev extra pelo formulário
- O registro mostra contrato, playbooks e conexões
- Os dois ficam `idle` no escritório
- Tentar um segundo Sabiá falha
- Tentar marcar `feature` num Sabiá falha
- Nenhum processo de agente sobe na criação

Isso fecha o corte. Ligar o Sabiá, o contrato overnight do projeto e o ketchup são specs seguintes.
