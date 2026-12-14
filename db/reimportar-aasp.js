// Reimporta publicacoes a partir das copias cruas salvas em dados/aasp-brutos/.
//
// Serve para o unico cenario em que a AASP ja marcou as publicacoes como baixadas
// (e portanto nao as devolve de novo) mas a gravacao no banco falhou. Rodar:
//
//   npm run reimportar-aasp
//
// E seguro rodar quantas vezes quiser: publicacoes ja importadas sao ignoradas.
// JSON na raiz da pasta entra no escritorio 1 (copias antigas). Subpastas
// numericas entram no escritorio do mesmo numero.

const aasp = require('../servicos/aaspIntimacoes');

const arquivos = aasp.listarArquivosBrutos();

if (!arquivos.length) {
  console.log('Nenhuma copia crua encontrada - nada a reimportar.');
  process.exit(0);
}

let totalNovas = 0;
let falhas = 0;

for (const item of arquivos) {
  try {
    const { total, novas } = aasp.reimportarArquivo(item.caminho, item.escritorioId);
    totalNovas += novas;
    console.log(`${item.caminho}: ${total} publicacao(oes) no arquivo, ${novas} importada(s) agora.`);
  } catch (erro) {
    falhas++;
    console.error(`${item.caminho}: FALHOU - ${erro.message}`);
  }
}

if (falhas) {
  console.error(`${falhas} arquivo(s) falharam. ${totalNovas} publicacao(oes) nova(s) no total.`);
  process.exit(1);
}

console.log(`Reimportacao concluida. ${totalNovas} publicacao(oes) nova(s).`);
