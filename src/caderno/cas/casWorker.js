/* Trabalhador em segundo plano que roda o verificador simbólico (SymPy) no navegador
   pelo Pyodide. Fica fora da linha principal para a tela não travar enquanto confere.
   O service worker do site guarda o Pyodide no cache: da segunda vez em diante,
   funciona sem internet. */
import codigoCas from './cas.py?raw';

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';

let pronto = null;

async function preparar() {
  const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE}pyodide.mjs`);
  const pyodide = await loadPyodide({ indexURL: PYODIDE });
  await pyodide.loadPackage(['sympy']);
  pyodide.FS.writeFile('/home/pyodide/cas.py', codigoCas);
  pyodide.runPython('import sys, json\nsys.path.insert(0, "/home/pyodide")\nimport cas');
  return pyodide;
}

self.onmessage = async ({ data }) => {
  const { id, tipo } = data;
  try {
    pronto = pronto || preparar();
    const pyodide = await pronto;
    if (tipo === 'preparar') {
      self.postMessage({ id, ok: true });
      return;
    }
    pyodide.globals.set('entrada_json', JSON.stringify({ linhas: data.linhas, gabarito: data.gabarito || null }));
    const saida = pyodide.runPython(
      'e = json.loads(entrada_json)\njson.dumps(cas.verificar(e["linhas"], e["gabarito"]), default=str)'
    );
    self.postMessage({ id, ok: true, resultado: JSON.parse(saida) });
  } catch (erro) {
    if (tipo === 'preparar') pronto = null; // permite tentar de novo (por exemplo, voltou a internet)
    self.postMessage({ id, ok: false, erro: String(erro && erro.message ? erro.message : erro).slice(0, 300) });
  }
};
