// Acervo de documentos: Google Drive via rclone quando o config existe
// (/etc/rclone-gestao.conf na VM). Sem rclone, os arquivos ficam em
// uploads/documentos/ (desenvolvimento local).
//
// Pasta no Drive (separada do backup diario): AcervoDocumentos/ativos e
// AcervoDocumentos/lixeira. Excluir no site move para a lixeira; o cron
// apaga de vez depois de 60 dias.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { caminhoAbsoluto } = require('../middleware/upload');

const CONFIG = process.env.RCLONE_CONFIG || '/etc/rclone-gestao.conf';
const ACERVO = process.env.RCLONE_ACERVO || 'gdrive:AcervoDocumentos';
function remotoAtivos(nome, escritorioId) {
  return `${ACERVO}/escritorio-${escritorioId}/ativos/${nome}`;
}

function remotoLixeira(nome, escritorioId) {
  return `${ACERVO}/escritorio-${escritorioId}/lixeira/${nome}`;
}

function remotoLegadoAtivos(nome) {
  return `${ACERVO}/ativos/${nome}`;
}

function remotoLegadoLixeira(nome) {
  return `${ACERVO}/lixeira/${nome}`;
}

function lixeiraLocal(escritorioId) {
  return path.join(__dirname, '..', 'uploads', String(escritorioId), 'documentos', 'lixeira');
}

function rcloneDisponivel() {
  if (process.env.RCLONE_ACERVO === 'off') return false;
  if (!fs.existsSync(CONFIG)) return false;
  const r = spawnSync('rclone', ['version'], { encoding: 'utf8' });
  return r.status === 0;
}

const USA_DRIVE = rcloneDisponivel();

function rclone(args) {
  const r = spawnSync('rclone', args, {
    encoding: 'utf8',
    timeout: 180000,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, RCLONE_CONFIG: CONFIG }
  });
  if (r.status !== 0) {
    const detalhe = (r.stderr || r.stdout || 'rclone falhou').trim();
    const erro = new Error(detalhe);
    erro.status = 503;
    throw erro;
  }
  return r.stdout;
}

function garantirLixeiraLocal(escritorioId) {
  fs.mkdirSync(lixeiraLocal(escritorioId), { recursive: true });
}

function persistir(caminhoLocal, nomeArquivo, escritorioId) {
  if (!fs.existsSync(caminhoLocal)) {
    const erro = new Error('Arquivo temporario nao encontrado apos o upload.');
    erro.status = 500;
    throw erro;
  }
  if (USA_DRIVE) {
    rclone(['copyto', caminhoLocal, remotoAtivos(nomeArquivo, escritorioId)]);
    fs.unlink(caminhoLocal, () => {});
    return;
  }
  // Local: o multer ja gravou em uploads/documentos/. Nada a fazer.
}

function paraLixeira(nomeArquivo, escritorioId) {
  if (!nomeArquivo) return;
  const origem = caminhoAbsoluto('documentos', nomeArquivo, escritorioId);
  if (USA_DRIVE) {
    try {
      rclone(['moveto', remotoAtivos(nomeArquivo, escritorioId), remotoLixeira(nomeArquivo, escritorioId)]);
      return;
    } catch (erro) {
      if (Number(escritorioId) === 1) {
        try {
          rclone(['moveto', remotoLegadoAtivos(nomeArquivo), remotoLegadoLixeira(nomeArquivo)]);
          return;
        } catch { /* tenta o arquivo local abaixo */ }
      }
      if (fs.existsSync(origem)) {
        garantirLixeiraLocal(escritorioId);
        fs.renameSync(origem, path.join(lixeiraLocal(escritorioId), nomeArquivo));
        return;
      }
      throw erro;
    }
  }
  garantirLixeiraLocal(escritorioId);
  const destino = path.join(lixeiraLocal(escritorioId), nomeArquivo);
  if (fs.existsSync(origem)) fs.renameSync(origem, destino);
}

function materializar(nomeArquivo, escritorioId) {
  const local = caminhoAbsoluto('documentos', nomeArquivo, escritorioId);
  if (fs.existsSync(local)) return { caminho: local, temporario: false };

  if (!USA_DRIVE) {
    const naLixeira = path.join(lixeiraLocal(escritorioId), nomeArquivo);
    if (fs.existsSync(naLixeira)) {
      const erro = new Error('Documento excluido.');
      erro.status = 404;
      throw erro;
    }
    const erro = new Error('Arquivo nao encontrado.');
    erro.status = 404;
    throw erro;
  }

  const tmp = path.join(os.tmpdir(), `acervo-${escritorioId}-${nomeArquivo}`);
  try {
    rclone(['copyto', remotoAtivos(nomeArquivo, escritorioId), tmp]);
  } catch (erro) {
    if (Number(escritorioId) !== 1) throw erro;
    rclone(['copyto', remotoLegadoAtivos(nomeArquivo), tmp]);
  }
  return { caminho: tmp, temporario: true };
}

function migrarLocais(db) {
  if (!USA_DRIVE) return 0;
  const rows = db.prepare(`
    SELECT caminho_arquivo, escritorio_id FROM documentos
    WHERE excluido_em IS NULL AND caminho_arquivo != ''
  `).all();
  let n = 0;
  for (const row of rows) {
    const local = caminhoAbsoluto('documentos', row.caminho_arquivo, row.escritorio_id);
    if (!fs.existsSync(local)) continue;
    persistir(local, row.caminho_arquivo, row.escritorio_id);
    n += 1;
  }
  if (n) console.log(`[Acervo] ${n} documento(s) enviado(s) ao Drive.`);
  return n;
}

module.exports = {
  USA_DRIVE,
  persistir,
  paraLixeira,
  materializar,
  migrarLocais,
  ACERVO
};
