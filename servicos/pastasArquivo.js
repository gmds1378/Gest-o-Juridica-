// Onde o arquivo de cada escritorio fica no disco.
// O escritorio 1 ainda le a pasta antiga (uploads/modelos e uploads/documentos).

const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..', 'uploads');

function pastaDoEscritorio(escritorioId, subpasta) {
  return path.join(RAIZ, String(escritorioId), subpasta);
}

function caminhoLegado(subpasta, nomeArquivo) {
  return path.join(RAIZ, subpasta, nomeArquivo);
}

function caminhoAbsoluto(subpasta, nomeArquivo, escritorioId) {
  if (escritorioId) {
    const novo = path.join(pastaDoEscritorio(escritorioId, subpasta), nomeArquivo);
    if (fs.existsSync(novo)) return novo;
    if (Number(escritorioId) === 1) {
      const legado = caminhoLegado(subpasta, nomeArquivo);
      if (fs.existsSync(legado)) return legado;
    }
    return novo;
  }
  return caminhoLegado(subpasta, nomeArquivo);
}

function caminhoParaGravar(subpasta, nomeArquivo, escritorioId) {
  const pasta = pastaDoEscritorio(escritorioId, subpasta);
  fs.mkdirSync(pasta, { recursive: true });
  return path.join(pasta, nomeArquivo);
}

function removerArquivo(subpasta, nomeArquivo, escritorioId) {
  if (!nomeArquivo) return;
  const caminhos = [];
  if (escritorioId) caminhos.push(path.join(pastaDoEscritorio(escritorioId, subpasta), nomeArquivo));
  if (!escritorioId || Number(escritorioId) === 1) caminhos.push(caminhoLegado(subpasta, nomeArquivo));
  for (const caminho of caminhos) fs.unlink(caminho, () => {});
}

module.exports = {
  pastaDoEscritorio,
  caminhoAbsoluto,
  caminhoParaGravar,
  removerArquivo
};
