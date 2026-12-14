process.env.TZ = 'America/Sao_Paulo';
process.env.GESTAO_DB = require('path').join(require('os').tmpdir(), `gestao-isolamento-${process.pid}-${Date.now()}.db`);
process.env.DATAJUD_API_KEY = '';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const db = require('../db/conexao');
const resumoIA = require('../servicos/resumoIA');
const movimentacoes = require('../servicos/movimentacoes');
const { caminhoAbsoluto, caminhoParaGravar } = require('../servicos/pastasArquivo');
const { exportarTodos } = require('../implantacao/exportar-escritorio');

const outro = Number(db.prepare("INSERT INTO escritorios (nome) VALUES ('Outro')").run().lastInsertRowid);
const cliente1 = db.prepare("INSERT INTO clientes (escritorio_id, nome) VALUES (1, 'Cliente Um')").run().lastInsertRowid;
const cliente2 = db.prepare('INSERT INTO clientes (escritorio_id, nome) VALUES (?, ?)').run(outro, 'Cliente Dois').lastInsertRowid;
db.prepare("INSERT INTO publicacoes (escritorio_id, titulo, texto) VALUES (1, 'Pub 1', 'texto do um')").run();
db.prepare("INSERT INTO publicacoes (escritorio_id, titulo, texto) VALUES (?, 'Pub 2', 'texto do dois')").run(outro);
db.prepare(`
  INSERT INTO processos (escritorio_id, cliente_id, numero_cnj, status)
  VALUES (1, ?, '0000001-00.2024.8.21.0001', 'ativo')
`).run(cliente1);
db.prepare(`
  INSERT INTO processos (escritorio_id, cliente_id, numero_cnj, status)
  VALUES (?, ?, '0000002-00.2024.8.21.0001', 'ativo')
`).run(outro, cliente2);
db.prepare("INSERT INTO configuracoes (escritorio_id, chave, valor) VALUES (1, 'groq_chave', 'k1')").run();
db.prepare("INSERT INTO configuracoes (escritorio_id, chave, valor) VALUES (?, 'groq_chave', 'k2')").run(outro);

after(() => {
  try { db.close(); } catch { /* ignore */ }
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(process.env.GESTAO_DB + sufixo); } catch { /* ignore */ }
  }
});

describe('isolamento entre escritórios', () => {
  it('consulta de cliente fica no escritório da linha', () => {
    const doUm = db.prepare('SELECT nome FROM clientes WHERE escritorio_id = 1').all().map((c) => c.nome);
    const doOutro = db.prepare('SELECT nome FROM clientes WHERE escritorio_id = ?').all(outro).map((c) => c.nome);
    assert.deepEqual(doUm, ['Cliente Um']);
    assert.deepEqual(doOutro, ['Cliente Dois']);
  });

  it('o resumo da Groq não pega publicação do outro', async () => {
    const original = resumoIA.resumir;
    const vistos = [];
    resumoIA.resumir = async (texto, escritorioId) => {
      vistos.push({ texto, escritorioId });
      return 'resumo ' + escritorioId;
    };
    try {
      const n = await resumoIA.resumirPendentes(1);
      assert.equal(n, 1);
      assert.deepEqual(vistos, [{ texto: 'texto do um', escritorioId: 1 }]);
      const restante = db.prepare(
        'SELECT titulo FROM publicacoes WHERE resumo IS NULL AND escritorio_id = ?'
      ).get(outro);
      assert.equal(restante.titulo, 'Pub 2');
    } finally {
      resumoIA.resumir = original;
    }
  });

  it('o lote do DataJud de um escritório não processa o processo do outro', async () => {
    const resultado = await movimentacoes.sincronizarPendentes({
      escritorioId: outro,
      provedor: { origem: 'datajud', consultarProcesso: async () => ({ encontrado: false, movimentos: [] }) },
      pausaMs: 0,
      tamanhoLote: 10
    });
    assert.equal(resultado.ok, true);
    assert.equal(resultado.processados, 1);
    const doUm = db.prepare('SELECT movimentacao_tentativa_em FROM processos WHERE cliente_id = ?').get(cliente1);
    assert.equal(doUm.movimentacao_tentativa_em, null);
  });

  it('arquivo novo fica na pasta do escritório e o legado do 1 continua visível', () => {
    const gravado = caminhoParaGravar('documentos', 'novo-isolamento.pdf', outro);
    assert.match(gravado, new RegExp(`[\\\\/]uploads[\\\\/]${outro}[\\\\/]documentos[\\\\/]novo-isolamento\\.pdf$`));
    fs.rmSync(path.join(__dirname, '..', 'uploads', String(outro)), { recursive: true, force: true });
    const legadoDir = path.join(__dirname, '..', 'uploads', 'documentos');
    fs.mkdirSync(legadoDir, { recursive: true });
    const legado = path.join(legadoDir, 'antigo-isolamento.pdf');
    fs.writeFileSync(legado, 'antigo');
    try {
      const achado = caminhoAbsoluto('documentos', 'antigo-isolamento.pdf', 1);
      assert.equal(path.resolve(achado), path.resolve(legado));
    } finally {
      fs.unlinkSync(legado);
    }
  });

  it('o pacote de backup de um escritório não leva o cliente do outro', () => {
    const destino = path.join(require('os').tmpdir(), `gestao-export-${process.pid}`);
    fs.mkdirSync(destino, { recursive: true });
    const copia = process.env.GESTAO_DB + '.snap';
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    fs.copyFileSync(process.env.GESTAO_DB, copia);
    try {
      exportarTodos(copia, destino, path.join(__dirname, '..'));
      const pacote = new (require('node:sqlite').DatabaseSync)(
        path.join(destino, 'por-escritorio', String(outro), 'escritorio.db'),
        { readOnly: true }
      );
      const nomes = pacote.prepare('SELECT nome FROM clientes').all().map((c) => c.nome);
      assert.deepEqual(nomes, ['Cliente Dois']);
      const chaves = pacote.prepare("SELECT valor FROM configuracoes WHERE chave = 'groq_chave'").all();
      assert.deepEqual(chaves.map((c) => c.valor), ['k2']);
      pacote.close();
    } finally {
      fs.rmSync(destino, { recursive: true, force: true });
      fs.unlinkSync(copia);
    }
  });
});
