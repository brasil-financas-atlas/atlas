/* Interface do verificador para as telas: verificarLinhas(linhas, gabarito) -> resultado.
   Um só trabalhador para o site inteiro. Se uma conta travar (o SymPy pode demorar
   em expressões enormes), o trabalhador é reiniciado e a resposta vem como "demorou". */

const LIMITE_MS = 15000;
const LIMITE_PREPARO_MS = 120000; // primeira carga baixa alguns megabytes

let trabalhador = null;
let proximoId = 1;
const pendentes = new Map();

function criar() {
  trabalhador = new Worker(new URL('./casWorker.js', import.meta.url), { type: 'module' });
  trabalhador.onmessage = ({ data }) => {
    const p = pendentes.get(data.id);
    if (!p) return;
    pendentes.delete(data.id);
    clearTimeout(p.relogio);
    if (data.ok) p.resolver(data.resultado);
    else p.rejeitar(new Error(data.erro || 'falha no verificador'));
  };
  trabalhador.onerror = (evento) => {
    evento.preventDefault();
    reiniciar(new Error('o verificador parou'));
  };
}

function reiniciar(motivo) {
  if (trabalhador) trabalhador.terminate();
  trabalhador = null;
  pendentes.forEach((p) => {
    clearTimeout(p.relogio);
    p.rejeitar(motivo);
  });
  pendentes.clear();
}

function enviar(mensagem, limite) {
  if (!trabalhador) criar();
  const id = proximoId++;
  return new Promise((resolver, rejeitar) => {
    const relogio = setTimeout(() => reiniciar(new Error('demorou')), limite);
    pendentes.set(id, { resolver, rejeitar, relogio });
    trabalhador.postMessage({ id, ...mensagem });
  });
}

let preparo = null;

/** Baixa e liga o verificador. Chame ao abrir o caderno para a primeira conferência ser rápida. */
export function prepararVerificador() {
  preparo = preparo || enviar({ tipo: 'preparar' }, LIMITE_PREPARO_MS).catch((erro) => {
    preparo = null;
    throw erro;
  });
  return preparo;
}

export async function verificarLinhas(linhas, gabarito) {
  await prepararVerificador();
  return enviar({ tipo: 'verificar', linhas, gabarito }, LIMITE_MS);
}
