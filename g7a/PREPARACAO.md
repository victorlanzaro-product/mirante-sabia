# G7a · Preparação do dogfood: 1 tarefa, 1 agente

Roteiro para o Victor usar o Mirante de verdade, no Mac, do zero até a primeira entrega aprovada.
É uma tarefa e um agente, num repositório pessoal local com dados fictícios. O objetivo é
descobrir onde a ADE trava antes de ampliar escopo ou polir o visual.

## O que este teste responde

1. Dá para sair da instalação e chegar a uma entrega aprovada sem sair do app?
2. Quanto tempo leva? Essa é a métrica de ativação do Discovery: tempo até a primeira entrega aprovada.
3. Em que passo você travou, precisou de terminal/Finder/outra ferramenta ou não entendeu o que via?

Não conta como uso real: demo (`?demo=6`, `?demo=12`), preview no navegador (`npm run dev:web`) ou
missão que não chegou ao gate humano.

## Fronteira de dados

- Só repositório pessoal, criado para o teste, com conteúdo fictício.
- Nada de código, dados ou nomes de empregador. Perfil pessoal do provider, nunca o corporativo.
- O Mirante não faz push. Mesmo assim, o repositório de teste não tem `remote`.

## Antes de começar (≈ 15 min)

Anote a hora de início na ficha antes do passo 1.

### 1. Ferramentas

```bash
xcode-select -p          # make e compilador; se faltar: xcode-select --install
python3 --version        # exigido pelo node-gyp
node --version           # Node 22
git --version
```

E um provider instalado e com login. Basta um:

```bash
claude --version         # Claude Code
codex --version          # Codex CLI
```

### 2. App desktop

Na pasta do Mirante:

```bash
npm run setup            # instala, baixa o Electron e compila o node-pty
npm run dev              # abre o app desktop
```

Use `npm run setup`, não `npm install`: o `node-pty` precisa ser compilado para o Electron.
Se o setup falhar, registre o erro na ficha. Falha de instalação é um resultado válido do teste.

### 3. Repositório de teste (fictício)

```bash
mkdir -p ~/mirante-teste/lista-feira && cd ~/mirante-teste/lista-feira
git init -q
cat > index.html <<'HTML'
<!doctype html>
<html lang="pt-BR">
<meta charset="utf-8">
<title>Lista da feira (fictícia)</title>
<input id="busca" placeholder="Buscar item">
<ul id="itens"></ul>
<script>
  const itens = ['Açaí', 'Maçã', 'Pão de queijo', 'Café', 'Mamão']
  const lista = document.getElementById('itens')
  const desenhar = (termo) => {
    lista.innerHTML = ''
    itens.filter((item) => item.includes(termo)).forEach((item) => {
      const li = document.createElement('li'); li.textContent = item; lista.append(li)
    })
  }
  document.getElementById('busca').addEventListener('input', (e) => desenhar(e.target.value))
  desenhar('')
</script>
</html>
HTML
git add index.html
git -c user.name="Teste" -c user.email="teste@exemplo.invalid" commit -q -m "Lista da feira fictícia"
```

O Mirante só aceita a raiz de um repositório Git com pelo menos um commit.

### Missão do teste

Copie no campo da missão:

- **Título:** Busca sem diferenciar acento e maiúscula
- **Objetivo:** A busca da lista da feira deve achar itens ignorando acentos e maiúsculas.
- **Escopo:** Só `index.html`. Não adicionar dependências.
- **Critérios de aceite:**
  - Buscar `acai` mostra "Açaí".
  - Buscar `MACA` mostra "Maçã".
  - Busca vazia mostra os cinco itens.

## Jornada

Em cada passo, anote na ficha: hora, o que esperava, o que aconteceu e se precisou sair do app.

| # | Passo | O que deve acontecer |
| --- | --- | --- |
| 1 | Welcome: escolher **Sempre pedir minha aprovação** | Abre a ADE |
| 2 | **Configurações**: conferir o provider (Disponível / Não encontrado / Sem login) e declarar o perfil pessoal | O provider escolhido aparece como Disponível |
| 2b | Só se for usar Claude Code: no Inspector, trocar o provider de Maestro, Dev e Reviewer (todos nascem com Codex) | Cada agente mostra Claude Code |
| 3 | **Abrir pasta** → `~/mirante-teste/lista-feira` | O projeto aparece à esquerda na ADE |
| 4 | Criar a missão com **Nova tarefa** (texto acima) e atribuir a um Dev | A tarefa aparece em Ideias ou Em curso |
| 4b | Alternativa: **Planejar missão** com o Maestro e **Aplicar squad e DAG** | Squad e tarefa criados a partir do plano |
| 5 | **Executar Dev** | O Dev muda para trabalhando; atividade aparece no centro |
| 6 | Opcional: abrir o terminal do agente (Ctrl+`) | Shell na área isolada da tarefa |
| 7 | Esperar o Reviewer (roda sozinho) | A tarefa vai para Revisão |
| 8 | **Precisa de você** ou F8 | Abre o pedido pendente mais antigo |
| 9 | **Revisar tarefa** | Painel com execução, agente/provider, atividade e diff |
| 10 | **Aprovar entrega** (ou **Pedir ajustes** com motivo) | Aprovada: a tarefa vai para Entregue |
| 11 | Conferir no Finder ou no terminal que `index.html` mudou na pasta principal | A mudança está integrada; nada foi publicado |
| 12 | **Ver no escritório** | O escritório mostra o mesmo estado |

Se o Reviewer reprovar, siga o retrabalho uma vez e registre. Se travar mais de 10 minutos
num passo, pare, registre e encerre o teste.

## Ficha de observação

Copie para uma nota e preencha durante o teste.

```text
Data:
Provider usado (Claude Code / Codex):         Modelo:
Hora de início (antes do setup):
Setup terminou em:                             Falhou? Erro:
Primeira missão criada em:
Dev iniciou em:                                Dev terminou em:
Reviewer terminou em:                          Resultado: aprovou / reprovou
Entrega aprovada em:
Tempo total até a entrega aprovada:

Por passo (#, o que esperava, o que aconteceu, saiu do app? para quê?):
-

Travas (passo, sintoma, quanto tempo perdeu):
-

Não entendi (texto, rótulo ou estado da tela):
-

Precisei de terminal, Finder, editor ou outra ferramenta (quando e por quê):
-

O que faltou para decidir com confiança no gate (diff, arquivos alterados, testes, conversa com o agente):
-

Custo/uso mostrado na barra "Uso" (ou "sem dado"):

Nota geral (1 a 5) e uma frase:
```

## Depois do teste

1. Leve a ficha para o Notion, na página do G7a ou no Banco de entrevistas como sessão do usuário zero.
2. Classifique cada trava: instalação, entendimento, falta de função ou bug.
3. Compare com a fila: G4a (decidir com diff), G4b (integrar com confirmação), arquivos alterados por tarefa,
   chat por agente. A ordem do que vem depois sai da ficha, não desta lista.

Para repetir do zero, apague `~/mirante-teste/lista-feira` e o banco local do Mirante
(`mirante-sabia.db`, na pasta de dados do app em `~/Library/Application Support/`). Feche o app antes.
