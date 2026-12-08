import React from 'react';
import { BfaSupabase } from '../utils/supabaseClient.js';
import { comTempoLimite, traduzirErroAuth } from '../utils/authHelpers';
import BfaIcon from '../components/Icons';

/* Não existe lista de usuários aqui, e isso é de propósito.
   Antes havia quatro pares usuário/senha escritos no código — e como este site
   é servido como arquivo estático, "escrito no código" significa "publicado na
   internet". Quem autentica agora é o Supabase Auth, e o papel (aluno/admin) é
   lido do banco a cada carregamento.
   Para criar o primeiro admin, veja a seção 11 de src/data/schema.sql. */

const PAPEIS_ADMIN = ['admin', 'admin_chief'];
// Quem tem acesso ao painel e ao modo de edicao (professores e colaboradores
// editam, mas suas edicoes vao para aprovacao do admin chefe).
const PAPEIS_EQUIPE = ['admin_chief', 'admin', 'teacher', 'collaborator'];
const ROTAS_DE_LOGIN = ['/login', '/auth', '/admin/login', '/confirmacao', '/confirmacao-email', '/auth-confirm', '/auth/confirm', '/auth/callback'];

function ehEquipe(usuario) {
  return !!usuario && PAPEIS_EQUIPE.includes(normalizarPapel(usuario.role));
}
const LOCAL_STORAGE_CMS_KEY = 'bfa_cms_overrides';
const LOCAL_STORAGE_INLINE_EDIT_KEY = 'bfa_inline_edit_mode';
const LOCAL_STORAGE_THEME_KEY = 'bfa_theme_preference';

function normalizarPapel(role) {
  if (!role) return 'student';
  const r = String(role).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (r === 'adminchief' || r === 'admin_chief' || r === 'chief' || r === 'admin-chief') return 'admin_chief';
  if (r === 'admin' || r === 'administrator' || r === 'administrador') return 'admin';
  if (r === 'teacher' || r === 'professor') return 'teacher';
  if (r === 'collaborator' || r === 'colaborador') return 'collaborator';
  return r;
}

const CMS_PUBLICADO_URL = 'src/data/overrides.json';
const CMS_VAZIO = { lastUpdated: null, modules: [], lessons: {}, news: [], quizzes: {}, overrides: {}, pendingEdits: [] };

function normalizarCms(dados) {
  if (!dados || typeof dados !== 'object') return { ...CMS_VAZIO };
  return {
    lastUpdated: dados.lastUpdated || null,
    modules: Array.isArray(dados.modules) ? dados.modules : [],
    news: Array.isArray(dados.news) ? dados.news : [],
    lessons: dados.lessons && !Array.isArray(dados.lessons) ? dados.lessons : {},
    quizzes: dados.quizzes && !Array.isArray(dados.quizzes) ? dados.quizzes : {},
    overrides: dados.overrides && typeof dados.overrides === 'object' ? dados.overrides : {},
    pendingEdits: Array.isArray(dados.pendingEdits) ? dados.pendingEdits : []
  };
}

function paraTempo(valor) {
  const t = valor ? Date.parse(valor) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

function comHorario(dados) {
  return { ...dados, lastUpdated: new Date().toISOString() };
}

const AVAILABLE_THEMES = [
  {
    id: 'brasil-atlas',
    name: 'Brasil Atlas Classic',
    description: 'Identidade clássica BFA: Verde Floresta (#1B6B3A), Azul Marinho (#1B3A5C) e Ouro Âmbar (#C8963E).',
    colors: ['#1B6B3A', '#1B3A5C', '#C8963E']
  },
  {
    id: 'b3-corporate',
    name: 'Executive Financial / B3 Corporate',
    description: 'Visual corporativo de alta finanças: Azul Corporativo (#0A2540), Grafite (#1A1F36) e Verde Investimento (#00D4B2).',
    colors: ['#0A2540', '#1A1F36', '#00D4B2']
  },
  {
    id: 'khan-minimalist',
    name: 'Khan Minimalist Academy',
    description: 'Estilo acadêmico minimalista: Cinza Neutro (#212529), Azul Acadêmico (#0056B3) e Branco Puro (#FFFFFF).',
    colors: ['#212529', '#0056B3', '#FFFFFF']
  },
  {
    id: 'dark-obsidian',
    name: 'Dark Obsidian Pro',
    description: 'Modo escuro profissional: Preto Obscuridade (#0D1117), Neon Emerald (#10B981) e Ouro Escuro (#D97706).',
    colors: ['#0D1117', '#10B981', '#D97706']
  }
];

export const AdminContext = React.createContext(null);

export function AdminProvider({ children }) {
  // A sessão não é lida do localStorage de propósito: se o papel viesse de lá,
  // bastaria editar o navegador para se declarar admin. Quem guarda a sessão é
  // o Supabase; o papel vem do banco.
  const [currentUser, setCurrentUser] = React.useState(null);
  const [carregandoSessao, setCarregandoSessao] = React.useState(true);
  const [statusPublicacao, setStatusPublicacao] = React.useState('idle'); // idle | publicando | publicado | erro
  const [erroPublicacao, setErroPublicacao] = React.useState('');
  // Aviso discreto (sem alert) para quem precisa de aprovacao do admin chefe.
  const [aviso, setAviso] = React.useState(null);
  const avisoTimerRef = React.useRef(null);
  const mostrarAviso = React.useCallback((texto) => {
    clearTimeout(avisoTimerRef.current);
    setAviso(texto);
    avisoTimerRef.current = setTimeout(() => setAviso(null), 4500);
  }, []);
  React.useEffect(() => () => clearTimeout(avisoTimerRef.current), []);

  const [cmsData, setCmsData] = React.useState(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_CMS_KEY);
      return saved ? normalizarCms(JSON.parse(saved)) : { ...CMS_VAZIO };
    } catch (e) {
      return { ...CMS_VAZIO };
    }
  });

  // Recupera a sessão e carrega o conteúdo publicado.
  //
  // Ordem de preferência: banco primeiro, `overrides.json` como reserva. A
  // reserva existe para o site não regredir enquanto o Supabase não estiver
  // configurado, e deixa de ser usada sozinha quando estiver.
  React.useEffect(() => {
    let cancelado = false;

    const adotarSeMaisNovo = (publicado) => {
      if (cancelado || !publicado) return;
      // As pendências vêm só da tabela pending_edits. Versões antigas do site
      // publicavam a lista junto com o conteúdo, e ela ressuscitava daqui.
      setCmsData(local => (
        paraTempo(publicado.lastUpdated) >= paraTempo(local.lastUpdated)
          ? { ...normalizarCms(publicado), pendingEdits: local.pendingEdits || [] }
          : local
      ));
    };

    const normalizarPendentes = (pending) => pending.map(p => ({
      id: p.id,
      authorName: p.author_name || p.authorName || 'Colaborador',
      resourceType: p.resource_type || p.resourceType,
      resourceId: p.resource_id || p.resourceId,
      changesJson: p.changes_json || p.changesJson,
      createdAt: p.created_at || p.createdAt,
      status: p.status || 'pending'
    }));

    const carregarPublicadoEmArquivo = async () => {
      try {
        const res = await fetch(`${CMS_PUBLICADO_URL}?v=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) adotarSeMaisNovo(await res.json());
      } catch (erro) {
        console.warn('Nao foi possivel carregar o conteudo publicado:', erro);
      }
    };

    const carregar = async () => {
      const sp = BfaSupabase;

      if (!sp || !sp.isConfigured()) {
        if (!cancelado) setCarregandoSessao(false);
        await carregarPublicadoEmArquivo();
        return;
      }

      // 1. Sessao: libera a tela assim que souber quem esta logado (ou
      //    desistir depois do tempo limite), sem esperar o conteudo.
      try {
        const sessao = await comTempoLimite(sp.restoreSession());
        if (!cancelado && ehEquipe(sessao)) setCurrentUser(sessao);
      } catch (erro) {
        console.warn('[BFA] Sessao nao recuperada:', erro && erro.message);
      }
      if (!cancelado) setCarregandoSessao(false);

      // 2. Conteudo e pendencias em segundo plano.
      let doBanco = null;
      try {
        doBanco = await comTempoLimite(sp.fetchSiteContent());
        if (doBanco) adotarSeMaisNovo(doBanco);
      } catch (erro) {
        console.warn('[BFA] Conteudo do banco indisponivel:', erro && erro.message);
      }

      try {
        const pending = await comTempoLimite(sp.fetchPendingEdits());
        // Lista vazia também vale: limpa pendências velhas guardadas neste navegador.
        if (!cancelado && Array.isArray(pending)) {
          setCmsData(prev => ({ ...prev, pendingEdits: normalizarPendentes(pending) }));
        }
      } catch (pErr) {
        console.warn('[BFA] Não foi possível carregar pendências do Supabase:', pErr);
      }

      if (!doBanco) await carregarPublicadoEmArquivo();
    };

    carregar();
    return () => { cancelado = true; };
  }, []);

  // Começa desligado. Quando a sessão do Supabase é recuperada, o efeito que
  // observa `currentUser` liga de volta se a pessoa deixou ligado antes.
  const [inlineEditActive, setInlineEditActiveState] = React.useState(() => {
    try {
      return localStorage.getItem(LOCAL_STORAGE_INLINE_EDIT_KEY) === 'true';
    } catch (e) {
      return false;
    }
  });

  const [currentTheme, setCurrentThemeState] = React.useState(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_THEME_KEY);
      if (saved && AVAILABLE_THEMES.some(t => t.id === saved)) return saved;
      return 'brasil-atlas';
    } catch (e) {
      return 'brasil-atlas';
    }
  });

  React.useEffect(() => {
    document.documentElement.setAttribute('data-theme', currentTheme);
    document.body.setAttribute('data-theme', currentTheme);
    document.body.className = `theme-${currentTheme}`;
    try {
      localStorage.setItem(LOCAL_STORAGE_THEME_KEY, currentTheme);
    } catch (e) {}
  }, [currentTheme]);

  React.useEffect(() => {
    if (currentUser) {
      const savedMode = localStorage.getItem(LOCAL_STORAGE_INLINE_EDIT_KEY);
      if (savedMode === null || savedMode === 'true') {
        setInlineEditActiveState(true);
        localStorage.setItem(LOCAL_STORAGE_INLINE_EDIT_KEY, 'true');
      }
    } else {
      setInlineEditActiveState(false);
    }
  }, [currentUser]);

  // Login unico: o aluno, o professor e o admin entram pela mesma tela (senha,
  // codigo por e-mail ou Google/Facebook/Apple). Sempre que a sessao do Supabase
  // muda, o papel e lido do banco; se for da equipe, as funcoes de admin ligam
  // na hora e quem acabou de entrar pela tela de login vai direto ao painel.
  React.useEffect(() => {
    const sp = BfaSupabase;
    const client = sp && sp.isConfigured() ? sp.client : null;
    if (!client || !client.auth || !client.auth.onAuthStateChange) return undefined;

    const { data } = client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setCurrentUser(null);
        setInlineEditActive(false);
        return;
      }
      if (event !== 'SIGNED_IN' && event !== 'USER_UPDATED') return;

      // O Supabase pede para nao chamar o banco dentro deste callback.
      setTimeout(async () => {
        const usuario = await sp.restoreSession();
        if (!ehEquipe(usuario)) {
          setCurrentUser(null);
          return;
        }
        setCurrentUser((anterior) => {
          if (!anterior || anterior.id !== usuario.id) setInlineEditActive(true);
          return usuario;
        });

        let veioDoLogin = false;
        try {
          veioDoLogin = sessionStorage.getItem('bfa_login_pendente') === '1';
          sessionStorage.removeItem('bfa_login_pendente');
        } catch (e) {}
        const rota = (window.location.hash || '').replace(/^#/, '').split('?')[0] || '/';
        let definindoSenha = false;
        try { definindoSenha = sessionStorage.getItem('bfa_definindo_senha') === '1'; } catch (e) {}
        if (event === 'SIGNED_IN' && !definindoSenha && (veioDoLogin || ROTAS_DE_LOGIN.includes(rota))) {
          window.location.hash = '#/admin';
        }
      }, 0);
    });

    return () => {
      if (data && data.subscription) data.subscription.unsubscribe();
    };
  }, []);

  React.useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_CMS_KEY, JSON.stringify(cmsData));
  }, [cmsData]);

  const setInlineEditActive = (valueOrFn) => {
    setInlineEditActiveState(prev => {
      const nextVal = typeof valueOrFn === 'function' ? valueOrFn(prev) : valueOrFn;
      try {
        localStorage.setItem(LOCAL_STORAGE_INLINE_EDIT_KEY, String(nextVal));
      } catch (e) {}
      return nextVal;
    });
  };

  const toggleInlineEdit = () => {
    setInlineEditActive(prev => !prev);
  };

  const setTheme = (themeId) => {
    if (AVAILABLE_THEMES.some(t => t.id === themeId)) {
      setCurrentThemeState(themeId);
    }
  };

  // Login por e-mail e senha do Supabase Auth. Não existe caminho alternativo:
  // se o banco não estiver configurado, ninguém entra. É melhor assim do que
  // manter uma senha de emergência escrita num arquivo público.
  const login = async (email, password) => {
    const sp = BfaSupabase;
    if (!sp || !sp.isConfigured()) {
      return { success: false, error: 'Banco de dados não configurado. Fale com quem administra o site.' };
    }

    let res;
    try {
      res = await comTempoLimite(sp.signInUser(String(email).trim(), password));
    } catch (erro) {
      return { success: false, error: traduzirErroAuth(erro) };
    }
    if (res.success && !ehEquipe(res.user)) {
      return { ...res, isStaff: false };
    }
    if (res.success) {
      setCurrentUser(res.user);
      setInlineEditActive(true);

      // Carrega pendências ao logar
      try {
        const pending = await comTempoLimite(sp.fetchPendingEdits());
        if (Array.isArray(pending)) {
          const normalizedPending = pending.map(p => ({
            id: p.id,
            authorName: p.author_name || p.authorName || 'Colaborador',
            resourceType: p.resource_type || p.resourceType,
            resourceId: p.resource_id || p.resourceId,
            changesJson: p.changes_json || p.changesJson,
            createdAt: p.created_at || p.createdAt,
            status: p.status || 'pending'
          }));
          setCmsData(prev => ({
            ...prev,
            pendingEdits: normalizedPending
          }));
        }
      } catch (pErr) {
        console.warn('[BFA] Não foi possível carregar pendências no login:', pErr);
      }

      return res;
    }
    return { success: false, error: res.error || 'E-mail ou senha incorretos' };
  };

  const logout = async () => {
    const sp = BfaSupabase;
    // Encerrar de verdade importa: sem isto o token de acesso continua válido
    // no navegador depois de "sair".
    if (sp && sp.isConfigured()) await sp.signOutUser();
    setCurrentUser(null);
    setInlineEditActive(false);
    setStatusPublicacao('idle');
  };

  // Publicar é o que substituiu o botão de token. Não pede credencial nenhuma:
  // quem verifica a permissão é o banco, pela política "Somente admin altera
  // conteúdo". Se a conta não for admin, a gravação é recusada lá — e não por
  // uma checagem no navegador, que qualquer pessoa poderia burlar.
  const publicarConteudo = async () => {
    const sp = BfaSupabase;
    if (!sp || !sp.isConfigured()) {
      setStatusPublicacao('erro');
      setErroPublicacao('Banco de dados não configurado.');
      return { success: false };
    }

    setStatusPublicacao('publicando');
    setErroPublicacao('');

    // Pendências não vão para o conteúdo público: moram em pending_edits.
    const { pendingEdits: _pendencias, ...conteudoPublico } = cmsData;
    const res = await sp.saveSiteContent(conteudoPublico);
    if (res.success) {
      setStatusPublicacao('publicado');
      setTimeout(() => setStatusPublicacao('idle'), 4000);
    } else {
      setStatusPublicacao('erro');
      setErroPublicacao(res.error || 'Erro ao publicar');
    }
    return res;
  };

  // Se o usuário não for Admin Chief (ou seja, for admin, teacher ou colaborador), a edição vai para a fila de aprovação (Pending Edit)
  const userRole = normalizarPapel(currentUser?.role);
  const isChief = userRole === 'admin_chief';
  const isAdmin = PAPEIS_ADMIN.includes(userRole);
  const needsApproval = !isChief;

  const updateLesson = (lessonId, updatedData) => {
    if (needsApproval) {
      const pendingObj = {
        id: `edit_${Date.now()}`,
        authorName: currentUser.name || currentUser.username || currentUser.email,
        resourceType: 'lesson',
        resourceId: lessonId,
        changesJson: updatedData,
        createdAt: new Date().toISOString(),
        status: 'pending'
      };

      if (BfaSupabase && BfaSupabase.isConfigured()) {
        BfaSupabase.submitPendingEdit('lesson', lessonId, updatedData, currentUser.name || currentUser.email);
      }

      setCmsData(prev => comHorario({
        ...prev,
        pendingEdits: [pendingObj, ...(prev.pendingEdits || [])]
      }));

      mostrarAviso('Alteração enviada para o admin chefe. Ela aparece como "Aguardando aprovação" até ser aprovada.');
      return;
    }

    // Caso seja Admin Chief, aplica imediatamente
    setCmsData(prev => comHorario({
      ...prev,
      lessons: { ...prev.lessons, [lessonId]: { ...(prev.lessons?.[lessonId] || {}), ...updatedData } }
    }));
  };

  const addNews = (newsItem) => {
    const item = { id: `news_${Date.now()}`, date: new Date().toISOString().split('T')[0], ...newsItem };

    if (needsApproval) {
      if (BfaSupabase && BfaSupabase.isConfigured()) {
        BfaSupabase.submitPendingEdit('news', item.id, newsItem, currentUser.name || currentUser.email);
      }
      setCmsData(prev => comHorario({
        ...prev,
        pendingEdits: [{ id: item.id, authorName: currentUser.name || currentUser.email, resourceType: 'news', resourceId: item.id, changesJson: newsItem, createdAt: new Date().toISOString(), status: 'pending' }, ...(prev.pendingEdits || [])]
      }));
      mostrarAviso('Notícia enviada para aprovação do admin chefe.');
      return;
    }

    setCmsData(prev => comHorario({ ...prev, news: [item, ...(prev.news || [])] }));
  };

  const saveOverride = (id, newContent) => {
    if (needsApproval) {
      if (BfaSupabase && BfaSupabase.isConfigured()) {
        BfaSupabase.submitPendingEdit('override', id, { text: newContent }, currentUser.name || currentUser.email);
      }
      setCmsData(prev => comHorario({
        ...prev,
        pendingEdits: [{ id: `edit_${Date.now()}`, authorName: currentUser.name || currentUser.email, resourceType: 'override', resourceId: id, changesJson: { text: newContent }, createdAt: new Date().toISOString(), status: 'pending' }, ...(prev.pendingEdits || [])]
      }));
      mostrarAviso('Alteração de texto enviada para aprovação do admin chefe.');
      return;
    }

    setCmsData(prev => {
      const currentOverrides = prev.overrides || {};
      const updatedOverrides = { ...currentOverrides };
      if (newContent === null || newContent === undefined) {
        delete updatedOverrides[id];
      } else {
        updatedOverrides[id] = newContent;
      }
      const updatedCms = comHorario({ ...prev, overrides: updatedOverrides });
      try {
        localStorage.setItem(LOCAL_STORAGE_CMS_KEY, JSON.stringify(updatedCms));
      } catch (e) {}
      return updatedCms;
    });
  };

  const addModule = (subjectKey, moduleObj) => {
    const modItem = { slug: `modulo-${Date.now()}`, title: moduleObj.title || moduleObj.titulo, aulas: [], ...moduleObj };

    if (needsApproval) {
      if (BfaSupabase && BfaSupabase.isConfigured()) {
        BfaSupabase.submitPendingEdit('module', `${subjectKey}-${modItem.slug}`, modItem, currentUser.name || currentUser.email);
      }
      setCmsData(prev => comHorario({
        ...prev,
        pendingEdits: [{ id: `edit_${Date.now()}`, authorName: currentUser.name || currentUser.email, resourceType: 'module', resourceId: `${subjectKey}-${modItem.slug}`, changesJson: { subjectKey, module: modItem }, createdAt: new Date().toISOString(), status: 'pending' }, ...(prev.pendingEdits || [])]
      }));
      mostrarAviso('Novo módulo enviado para aprovação do admin chefe.');
      return;
    }

    setCmsData(prev => {
      const currentMods = prev.modules || [];
      return comHorario({ ...prev, modules: [...currentMods, { subjectKey, ...modItem }] });
    });
  };

  const addExercise = (exObj) => {
    const item = { id: `ex_${Date.now()}`, module: exObj.module || 'Geral', difficulty: exObj.difficulty || 'Médio', title: exObj.title, question: exObj.question, answer: exObj.answer, category: exObj.category || 'fixacao' };

    if (needsApproval) {
      if (BfaSupabase && BfaSupabase.isConfigured()) {
        BfaSupabase.submitPendingEdit('exercise', item.id, item, currentUser.name || currentUser.email);
      }
      setCmsData(prev => comHorario({
        ...prev,
        pendingEdits: [{ id: item.id, authorName: currentUser.name || currentUser.email, resourceType: 'exercise', resourceId: item.id, changesJson: item, createdAt: new Date().toISOString(), status: 'pending' }, ...(prev.pendingEdits || [])]
      }));
      mostrarAviso('Exercício enviado para aprovação do admin chefe.');
      return;
    }

    setCmsData(prev => {
      const currentExs = prev.exercises || [];
      return comHorario({ ...prev, exercises: [item, ...currentExs] });
    });
  };

  const deleteExercise = (exId) => {
    if (needsApproval) {
      mostrarAviso('Exclusões são feitas pelo admin chefe. Peça a ele.');
      return;
    }
    setCmsData(prev => comHorario({
      ...prev,
      exercises: (prev.exercises || []).filter(e => e.id !== exId)
    }));
  };

  const deleteNews = (newsId) => {
    if (needsApproval) {
      mostrarAviso('Exclusões são feitas pelo admin chefe. Peça a ele.');
      return;
    }
    setCmsData(prev => comHorario({
      ...prev,
      news: (prev.news || []).filter(n => n.id !== newsId)
    }));
  };

  // Funções exclusivas do Admin Chief para aprovar/rejeitar edições
  // Só tira da lista depois que o banco confirmar. Antes a lista era limpa
  // na tela mesmo quando o banco recusava, e a pendência voltava ao recarregar.
  const approvePendingEdit = async (editId) => {
    const targetEdit = (cmsData.pendingEdits || []).find(e => e.id === editId || e._id === editId);
    if (!targetEdit) return;

    if (BfaSupabase && BfaSupabase.isConfigured()) {
      const ok = await BfaSupabase.updatePendingEditStatus(editId, 'approved');
      if (!ok) {
        mostrarAviso('O banco não registrou a aprovação. Confira a conexão e tente de novo.');
        return;
      }
    }

    // Cada questão que o colaborador cadastra gera uma versão nova do quiz
    // inteiro, que já inclui as anteriores. Aprovada uma versão, as mais velhas
    // do mesmo quiz ficam sem sentido: aprovar uma delas depois apagaria
    // questões. Elas são fechadas junto, com uma observação.
    const tipo = (e) => e.resourceType || e.resource_type;
    const alvo = (e) => e.resourceId || e.resource_id;
    const ehQuiz = (e) => Array.isArray((e.changesJson || e.changes_json || {}).customQuiz);
    const quando = (e) => Date.parse(e.createdAt || e.created_at) || 0;
    const superadas = ehQuiz(targetEdit)
      ? (cmsData.pendingEdits || []).filter(e =>
          e.id !== editId && tipo(e) === 'lesson' && alvo(e) === alvo(targetEdit) &&
          ehQuiz(e) && quando(e) <= quando(targetEdit))
      : [];
    const idsSuperadas = new Set(superadas.map(e => e.id));
    if (superadas.length && BfaSupabase && BfaSupabase.isConfigured()) {
      await Promise.all(superadas.map(e =>
        BfaSupabase.updatePendingEditStatus(e.id, 'rejected', 'Substituída por uma versão mais nova do mesmo quiz, já aprovada.')
      ));
    }

    setCmsData(prev => {
      const remainingPending = (prev.pendingEdits || []).filter(e => e.id !== editId && e._id !== editId && !idsSuperadas.has(e.id));

      const resType = targetEdit.resourceType || targetEdit.resource_type;
      const resId = targetEdit.resourceId || targetEdit.resource_id;
      const changes = targetEdit.changesJson || targetEdit.changes_json || {};

      let updatedLessons = { ...prev.lessons };
      let updatedOverrides = { ...(prev.overrides || {}) };
      let updatedNews = [...(prev.news || [])];
      let updatedExercises = [...(prev.exercises || [])];
      let updatedModules = [...(prev.modules || [])];

      if (resType === 'lesson') {
        updatedLessons[resId] = {
          ...(updatedLessons[resId] || {}),
          ...changes
        };
      } else if (resType === 'override') {
        updatedOverrides[resId] = changes.text !== undefined ? changes.text : changes;
      } else if (resType === 'news') {
        updatedNews = [changes, ...updatedNews];
      } else if (resType === 'exercise') {
        updatedExercises = [changes, ...updatedExercises];
      } else if (resType === 'module') {
        updatedModules = [...updatedModules, changes.module || changes];
      }

      return comHorario({
        ...prev,
        lessons: updatedLessons,
        overrides: updatedOverrides,
        news: updatedNews,
        exercises: updatedExercises,
        modules: updatedModules,
        pendingEdits: remainingPending
      });
    });
  };

  const rejectPendingEdit = async (editId, reason = '') => {
    if (BfaSupabase && BfaSupabase.isConfigured()) {
      const ok = await BfaSupabase.updatePendingEditStatus(editId, 'rejected', reason);
      if (!ok) {
        mostrarAviso('O banco não registrou a rejeição. Confira a conexão e tente de novo.');
        return;
      }
    }

    setCmsData(prev => comHorario({
      ...prev,
      pendingEdits: (prev.pendingEdits || []).filter(e => e.id !== editId && e._id !== editId)
    }));
  };

  const value = {
    adminUser: currentUser,
    isAuthenticated: !!currentUser,
    isAdmin,
    isChief,
    isAdminChief: isChief,
    userRole,
    carregandoSessao,
    isStaff: ehEquipe(currentUser),
    login,
    logout,
    publicarConteudo,
    statusPublicacao,
    erroPublicacao,
    cmsData,
    updateLesson,
    addModule,
    addNews,
    deleteNews,
    addExercise,
    deleteExercise,
    inlineEditActive,
    setInlineEditActive,
    toggleInlineEdit,
    saveOverride,
    approvePendingEdit,
    rejectPendingEdit,
    currentTheme,
    setTheme,
    availableThemes: AVAILABLE_THEMES,
    themePreference: currentTheme,
    setThemePreference: setTheme
  };

  return (
    <AdminContext.Provider value={value}>
      {children}
      {aviso && (
        <div
          role="status"
          aria-live="polite"
          className="bfa-aviso-equipe"
          style={{
            position: 'fixed', left: '50%', bottom: '1.25rem', transform: 'translateX(-50%)',
            zIndex: 10000, maxWidth: 'min(560px, calc(100vw - 2rem))',
            display: 'flex', alignItems: 'center', gap: '0.6rem',
            padding: '0.75rem 1rem', borderRadius: '10px',
            backgroundColor: '#1E293B', color: '#FFFFFF',
            fontSize: '0.875rem', lineHeight: 1.4, boxShadow: '0 8px 24px rgba(0,0,0,0.25)'
          }}
        >
          <BfaIcon name="alert" size={16} color="#FFFFFF" />
          <span style={{ flex: 1 }}>{aviso}</span>
          <button
            type="button"
            onClick={() => setAviso(null)}
            aria-label="Fechar aviso"
            style={{ background: 'none', border: 'none', color: '#FFFFFF', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
          >
            <BfaIcon name="close" size={14} color="#FFFFFF" />
          </button>
        </div>
      )}
    </AdminContext.Provider>
  );
}



