# Caderno inteligente no BFA: onde entra e plano em etapas

> **Atualização de 4 de dezembro de 2026:** a etapa 1 (caderno digitado, sem inteligência artificial) foi construída e depois **levada para o repositório `brasilatlas`**, em `sistema/apps/web/src/caderno/` (pedido de junção brasil-financas-atlas/brasilatlas#1). Neste repositório ela foi desfeita. Esta proposta fica como registro do desenho para o BFA.

Proposta de 4 de dezembro de 2026. Base: o repositório `atlas` (o bfa-main) e a descrição do protótipo `atlas-ink` (FastAPI e JavaScript puro). A pasta do protótipo fica no computador do fundador e não foi lida; quem for portar deve conferir `cas.py`, `llm.py` e `app.py` contra esta proposta.

Termos usados (por extenso, uma vez):

- **Leitura da letra (OCR, reconhecimento óptico de caracteres):** transformar a imagem de uma linha escrita à mão em texto matemático no formato LaTeX.
- **Verificador simbólico (CAS, sistema de álgebra computacional):** programa que prova, sem adivinhar, se uma linha é equivalente à anterior. Aqui: SymPy.
- **Modelo de linguagem (LLM):** a inteligência artificial que procura erros de raciocínio e escreve a dica. É o "cérebro lógico".
- **Segurança por linha (RLS):** regras do banco do Supabase que dizem quem pode ler e gravar cada linha de uma tabela.
- **Lei Geral de Proteção de Dados (LGPD).**

## 0. Bloqueio a resolver antes de tudo: o Gemini proíbe uso por menores

Os termos da interface de programação do Gemini (aistudio.google.com/docs/terms, em vigor desde 23 de março de 2026) dizem:

- "You must be 18 years of age or older to use the APIs."
- "You also will not use the Services as part of a website, application, or other service [...] that is directed towards or is likely to be accessed by individuals under the age of 18."

Os termos do Google Cloud para inteligência artificial generativa (que valem também para o Vertex AI) têm a mesma proibição, na seção 20(d) dos termos de serviço. Essa citação veio de um resumo da página, não do texto literal: conferir na página.

O BFA é feito para alunos do ensino médio, na maioria menores. Usar o Gemini com esses alunos descumpre o contrato, mesmo com consentimento dos responsáveis, e o Google pode suspender a conta. Além disso, na camada gratuita o Google usa o conteúdo enviado para melhorar os produtos dele e pessoas podem ler esse conteúdo. Mandar resoluções de menores na camada gratuita seria pior ainda.

O que dá para fazer:

1. **Gemini só para uso interno:** avaliação, testes e geração de dados de treino com resoluções escritas pela equipe adulta, na camada paga (com faturamento ligado, sem uso dos dados para treino). Nenhuma resolução de aluno.
2. **Para os alunos:** desde o início, um provedor cujos termos permitam produtos usados por menores. Opções:
   - modelo aberto hospedado por nós: o Qwen local em placa de vídeo alugada por hora, ou o modelo próprio quando existir; os dados não saem do nosso controle;
   - outro fornecedor comercial que aceite produtos para menores com salvaguardas. Ler os termos de cada um antes de escolher; a Anthropic, por exemplo, tem regras próprias para esse caso.
3. **Ou falar com o Google** e pedir autorização por escrito para uso educacional. Sem documento, não usar.

A arquitetura abaixo não muda com essa escolha: a camada do modelo fica atrás de uma interface trocável. Muda só qual provedor roda em produção e quando.

## 1. Como está o repositório hoje (o que importa para o módulo)

| Peça | Situação | Consequência |
| :--- | :--- | :--- |
| Rotas | Roteador próprio por `#` em `src/router.jsx`, rotas escritas à mão em `src/App.jsx` | Nova rota `#/caderno` é um `if` a mais em `App.jsx`; parâmetros vêm depois de `?` no `#` |
| Páginas e componentes | `src/pages/`, `src/components/`, um arquivo por página | Módulo novo numa pasta própria, `src/caderno/`, para não inchar `components/` |
| Exercícios | `src/pages/ExerciciosPage.jsx` monta o banco a partir de `src/data/matematicaData.js` e `financasData.js` (campo `enunciado`) | Botão "Resolver no caderno" abre `#/caderno?exercicio=<id>` com o enunciado |
| Banco | `src/data/schema.sql` (Supabase), papéis em `profiles.role`, função `eh_admin()` | Reaproveitar `eh_admin()` nas regras novas |
| **Permissões amplas** | `schema.sql` dá `GRANT ALL` em todas as tabelas novas de `public` para `anon` e `authenticated` (por privilégio padrão) | Toda tabela nova em `public` fica aberta se alguém esquecer a segurança por linha. **Dados de treino vão num esquema separado, sem nenhuma permissão para o navegador** |
| Turma | Só um texto livre, `profiles.school_class` | Cota por turma precisa de uma tabela `turmas` de verdade (etapa 4); até lá, cota por aluno |
| Idade | `birth_date` foi retirada de propósito | Para o consentimento, perguntar só "você tem 18 anos ou mais?" e guardar o sim ou não, sem data |
| Funções no servidor | Não existe pasta `functions/` | Criar `functions/` na raiz (Funções da Cloudflare Pages); a chave do modelo fica nos segredos do projeto na Cloudflare |
| Publicação | O README aponta a Cloudflare Pages (atlas-c2i.pages.dev); `netlify.toml` ainda publica a pasta antiga `plataforma/` | Confirmar que a produção é a Cloudflare e aposentar o `netlify.toml` e a `plataforma/`, senão o caderno só existe numa das duas |

## 2. Estrutura proposta

```
atlas/
  src/
    caderno/
      CadernoPage.jsx          página: enunciado, linhas, botões, resultado
      CanvasPautado.jsx        canvas com pauta; eventos de ponteiro, pressão da caneta,
                               getCoalescedEvents quando existir; 1 passo por linha
      LinhaTranscrita.jsx      LaTeX editável com prévia KaTeX; guarda a correção do aluno
      MarcaLinha.jsx           marcas por linha (certo, erro, aviso) em SVG, sem emoji
      CartaoDica.jsx           dica socrática; "mostrar explicação" só para professor
      BotaoFoto.jsx            foto do caderno de papel (etapa 2)
      ConsentimentoTreino.jsx  pedido de consentimento e "apagar meus dados" (etapa 4)
      cas/
        cas.py                 porte do cas.py do protótipo (mesmos 11 testes, e mais)
        casWorker.js           Pyodide com SymPy dentro de um Web Worker (não trava a tela)
        casCliente.js          interface: verificarLinhas(enunciado, linhas) -> vereditos
        normalizar.js          vírgula decimal, %, R$, separador de milhar
      api.js                   chama /api/caderno/* com o token de sessão do Supabase
      fusao.js                 regra de fusão (também usada no servidor)
  functions/                   Funções da Cloudflare Pages (rodam no servidor, na borda)
    api/caderno/
      ler.js                   POST: imagens das linhas -> LaTeX por linha (etapa 2)
      verificar.js             POST: enunciado + linhas + vereditos do verificador -> resultado
      dados.js                 POST: grava amostra de treino, se houver consentimento (etapa 4)
    _lib/
      sessao.js                valida o token do Supabase e devolve o aluno
      cota.js                  chama a função de cota do banco (atômica)
      telemetria.js            grava tokens, tempo e custo de cada verificação
      esquemaResposta.js       valida o JSON do modelo; tenta 1 vez de novo; senão resposta neutra
      provedores/
        index.js               escolhe pelo LLM_PROVEDOR
        gemini.js              uso interno (ver seção 0)
        openaiCompativel.js    llama.cpp local, Qwen hospedado, qualquer servidor compatível
        proprio.js             o modelo próprio, quando existir
  supabase/migrations/
    20261205_caderno.sql       tabelas, funções e regras abaixo
```

### Interface do provedor (o front-end nunca sabe qual modelo está rodando)

```js
// functions/_lib/provedores/index.js
// Todo provedor implementa:
//   lerLinhas({ imagens: Uint8Array[] }) -> { linhas: [{ latex, confianca }], uso }
//   analisar({ enunciado, linhas, vereditos }) -> { resultado, uso }
// uso = { modelo, tokensEntrada, tokensSaida, ms }
// resultado segue o formato combinado:
// { first_error_line, kind: "algebrico"|"logico"|"montagem"|"nenhum",
//   explanation, hint, steps: [{ line, ok, note }] }
```

Variáveis de ambiente (na Cloudflare, nunca no repositório):

| Nome | Exemplo | Secreta |
| :--- | :--- | :--- |
| `LLM_PROVEDOR` | `gemini`, `local-openai-compatible` ou `modelo-proprio` | Não |
| `LLM_MODELO` | nome do modelo do provedor | Não |
| `LLM_BASE_URL` | endereço do servidor compatível com OpenAI | Não |
| `GEMINI_API_KEY`, `LLM_API_KEY` | | Sim |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | | A segunda, sim |

Observação: uma Função da Cloudflare não alcança `http://127.0.0.1:8081` (é o computador de quem está programando). O Qwen local serve para a demonstração rodando o site com `wrangler pages dev` na mesma máquina, ou exposto por um túnel da Cloudflare com chave.

### Ordem de uma verificação

1. **No navegador:** o verificador (SymPy no Pyodide) confere cada linha contra a anterior, o conjunto solução (ganhou ou perdeu soluções) e a resposta final contra a equação original. Resultado em cerca de 0,3 segundo depois de carregado; funciona sem internet.
2. Se o verificador **provou um erro algébrico**, a dica sai de modelos prontos por tipo de erro (sinal, distributiva, divisão por zero, raiz falsa), sem chamar o modelo. O modelo só entra se o aluno pedir "explique melhor".
3. O modelo é chamado quando: o verificador não decide alguma linha (texto, unidade, montagem do problema); o problema é de juros, porcentagem ou inflação (erros de montagem que o verificador não vê); ou o verificador não achou erro e a resposta não bate com o gabarito.
4. **Fusão, no servidor:** se o verificador provou erro numa linha anterior à apontada pelo modelo, vale a do verificador. "Ganhou soluções" num passo do meio é só aviso. O modelo não pode marcar como errada uma linha que o verificador provou certa; se marcar, o servidor rebaixa para aviso e registra a divergência (sinal para treino).
5. O servidor grava a telemetria e devolve o resultado.

Os vereditos do verificador vêm do navegador, então um aluno poderia forjá-los. Isso só prejudica a dica dele mesmo; mas as amostras de treino guardam a origem (`cas_no_cliente`) e o servidor pode reconferir uma amostra por sorteio, quando houver verificador no servidor.

O SymPy no Pyodide pesa alguns megabytes: carregar só ao abrir o caderno, guardar no cache do service worker para funcionar sem internet, e mostrar "preparando o verificador" na primeira vez. Se ficar pesado demais nos Chromebooks, a alternativa é uma checagem numérica rápida em JavaScript na hora e o SymPy em segundo plano.

## 3. Banco: tabelas e regras

Tudo num arquivo de migração novo em `supabase/migrations/`.

**Telemetria (`public.caderno_verificacoes`).** Sem o conteúdo da resolução, só números.

| Coluna | Para quê |
| :--- | :--- |
| `id`, `user_id`, `criada_em` | |
| `exercicio_id` | qual exercício (nulo se livre) |
| `n_linhas`, `origem` (`caneta` ou `foto`) | |
| `cas_ms`, `cas_decidiu_tudo` | quanto o verificador resolveu sozinho |
| `llm_chamado`, `provedor`, `modelo`, `tokens_entrada`, `tokens_saida`, `llm_ms` | |
| `custo_estimado_usd` | calculado no servidor com a tabela de preços do provedor |
| `primeiro_erro_linha`, `tipo_erro`, `divergencia_cas_llm` | |

Regras: o aluno lê só as próprias; administradores leem todas (`eh_admin()`); ninguém grava pelo navegador (só a Função, com a chave de serviço). O número para investidores é `sum(custo_estimado_usd) / count(*)`, separado em "com modelo" e "só verificador".

**Cota (`public.caderno_uso_diario` e função `consumir_cota(user_id, tokens)`).** Função atômica no banco: recusa se passar do limite diário por aluno (e por turma, quando existir). Chamada pela Função antes do modelo. Para rajadas, usar também o limitador de pedidos da própria Cloudflare.

**Consentimento (`public.consentimentos`).**

| Coluna | |
| :--- | :--- |
| `user_id`, `finalidade` (`dados_para_treino`), `versao_termo` | |
| `maior_de_idade` (sim ou não, declarado) | |
| `concedido_por` (`proprio_aluno` se maior; `responsavel` se menor) | |
| `email_responsavel_hash`, `confirmado_em` | o responsável confirma por um link enviado ao e-mail dele; guardamos só o resumo criptográfico do e-mail |
| `revogado_em` | |

Regras: o aluno lê e revoga o próprio consentimento; conceder só pela função de confirmação do responsável (com privilégio de dono e `search_path` fixo, como `eh_admin()`).

**Dados de treino (esquema `treino`, separado de `public`).**

- `treino.amostras`: `id`, `user_id`, `linha_imagem` (caminho num balde privado do Supabase Storage), `transcricao_modelo`, `transcricao_corrigida`, `veredito_cas`, `saida_llm`, `corrigiu_apos_dica`, `cas_no_cliente`, `criada_em`.
- `revoke all on schema treino from anon, authenticated`: o navegador não lê nem grava nada aqui; só a Função `dados.js` grava, e só se houver consentimento válido.
- Função `apagar_meus_dados_treino()`, chamada pelo aluno ou pelo responsável: apaga as linhas e as imagens. Testar.
- **"Anonimizar" com honestidade:** enquanto o aluno puder pedir para apagar, os dados estão **pseudonimizados** (ligados a ele por `user_id`), não anônimos. A exportação para treino tira o `user_id`, nomes e números de documento do texto; depois de exportado e usado no treino, apagar do modelo não é possível. O termo de consentimento precisa dizer isso.
- Prazo de guarda definido (sugestão: 2 anos) e apagamento automático.

**Testes das regras:** um teste automático (Supabase local com Docker) que prova que um aluno não lê telemetria, consentimento nem amostras de outro, e que o papel do navegador não alcança o esquema `treino`.

## 4. Plano em etapas

| Etapa | Entrega | Pronto quando |
| :--- | :--- | :--- |
| **1. Verificador e caderno digitado** | Rota `#/caderno`; linhas digitadas em LaTeX com prévia KaTeX; `cas.py` portado para Pyodide num Web Worker, com os 11 testes do protótipo rodando na automação mais casos brasileiros (vírgula, %, centavos, raiz falsa, divisão por x); marcas por linha; dicas prontas por tipo de erro; botão "Resolver no caderno" nos exercícios de juros e porcentagem. **Sem modelo, sem custo, sem dado saindo do aparelho** | Funciona sem internet; o verificador acerta todos os casos de teste; abre de um exercício com o enunciado preenchido |
| **2. Leitura da letra** | Canvas com pauta (caneta, dedo, mouse; celular e Chromebook); foto do caderno; Função `ler.js` com o provedor; transcrição editável; comparação de leitores num conjunto de 200 a 300 resoluções escritas pela equipe adulta | Taxa de linhas lidas sem erro medida e registrada; o aluno sempre pode corrigir antes de verificar |
| **3. Cérebro lógico** | Função `verificar.js`, interface de provedores, fusão, validação do JSON, cota, telemetria. **Provedor de produção conforme a seção 0** | Custo médio por verificação visível no painel de administração; nenhuma linha provada certa pelo verificador marcada como errada |
| **4. Coleta de dados** | Consentimento com confirmação do responsável, tabela `turmas` de verdade, esquema `treino`, "apagar meus dados", testes das regras | Revisão por advogado do termo e do fluxo; sem consentimento, nada é gravado (provado por teste) |
| **5. Modelo próprio** | Exportação limpa, ajuste fino (LoRA) de um modelo de 4 a 9 bilhões de parâmetros em placa de vídeo alugada, avaliação contra o provedor atual no mesmo conjunto de teste, troca por `LLM_PROVEDOR=modelo-proprio` | O modelo próprio empata ou ganha no conjunto de teste e custa menos por verificação |
| Depois | Painel do professor: erros mais comuns da turma por tipo | |

## 5. O que não fazer

- Não usar o ajuste antigo do Nemotron de 120 bilhões nem o arquivo `olympiad_superexpert_finetune.jsonl` (texto repetido e rótulos errados).
- Não deixar o modelo decidir sozinho um erro algébrico que o verificador consegue provar.
- Não colocar chave de modelo no front-end, no repositório ou em variável `VITE_*` (tudo que começa com `VITE_` vai para o navegador).
- Não mandar resolução de aluno para fornecedor cujos termos proíbam menores (seção 0), nem para a camada gratuita de nenhum fornecedor.
- Não usar emojis; marcas e ícones só em SVG.

## 6. Pendências para o dono

1. **Provedor de produção para os alunos** (seção 0): modelo aberto hospedado por nós, outro fornecedor que aceite menores, ou autorização escrita do Google.
2. **Advogado:** termo de consentimento dos responsáveis, uso de dados de menores para treinar modelo próprio e a regra do Conselho Nacional de Educação sobre conteúdo de alunos e treino de modelos.
3. **Produção é a Cloudflare?** Se sim, aposentar `netlify.toml` e `plataforma/`.
4. **Limites de cota** por aluno e por turma, por dia.
5. **Prazo de guarda** dos dados de treino.
