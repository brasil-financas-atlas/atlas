import { shareContent } from '../utils/nativeShare';
import { useHaptics } from '../utils/touchGestures';
import { ProgressContext } from '../context/ProgressContext';
import { AdminContext } from '../context/AdminContext';
import React, { useState, useEffect, useContext, createContext, useMemo, useRef } from 'react';


const DEFAULT_FIXATION_QUESTIONS = [
  {
    pergunta: "Qual instituição define a taxa Selic?",
    alternativas: [
      "Banco Central do Brasil (COPOM)",
      "Comissão de Valores Mobiliários (CVM)",
      "Ministério da Fazenda",
      "B3 - Brasil, Bolsa, Balcão"
    ],
    correta: 0,
    explicacao: "O COPOM (Comitê de Política Monetária do Banco Central) é a autoridade monetária responsável por definir a meta da taxa Selic a cada 45 dias."
  },
  {
    pergunta: "O que é o COPOM?",
    alternativas: [
      "Conselho Operacional de Proteção à Moeda",
      "Comitê de Política Monetária do Banco Central do Brasil",
      "Comissão de Planejamento Orçamentário",
      "Conselho Privado de Operadores de Mercado"
    ],
    correta: 1,
    explicacao: "O COPOM é o órgão do Banco Central que estabelece a diretriz da taxa básica de juros e analisa o relatório de inflação no Brasil."
  },
  {
    pergunta: "Qual a diferença entre B3 e corretora?",
    alternativas: [
      "A B3 cobra juros e a corretora empresta dinheiro",
      "A B3 é a bolsa oficial onde os ativos são liquidados e custodiados; a corretora é a intermediária que conecta o investidor à B3",
      "Não há diferença, ambas são bancos comerciais",
      "A corretora emite ações e a B3 regula os impostos"
    ],
    correta: 1,
    explicacao: "A B3 é o mercado organizado onde ocorrem as negociações e a custódia centralizada dos ativos, enquanto a corretora atua como ponte credenciada de acesso para os investidores."
  },
  {
    pergunta: "Se uma empresa listada fraudar seus resultados, qual instituição investiga?",
    alternativas: [
      "Fundo Garantidor de Créditos (FGC)",
      "Comissão de Valores Mobiliários (CVM)",
      "Secretaria da Receita Federal apenas",
      "Banco Interamericano de Desenvolvimento (BID)"
    ],
    correta: 1,
    explicacao: "A CVM (Comissão de Valores Mobiliários) é a autarquia vinculada ao Ministério da Fazenda que disciplina, fiscaliza e pune irregularidades praticadas por companhias abertas no mercado de valores mobiliários."
  },
  {
    pergunta: "O que o FGC garante ao investidor?",
    alternativas: [
      "Garante lucro fixo em ações e fundos de investimento",
      "Garante a devolução de até R$ 250 mil por CPF e instituição financeira em caso de liquidação/falência bancária de títulos elegíveis (ex: CDB, LCI, LCA)",
      "Garante isenção permanente de Imposto de Renda em operações de Day Trade",
      "Garante reembolso de perdas causadas por volatilidade na bolsa"
    ],
    correta: 1,
    explicacao: "O Fundo Garantidor de Créditos (FGC) protege o correntista/investidor contra insolvência de instituições financeiras associadas, até o limite de R$ 250 mil por CPF/CNPJ por instituição (teto global de R$ 1 milhão a cada 4 anos)."
  }
];

// Embaralhamento deterministico: a mesma aula mostra sempre a mesma ordem,
// mas a alternativa correta deixa de cair sempre na mesma letra.
function hashTexto(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function geradorAleatorio(semente) {
  let a = semente || 1;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Alternativas que dependem da posicao ("Todas as anteriores") ficam onde estao.
const ALTERNATIVA_FIXA = /anteriores|acima|todas as alternativas|nenhuma das alternativas/i;

export function embaralharAlternativas(questao, semente) {
  const alts = questao.alternativas || [];
  if (alts.length < 2 || questao.correta < 0 || questao.correta >= alts.length) return questao;
  const moveis = alts.map((_, i) => i).filter(i => !ALTERNATIVA_FIXA.test(String(alts[i])));
  const rand = geradorAleatorio(hashTexto(semente));
  const ordem = [...moveis];
  for (let i = ordem.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [ordem[i], ordem[j]] = [ordem[j], ordem[i]];
  }
  // posicaoNova[k] = indice original que vai para a posicao k
  const posicaoNova = alts.map((_, i) => i);
  moveis.forEach((slot, k) => { posicaoNova[slot] = ordem[k]; });
  return {
    ...questao,
    alternativas: posicaoNova.map(i => alts[i]),
    correta: posicaoNova.indexOf(questao.correta)
  };
}

const NOTA_MINIMA_CONCLUSAO = 70;

function QuizEngine({ questions, lessonId, onBackToTheory, nextLessonUrl, onContagem }) {
  const { isAuthenticated, inlineEditActive, cmsData, updateLesson, isChief } = useContext(AdminContext);

  // Professor ou colaborador: as edições dele vão para aprovação e não mudam o
  // quiz publicado. Por isso ele edita em cima da própria versão mais nova que
  // ainda espera aprovação. Antes ele editava sempre em cima das questões
  // publicadas (5 na maioria das aulas): cada questão nova substituía a
  // anterior, e parecia que o quiz não passava de 5.
  const minhaVersaoPendente = useMemo(() => {
    if (!isAuthenticated || isChief) return null;
    const doQuiz = (cmsData?.pendingEdits || []).filter(e =>
      (e.resourceType || e.resource_type) === 'lesson' &&
      (e.resourceId || e.resource_id) === lessonId &&
      (e.status || 'pending') === 'pending' &&
      Array.isArray((e.changesJson || e.changes_json || {}).customQuiz)
    );
    if (doQuiz.length === 0) return null;
    const maisNova = doQuiz.reduce((a, b) =>
      (Date.parse(b.createdAt || b.created_at) || 0) > (Date.parse(a.createdAt || a.created_at) || 0) ? b : a
    );
    return (maisNova.changesJson || maisNova.changes_json).customQuiz;
  }, [isAuthenticated, isChief, cmsData, lessonId]);
  const { saveQuizScore, getQuizScore, toggleLessonComplete, completedLessons } = useContext(ProgressContext);

  const baseQuestions = useMemo(() => {
    let rawList = null;
    // Lista do admin vale mesmo vazia: vazia quer dizer "apaguei todas", e não
    // "não mexi". Antes, apagar a última questão trazia de volta as originais.
    if (minhaVersaoPendente) {
      rawList = minhaVersaoPendente;
    } else if (Array.isArray(cmsData?.lessons?.[lessonId]?.customQuiz)) {
      rawList = cmsData.lessons[lessonId].customQuiz;
    } else if (cmsData?.quizzes?.[lessonId] && cmsData.quizzes[lessonId].length > 0) {
      rawList = cmsData.quizzes[lessonId];
    } else if (questions && questions.length > 0) {
      rawList = questions;
    } else {
      rawList = DEFAULT_FIXATION_QUESTIONS;
    }

    const formatted = rawList.map(q => {
      if (q.questao && !q.alternativas && !q.opcoes && !q.options) {
        return {
          pergunta: q.questao,
          alternativas: [
            q.resposta,
            "Requer dados adicionais para determinação exata.",
            "Nenhuma das alternativas anteriores.",
            "O resultado depende de variação cambial não informada."
          ],
          correta: 0,
          explicacao: q.resposta ? `Resolução analítica: ${q.resposta}` : 'Gabarito oficial de resolução.'
        };
      }
      return {
        pergunta: q.pergunta || q.question || q.questao || '',
        alternativas: q.alternativas || q.opcoes || q.options || [],
        correta: q.correta !== undefined ? q.correta : (q.respostaCorreta !== undefined ? q.respostaCorreta : 0),
        explicacao: q.explicacao || q.explanation || q.resposta || ''
      };
    });

    // Deduplicação estrita por texto da pergunta (evita duplicações entre miniQuiz e lista de problemas)
    const seen = new Set();
    return formatted.filter(q => {
      const key = (q.pergunta || '').trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [cmsData, lessonId, questions, minhaVersaoPendente]);

  // Versao exibida ao aluno: alternativas embaralhadas (semente = aula + indice).
  // A edicao do admin continua usando baseQuestions, na ordem original.
  const quizQuestions = useMemo(
    () => baseQuestions.map((q, i) => embaralharAlternativas(q, `${lessonId}#${i}`)),
    [baseQuestions, lessonId]
  );

  // Avisa a página da aula quantas questões existem de fato, para os números
  // das abas e botões acompanharem as edições (antes ficavam sempre em 5).
  useEffect(() => {
    if (onContagem) onContagem(quizQuestions.length);
  }, [quizQuestions.length, onContagem]);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState(null);
  const [submitted, setSubmitted] = useState(false);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  const [answers, setAnswers] = useState([]);

  // Quiz Modal state (Admin)
  const [showModal, setShowModal] = useState(false);
  const [editingQuestionIdx, setEditingQuestionIdx] = useState(null);
  const [qText, setQText] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctIdx, setCorrectIdx] = useState(0);
  const [qExpl, setQExpl] = useState('');

  const openAddModal = () => {
    setEditingQuestionIdx(null);
    setQText('');
    setOptA('');
    setOptB('');
    setOptC('');
    setOptD('');
    setCorrectIdx(0);
    setQExpl('');
    setShowModal(true);
  };

  const openEditModal = (idx) => {
    const q = baseQuestions[idx];
    if (!q) return;
    setEditingQuestionIdx(idx);
    setQText(q.pergunta || '');
    setOptA(q.alternativas?.[0] || '');
    setOptB(q.alternativas?.[1] || '');
    setOptC(q.alternativas?.[2] || '');
    setOptD(q.alternativas?.[3] || '');
    setCorrectIdx(q.correta !== undefined ? q.correta : 0);
    setQExpl(q.explicacao || '');
    setShowModal(true);
  };

  const handleSaveQuestion = (e) => {
    e.preventDefault();
    if (!qText.trim() || !optA.trim() || !optB.trim()) return;

    const newQuestionObj = {
      pergunta: qText.trim(),
      alternativas: [optA.trim(), optB.trim(), optC.trim() || 'N.D.A.', optD.trim() || 'N.D.A.'],
      correta: parseInt(correctIdx, 10),
      explicacao: qExpl.trim() || 'Explicação pedagógica.'
    };

    let updatedList;
    if (editingQuestionIdx !== null) {
      updatedList = baseQuestions.map((q, i) => (i === editingQuestionIdx ? newQuestionObj : q));
    } else {
      updatedList = [...baseQuestions, newQuestionObj];
    }

    if (updateLesson) {
      updateLesson(lessonId, { customQuiz: updatedList });
    }

    // Questão nova: o editor vai direto para ela, em vez de procurar no fim.
    if (editingQuestionIdx === null) irParaQuestao(updatedList.length - 1);

    setShowModal(false);
  };

  // Navegação livre do editor: pula para qualquer questão sem responder as
  // anteriores. Limpa a resposta marcada para a questão abrir do zero.
  const irParaQuestao = (idx) => {
    setCurrentIdx(Math.max(0, idx));
    setSelectedOption(null);
    setSubmitted(false);
    setFinished(false);
  };

  const handleDeleteQuestion = (idx) => {
    if (!window.confirm("Deseja realmente excluir esta questão do quiz?")) return;

    const updatedList = baseQuestions.filter((_, i) => i !== idx);
    if (updateLesson) {
      updateLesson(lessonId, { customQuiz: updatedList });
    }

    if (currentIdx >= updatedList.length) {
      setCurrentIdx(Math.max(0, updatedList.length - 1));
    }
  };

  const { hapticTap, hapticSuccess, hapticError, hapticMilestone } = useHaptics();

  // Formulário de questão (admin). Fica numa variável para aparecer também
  // com o quiz vazio: antes, "Cadastrar Questão" não abria nada nesse caso.
  const modalAdmin = showModal ? (
    <div className="bfa-inline-editor-modal" onClick={() => setShowModal(false)}>
      <div className="bfa-inline-editor-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '560px' }}>
        <h3 style={{ fontSize: '1.1rem', fontWeight: 800, marginBottom: '1rem', color: 'var(--text-primary)' }}>
          {editingQuestionIdx !== null ? 'Editar Questão do Quiz' : 'Nova Questão do Quiz'}
        </h3>
        <form onSubmit={handleSaveQuestion}>
          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: '0.35rem', color: 'var(--text-primary)' }}>
            Enunciado da Pergunta:
          </label>
          <textarea
            value={qText}
            onChange={(e) => setQText(e.target.value)}
            rows={3}
            style={{ width: '100%', padding: '0.65rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--text-primary)', marginBottom: '1rem', outline: 'none' }}
            required
          />

          <div style={{ display: 'grid', gap: '0.5rem', marginBottom: '1rem' }}>
            <input
              type="text"
              placeholder="Alternativa A"
              value={optA}
              onChange={(e) => setOptA(e.target.value)}
              style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
              required
            />
            <input
              type="text"
              placeholder="Alternativa B"
              value={optB}
              onChange={(e) => setOptB(e.target.value)}
              style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
              required
            />
            <input
              type="text"
              placeholder="Alternativa C"
              value={optC}
              onChange={(e) => setOptC(e.target.value)}
              style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
            />
            <input
              type="text"
              placeholder="Alternativa D"
              value={optD}
              onChange={(e) => setOptD(e.target.value)}
              style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
            />
          </div>

          <div style={{ marginBottom: '1rem' }}>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: '0.35rem', color: 'var(--text-primary)' }}>
              Alternativa Correta:
            </label>
            <select
              value={correctIdx}
              onChange={(e) => setCorrectIdx(e.target.value)}
              style={{ width: '100%', padding: '0.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
            >
              <option value={0}>Alternativa A</option>
              <option value={1}>Alternativa B</option>
              <option value={2}>Alternativa C</option>
              <option value={3}>Alternativa D</option>
            </select>
          </div>

          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: '0.35rem', color: 'var(--text-primary)' }}>
            Explicação / Gabarito Comentado:
          </label>
          <textarea
            value={qExpl}
            onChange={(e) => setQExpl(e.target.value)}
            rows={2}
            style={{ width: '100%', padding: '0.65rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--text-primary)', marginBottom: '1.25rem', outline: 'none' }}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button type="button" className="bfa-btn bfa-btn--ghost bfa-btn--sm" onClick={() => setShowModal(false)}>Cancelar</button>
            <button type="submit" className="bfa-btn bfa-btn--verde bfa-btn--sm">Salvar Questão</button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  if (!quizQuestions || quizQuestions.length === 0) {
    return (
      <div style={{ backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-lg)', padding: '2rem', textAlign: 'center' }}>
        <h4 style={{ marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
          Quiz de Fixação
        </h4>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '1rem' }}>Esta aula ainda não possui questões cadastradas.</p>
        {isAuthenticated && inlineEditActive && (
          <button
            type="button"
            className="bfa-btn bfa-btn--ouro bfa-btn--sm"
            onClick={openAddModal}
          >
            + Cadastrar Questão (Admin)
          </button>
        )}
        {modalAdmin}
      </div>
    );
  }

  const currentQ = quizQuestions[currentIdx] || quizQuestions[0];
  const previousHighScore = getQuizScore ? getQuizScore(lessonId) : null;

  const handleSelectOption = (idx) => {
    if (submitted) return;
    hapticTap();
    setSelectedOption(idx);
  };

  const handleSubmitAnswer = () => {
    if (selectedOption === null) return;

    const isCorrect = selectedOption === currentQ.correta;
    const newAnswers = [...answers, { question: currentIdx, isCorrect, selected: selectedOption }];
    setAnswers(newAnswers);
    setSubmitted(true);

    if (isCorrect) {
      hapticSuccess();
      setScore((prev) => prev + 1);
    } else {
      hapticError();
    }
  };

  const handleNextQuestion = () => {
    hapticTap();
    if (currentIdx + 1 < quizQuestions.length) {
      setCurrentIdx((prev) => prev + 1);
      setSelectedOption(null);
      setSubmitted(false);
    } else {
      setFinished(true);
      const finalScore = score + (selectedOption === currentQ.correta && !submitted ? 1 : 0);
      if (finalScore === quizQuestions.length) {
        hapticMilestone();
      }
      if (saveQuizScore) {
        try {
          saveQuizScore(lessonId, finalScore, quizQuestions.length);
        } catch (err) {
          console.warn('[BFA] saveQuizScore error:', err);
        }
      }
      // So conclui a aula com pelo menos 70% de acertos.
      const pctFinal = Math.round((finalScore / quizQuestions.length) * 100);
      if (pctFinal >= NOTA_MINIMA_CONCLUSAO && toggleLessonComplete && completedLessons && !completedLessons.includes(lessonId)) {
        try {
          toggleLessonComplete(lessonId);
        } catch (err) {
          console.warn('[BFA] toggleLessonComplete error:', err);
        }
      }
    }
  };

  const handleRestart = () => {
    hapticTap();
    setCurrentIdx(0);
    setSelectedOption(null);
    setSubmitted(false);
    setScore(0);
    setFinished(false);
    setAnswers([]);
  };

  const handleShareScore = async () => {
    hapticTap();
    if (shareContent) {
      await shareContent({
        title: 'Quiz Brasil Finanças Atlas',
        text: `Acertei ${score} de ${quizQuestions.length} questões no quiz do Brasil Finanças Atlas!`,
        url: window.location.href
      });
    }
  };

  if (finished) {
    const finalScore = score;
    const pct = Math.round((finalScore / quizQuestions.length) * 100);

    return (
      <div style={{ backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-lg)', padding: '2.5rem 2rem', textAlign: 'center', maxWidth: '640px', margin: '0 auto' }}>
        <span className="mono-tag" style={{ color: pct >= 70 ? 'var(--track-finance)' : 'var(--track-brhsic)', fontWeight: 800 }}>
          {pct >= 70 ? 'DESEMPENHO APROVADO' : 'REVISÃO RECOMENDADA'}
        </span>
        <h3 className="headline-punch" style={{ fontSize: '1.75rem', fontWeight: 800, margin: '0.5rem 0', color: 'var(--text-primary)' }}>
          Resultado da Avaliação
        </h3>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginBottom: '1.5rem' }}>
          Você acertou <strong>{finalScore}</strong> de <strong>{quizQuestions.length}</strong> questões ({pct}% de aproveitamento).
        </p>
        {pct < NOTA_MINIMA_CONCLUSAO && (
          <p style={{ color: 'var(--text-primary)', fontSize: '0.9rem', margin: '-0.75rem 0 1.5rem 0' }}>
            A aula é marcada como concluída a partir de {NOTA_MINIMA_CONCLUSAO}% de acertos. Revise a teoria e tente de novo.
          </p>
        )}

        <div style={{ height: '8px', width: '100%', background: 'var(--bg-surface)', borderRadius: '999px', overflow: 'hidden', marginBottom: '2rem' }}>
          <div style={{ height: '100%', width: `${pct}%`, background: pct >= 70 ? 'var(--track-finance)' : 'var(--track-brhsic)', borderRadius: '999px' }} />
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleShareScore}
            className="bfa-btn bfa-btn--ouro"
            style={{ padding: '0.65rem 1.35rem', fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <span>↗</span>
            <span>Compartilhar Resultado</span>
          </button>
          <button
            type="button"
            onClick={handleRestart}
            className="bfa-btn bfa-btn--ghost"
            style={{ padding: '0.65rem 1.35rem', fontSize: '0.88rem' }}
          >
            Refazer Exercícios
          </button>
          {onBackToTheory && (
            <button
              type="button"
              onClick={onBackToTheory}
              className="bfa-btn bfa-btn--secondary-glass"
              style={{ padding: '0.65rem 1.35rem', fontSize: '0.88rem' }}
            >
              Voltar para a Teoria
            </button>
          )}
          {nextLessonUrl && (
            <a
              href={nextLessonUrl}
              className="bfa-btn bfa-btn--verde"
              style={{ padding: '0.65rem 1.35rem', fontSize: '0.88rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <span>Próxima Aula</span>
              <span>→</span>
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-lg)', padding: '2rem' }}>
      {/* Header do Quiz */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', paddingBottom: '0.75rem', borderBottom: '1px solid var(--border-color)' }}>
        <div>
          <span className="mono-tag" style={{ color: 'var(--track-math)', fontWeight: 800, fontSize: '0.72rem' }}>
            VERIFICAÇÃO DE APRENDIZAGEM
          </span>
          <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
            Questão {currentIdx + 1} de {quizQuestions.length}
          </div>
          {minhaVersaoPendente && inlineEditActive && (
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
              Você está vendo sua versão, que aguarda aprovação. Os alunos ainda veem a publicada.
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          {isAuthenticated && inlineEditActive && (
            <div style={{ display: 'flex', gap: '0.35rem' }}>
              <button
                type="button"
                className="bfa-btn bfa-btn--ouro bfa-btn--sm"
                onClick={() => openEditModal(currentIdx)}
                style={{ padding: '0.25rem 0.55rem', fontSize: '0.72rem' }}
              >
                Editar Questão
              </button>
              <button
                type="button"
                className="bfa-btn bfa-btn--ghost bfa-btn--sm"
                onClick={openAddModal}
                style={{ padding: '0.25rem 0.55rem', fontSize: '0.72rem' }}
              >
                + Nova
              </button>
              <button
                type="button"
                className="bfa-btn bfa-btn--ghost bfa-btn--sm"
                onClick={() => handleDeleteQuestion(currentIdx)}
                style={{ padding: '0.25rem 0.55rem', fontSize: '0.72rem', color: '#EF4444' }}
              >
                Excluir
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Barra de Progresso */}
      <div style={{ height: '4px', width: '100%', background: 'var(--bg-surface)', borderRadius: '999px', overflow: 'hidden', marginBottom: '1.75rem' }}>
        <div style={{ height: '100%', width: `${((currentIdx + (submitted ? 1 : 0)) / quizQuestions.length) * 100}%`, background: 'var(--track-math)', transition: 'width 0.3s ease' }} />
      </div>

      {/* Navegação do editor: só aparece no modo de edição */}
      {isAuthenticated && inlineEditActive && (
        <div
          aria-label="Navegação entre questões (edição)"
          style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', padding: '0.6rem 0.75rem', marginBottom: '1.25rem', border: '1px dashed var(--border-color)', borderRadius: 'var(--radius-md)', background: 'var(--bg-surface)' }}
        >
          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginRight: '0.25rem' }}>Ir para:</span>
          <button
            type="button"
            className="bfa-btn bfa-btn--ghost bfa-btn--sm"
            onClick={() => irParaQuestao(currentIdx - 1)}
            disabled={currentIdx === 0}
            aria-label="Questão anterior"
            style={{ padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
          >
            ← Anterior
          </button>
          <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
            {quizQuestions.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => irParaQuestao(i)}
                aria-label={`Ir para a questão ${i + 1}`}
                aria-current={i === currentIdx ? 'true' : undefined}
                style={{
                  minWidth: '1.9rem', height: '1.9rem', padding: '0 0.35rem',
                  borderRadius: 'var(--radius-sm)', cursor: 'pointer',
                  fontSize: '0.75rem', fontWeight: 700,
                  border: i === currentIdx ? '1px solid var(--track-math)' : '1px solid var(--border-color)',
                  background: i === currentIdx ? 'var(--track-math)' : 'var(--bg-app)',
                  color: i === currentIdx ? '#FFFFFF' : 'var(--text-primary)'
                }}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="bfa-btn bfa-btn--ghost bfa-btn--sm"
            onClick={() => irParaQuestao(currentIdx + 1)}
            disabled={currentIdx >= quizQuestions.length - 1}
            aria-label="Próxima questão"
            style={{ padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
          >
            Próxima →
          </button>
          <span style={{ flexBasis: '100%', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            Resposta certa desta questão: <strong style={{ color: 'var(--text-primary)' }}>{String.fromCharCode(65 + currentQ.correta)}) {currentQ.alternativas[currentQ.correta]}</strong>
          </span>
        </div>
      )}

      {/* Pergunta */}
      <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '1.25rem', lineHeight: 1.5 }}>
        {currentQ.pergunta}
      </h3>

      {/* Alternativas */}
      <div style={{ display: 'grid', gap: '0.65rem', marginBottom: '1.5rem' }}>
        {currentQ.alternativas.map((alt, idx) => {
          const isSelected = selectedOption === idx;
          const isCorrect = idx === currentQ.correta;

          let bg = 'var(--bg-surface)';
          let border = '1px solid var(--border-color)';
          let color = 'var(--text-primary)';

          if (submitted) {
            if (isCorrect) {
              bg = 'rgba(16, 185, 129, 0.12)';
              border = '1px solid #10B981';
              color = 'var(--text-primary)';
            } else if (isSelected && !isCorrect) {
              bg = 'rgba(239, 68, 68, 0.12)';
              border = '1px solid #EF4444';
              color = 'var(--text-primary)';
            }
          } else if (isSelected) {
            bg = 'rgba(37, 99, 235, 0.08)';
            border = '1px solid var(--track-math)';
          }

          return (
            <button
              key={idx}
              type="button"
              disabled={submitted}
              onClick={() => handleSelectOption(idx)}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.85rem',
                padding: '0.9rem 1.15rem',
                borderRadius: 'var(--radius-md)',
                background: bg,
                border: border,
                color: 'var(--text-primary)',
                textAlign: 'left',
                width: '100%',
                cursor: submitted ? 'default' : 'pointer',
                fontSize: '0.92rem',
                fontWeight: isSelected ? 700 : 500,
                transition: 'all 0.15s ease',
                boxShadow: isSelected ? '0 0 0 1px var(--track-math)' : 'none',
                minHeight: '48px'
              }}
            >
              <span
                style={{
                  width: '26px',
                  height: '26px',
                  minWidth: '26px',
                  borderRadius: '50%',
                  background: isSelected ? 'var(--track-math)' : 'var(--card)',
                  color: isSelected ? '#FFFFFF' : 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  border: isSelected ? '1px solid var(--track-math)' : '1px solid var(--border-color)',
                  marginTop: '1px',
                  flexShrink: 0
                }}
              >
                {String.fromCharCode(65 + idx)}
              </span>
              <span style={{ flex: 1, color: 'var(--text-primary)', lineHeight: 1.55, fontSize: '0.92rem', wordBreak: 'break-word' }}>
                {alt}
              </span>
            </button>
          );
        })}
      </div>

      {/* Explicação Pedagógica após envio */}
      {submitted && (
        <div
          style={{
            padding: '1rem 1.25rem',
            borderRadius: 'var(--radius-md)',
            background: selectedOption === currentQ.correta ? 'rgba(16, 185, 129, 0.08)' : 'rgba(239, 68, 68, 0.08)',
            borderLeft: `4px solid ${selectedOption === currentQ.correta ? '#10B981' : '#EF4444'}`,
            marginBottom: '1.5rem',
            fontSize: '0.88rem',
            lineHeight: 1.6
          }}
        >
          <div style={{ fontWeight: 800, color: selectedOption === currentQ.correta ? '#059669' : '#DC2626', marginBottom: '0.25rem' }}>
            {selectedOption === currentQ.correta ? 'Correto!' : 'Incorreto.'}
          </div>
          <div style={{ color: 'var(--text-primary)' }}>
            {currentQ.explicacao}
          </div>
        </div>
      )}

      {/* Ações Inferiores */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
        {!submitted ? (
          <button
            type="button"
            disabled={selectedOption === null}
            onClick={handleSubmitAnswer}
            className="bfa-btn bfa-btn--azul"
            style={{ padding: '0.65rem 1.4rem', opacity: selectedOption === null ? 0.5 : 1 }}
          >
            Verificar Resposta
          </button>
        ) : (
          <button
            type="button"
            onClick={handleNextQuestion}
            className="bfa-btn bfa-btn--verde"
            style={{ padding: '0.65rem 1.4rem' }}
          >
            {currentIdx + 1 < quizQuestions.length ? 'Próxima Questão →' : 'Ver Resultado Final'}
          </button>
        )}
      </div>

      {modalAdmin}
    </div>
  );
}


export default QuizEngine;
