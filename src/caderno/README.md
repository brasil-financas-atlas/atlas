# Caderno inteligente (etapa 1: digitado, sem inteligência artificial)

Rota `#/caderno` (resolução livre) e `#/caderno?exercicio=<id>` (aberta pelo botão "Resolver no caderno" do banco de exercícios, com o enunciado e o gabarito da questão).

O aluno escreve uma conta por linha. O verificador simbólico (`cas/cas.py`, SymPy) roda no próprio navegador pelo Pyodide, dentro de um Web Worker (`cas/casWorker.js`), e confere cada linha contra a anterior. Nada é enviado para fora do aparelho; o rascunho fica no `localStorage`.

O que ele prova:

- passo de álgebra inválido, com reconhecimento de erro de sinal ao passar um termo para o outro lado;
- passo que perde soluções (dividir por x, esquecer o negativo da raiz) e que ganha soluções (elevar ao quadrado; é só aviso);
- raiz falsa e solução esquecida na resposta final, comparando com a equação do começo;
- contas com dinheiro: vírgula decimal, `%`, `R$`, separador de milhar, tolerância de centavos, arredondamento cedo demais, porcentagem e vírgula trocadas;
- resposta final contra o gabarito do exercício (sem mostrar o gabarito), o que pega erro de montagem como desconto somado em vez de sucessivo.

Quando não consegue decidir, a linha fica como "não deu para conferir": nunca marca erro sem prova.

As dicas são perguntas prontas por tipo de erro (`dicas.js`), sem dar a resposta. A explicação técnica fica recolhida, para o professor.

Testes do verificador (precisam de `sympy==1.14.0` e `pytest`):

```bash
python -m pytest -q src/caderno/cas
```

Próximas etapas e decisões: `docs-internos/caderno-inteligente/PROPOSTA.md`.
