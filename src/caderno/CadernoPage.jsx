import React, { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import BfaIcon from '../components/Icons';
import { montarBanco } from '../pages/ExerciciosPage';
import MarcaLinha from './MarcaLinha';
import CartaoDica from './CartaoDica';
import { mensagemFinal } from './dicas';
import { prepararVerificador, verificarLinhas } from './cas/casCliente';
import './caderno.css';

/* ==========================================================================
   Caderno inteligente, etapa 1: resolução digitada, uma conta por linha.
   O verificador simbólico (SymPy, no próprio navegador) confere cada linha
   contra a anterior e aponta o PRIMEIRO erro com uma dica. Nada sai do
   aparelho: sem servidor e sem inteligência artificial nesta etapa.
   ========================================================================== */

const EXEMPLO = ['M = 2000(1 + 0,1)^2', '= 2000 * 1,21', '= 2420'];

function parametroDoHash(nome) {
  const consulta = (window.location.hash.split('?')[1] || '');
  return new URLSearchParams(consulta).get(nome);
}

function chaveRascunho(exercicioId) {
  return `bfa-caderno:${exercicioId || 'livre'}`;
}

function lerRascunho(exercicioId) {
  try {
    const salvo = JSON.parse(localStorage.getItem(chaveRascunho(exercicioId)) || 'null');
    if (salvo && Array.isArray(salvo.linhas) && salvo.linhas.length) return salvo;
  } catch {
    /* rascunho corrompido: começa do zero */
  }
  return null;
}

function Formula({ latex, texto }) {
  const html = useMemo(() => {
    if (!latex) return null;
    try {
      return katex.renderToString(latex, { throwOnError: false, trust: false, strict: 'ignore' });
    } catch {
      return null;
    }
  }, [latex]);
  if (!html) return <span className="caderno-previa caderno-previa--texto">{texto}</span>;
  // KaTeX gera HTML seguro (trust: false impede links e comandos perigosos).
  return <span className="caderno-previa" dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function CadernoPage() {
  const banco = useMemo(montarBanco, []);
  const [exercicioId, setExercicioId] = useState(() => parametroDoHash('exercicio'));
  const exercicio = useMemo(() => banco.find((q) => q.id === exercicioId) || null, [banco, exercicioId]);
  const gabarito = exercicio ? exercicio.alternativas[exercicio.correta] : null;

  const [enunciado, setEnunciado] = useState('');
  const [linhas, setLinhas] = useState(['']);
  const [resultado, setResultado] = useState(null);
  const [situacao, setSituacao] = useState('carregando'); // carregando | pronto | conferindo | falhou
  const [mensagemErro, setMensagemErro] = useState('');
  const campos = useRef([]);
  const focoPendente = useRef(null);

  // Troca de exercício pelo endereço (#/caderno?exercicio=...)
  useEffect(() => {
    const aoMudar = () => setExercicioId(parametroDoHash('exercicio'));
    window.addEventListener('hashchange', aoMudar);
    return () => window.removeEventListener('hashchange', aoMudar);
  }, []);

  // Carrega o rascunho guardado neste aparelho.
  useEffect(() => {
    const salvo = lerRascunho(exercicioId);
    setLinhas(salvo ? salvo.linhas : ['']);
    setEnunciado(salvo?.enunciado || '');
    setResultado(null);
  }, [exercicioId]);

  // Guarda o rascunho a cada mudança.
  useEffect(() => {
    try {
      localStorage.setItem(chaveRascunho(exercicioId), JSON.stringify({ linhas, enunciado }));
    } catch {
      /* armazenamento cheio ou bloqueado: segue sem rascunho */
    }
  }, [linhas, enunciado, exercicioId]);

  // Liga o verificador assim que a página abre (a primeira vez baixa alguns megabytes).
  useEffect(() => {
    let vivo = true;
    prepararVerificador()
      .then(() => vivo && setSituacao('pronto'))
      .catch(() => vivo && setSituacao('falhou'));
    return () => { vivo = false; };
  }, []);

  useEffect(() => {
    if (focoPendente.current !== null) {
      campos.current[focoPendente.current]?.focus();
      focoPendente.current = null;
    }
  });

  const mudarLinha = (i, valor) => {
    setLinhas((atual) => atual.map((l, k) => (k === i ? valor : l)));
    setResultado(null); // o resultado antigo não vale mais para o texto novo
  };

  const inserirDepois = (i) => {
    setLinhas((atual) => [...atual.slice(0, i + 1), '', ...atual.slice(i + 1)]);
    setResultado(null);
    focoPendente.current = i + 1;
  };

  const removerLinha = (i) => {
    setLinhas((atual) => (atual.length === 1 ? [''] : atual.filter((_, k) => k !== i)));
    setResultado(null);
    focoPendente.current = Math.max(0, i - 1);
  };

  const aoTeclar = (evento, i) => {
    if (evento.key === 'Enter') {
      evento.preventDefault();
      inserirDepois(i);
    } else if (evento.key === 'Backspace' && linhas[i] === '' && linhas.length > 1) {
      evento.preventDefault();
      removerLinha(i);
    } else if (evento.key === 'ArrowUp' && i > 0) {
      evento.preventDefault();
      campos.current[i - 1]?.focus();
    } else if (evento.key === 'ArrowDown' && i < linhas.length - 1) {
      evento.preventDefault();
      campos.current[i + 1]?.focus();
    }
  };

  const conferir = async () => {
    if (!linhas.some((l) => l.trim())) return;
    setSituacao('conferindo');
    setMensagemErro('');
    try {
      setResultado(await verificarLinhas(linhas, gabarito));
      setSituacao('pronto');
    } catch (erro) {
      setSituacao('pronto');
      setMensagemErro(
        erro.message === 'demorou'
          ? 'A conferência demorou demais. Tente dividir a conta em passos menores.'
          : 'Não foi possível conferir agora. Verifique a conexão e tente de novo.'
      );
    }
  };

  const recomecar = () => {
    setLinhas(['']);
    setResultado(null);
    focoPendente.current = 0;
  };

  const primeiroErro = resultado?.primeiro_erro ?? null;
  const estadoDaLinha = (i) => {
    const r = resultado?.linhas?.[i];
    if (!r) return null;
    if (r.estado === 'erro' && r.linha !== primeiroErro) return 'erro_depois';
    return r.estado;
  };

  const resumo = (() => {
    if (!resultado) return null;
    if (primeiroErro) return `Há um erro na linha ${primeiroErro}.`;
    const naoConferidas = resultado.linhas.filter((l) => ['indeciso', 'ilegivel'].includes(l.estado)).length;
    const partes = ['Nenhum erro encontrado nas linhas que deu para conferir.'];
    if (naoConferidas) partes.push(`${naoConferidas} linha(s) não puderam ser conferidas.`);
    return partes.join(' ');
  })();
  const textoFinal = resultado ? mensagemFinal(resultado.final) : null;

  return (
    <main className="caderno-pagina">
      <header className="caderno-cabecalho">
        <p className="caderno-sobretitulo">Caderno inteligente</p>
        <h1>Resolva passo a passo</h1>
        <p className="caderno-instrucao">
          Escreva uma conta por linha, como na calculadora: <code>2x + 3 = 7</code>, <code>1000 * 1,01^24</code>,{' '}
          <code>x = 2 ou x = -3</code>. Uma linha que começa com <code>=</code> continua a conta de cima. Use vírgula
          nos decimais e <code>%</code> para porcentagem. Enter cria a próxima linha.
        </p>
      </header>

      <section className="caderno-enunciado" aria-label="Enunciado">
        {exercicio ? (
          <>
            <div className="caderno-enunciado__origem">
              {exercicio.trilhaRotulo} · {exercicio.aulaTitulo}
            </div>
            <p>{exercicio.pergunta}</p>
            <a className="caderno-link" href="#/caderno">Resolver outro problema</a>
          </>
        ) : (
          <label className="caderno-campo-enunciado">
            <span>Enunciado (opcional)</span>
            <textarea
              rows={2}
              value={enunciado}
              onChange={(e) => setEnunciado(e.target.value)}
              placeholder="Cole aqui o problema que você está resolvendo"
            />
          </label>
        )}
      </section>

      <section className="caderno-folha" aria-label="Sua resolução">
        <ol className="caderno-linhas">
          {linhas.map((texto, i) => {
            const r = resultado?.linhas?.[i];
            const estado = estadoDaLinha(i);
            return (
              <li key={i} className={`caderno-linha${estado === 'erro' ? ' caderno-linha--erro' : ''}`}>
                <span className="caderno-numero" aria-hidden="true">{i + 1}</span>
                <div className="caderno-linha__conteudo">
                  <input
                    ref={(el) => { campos.current[i] = el; }}
                    className="caderno-entrada"
                    value={texto}
                    onChange={(e) => mudarLinha(i, e.target.value)}
                    onKeyDown={(e) => aoTeclar(e, i)}
                    aria-label={`Linha ${i + 1}`}
                    placeholder={i === 0 && linhas.length === 1 ? `ex.: ${EXEMPLO[0]}` : ''}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    inputMode="text"
                  />
                  {r?.latex && <Formula latex={r.latex} texto={texto} />}
                  {r?.estado === 'ilegivel' && (
                    <span className="caderno-nota">Não entendi esta linha. Confira parênteses e sinais.</span>
                  )}
                  {r?.nota === 'arredondamento' && <span className="caderno-nota">Certo, com arredondamento de centavos.</span>}
                  {r?.nota === 'descartou_raiz_falsa' && (
                    <span className="caderno-nota">Certo: você descartou a raiz que não serve.</span>
                  )}
                  {r?.nota === 'substituicao' && (
                    <span className="caderno-nota">Substituição de valores: confira se os dados batem com o enunciado.</span>
                  )}
                </div>
                <MarcaLinha estado={estado} />
                <button
                  type="button"
                  className="caderno-remover"
                  onClick={() => removerLinha(i)}
                  aria-label={`Apagar linha ${i + 1}`}
                  title="Apagar linha"
                >
                  <BfaIcon name="trash" size={16} />
                </button>
              </li>
            );
          })}
        </ol>
        <button type="button" className="caderno-link caderno-nova-linha" onClick={() => inserirDepois(linhas.length - 1)}>
          + Nova linha
        </button>
      </section>

      <div className="caderno-acoes">
        <button
          type="button"
          className="caderno-botao"
          onClick={conferir}
          disabled={situacao !== 'pronto' || !linhas.some((l) => l.trim())}
        >
          <BfaIcon name="check" size={18} />
          {situacao === 'conferindo' ? 'Conferindo...' : 'Conferir resolução'}
        </button>
        <button type="button" className="caderno-botao caderno-botao--secundario" onClick={recomecar}>
          Começar de novo
        </button>
        <span className="caderno-situacao" role="status">
          {situacao === 'carregando' && 'Preparando o verificador (demora só na primeira vez)...'}
          {situacao === 'falhou' && 'Não foi possível carregar o verificador. Confira a internet e recarregue a página.'}
          {mensagemErro}
        </span>
      </div>

      <section aria-live="polite" className="caderno-resultado">
        {resumo && <p className={`caderno-resumo${primeiroErro ? ' caderno-resumo--erro' : ''}`}>{resumo}</p>}
        {primeiroErro && <CartaoDica key={`${primeiroErro}-${resultado.tipo_erro}`} linha={primeiroErro} tipo={resultado.tipo_erro} />}
        {!primeiroErro && resultado?.linhas?.some((l) => l.estado === 'aviso') && (
          <CartaoDica
            linha={resultado.linhas.find((l) => l.estado === 'aviso').linha}
            tipo={resultado.linhas.find((l) => l.estado === 'aviso').tipo}
          />
        )}
        {textoFinal && !primeiroErro && (
          <p className={`caderno-final caderno-final--${resultado.final === 'confere' ? 'ok' : 'atencao'}`}>{textoFinal}</p>
        )}
      </section>

      <p className="caderno-rodape">
        A conferência roda neste aparelho e nada do que você escreve é enviado. Ela prova erros de conta e de álgebra;
        erros de interpretação do problema ainda dependem do gabarito e do professor.
      </p>
    </main>
  );
}
