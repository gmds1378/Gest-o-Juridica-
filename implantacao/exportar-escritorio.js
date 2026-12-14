// Gera, a partir de um snapshot do banco, um pacote por escritorio:
// o sqlite so com as linhas daquele escritorio e a pasta de uploads dele.
// O backup completo continua ao lado. Isto nao apaga o snapshot de origem.

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const TABELAS = [
  'usuarios', 'clientes', 'processos', 'etiquetas', 'categorias_modelos', 'modelos',
  'documentos', 'prazos', 'anotacoes', 'feriados', 'atalhos', 'configuracoes',
  'publicacoes', 'movimentacoes', 'auditoria'
];

function exportarUm(origemPath, destinoRaiz, escritorioId, projeto) {
  const id = Number(escritorioId);
  const pasta = path.join(destinoRaiz, 'por-escritorio', String(id));
  fs.mkdirSync(pasta, { recursive: true });
  const destinoDb = path.join(pasta, 'escritorio.db');
  if (fs.existsSync(destinoDb)) fs.unlinkSync(destinoDb);

  const dest = new DatabaseSync(destinoDb);
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  dest.exec('PRAGMA foreign_keys = OFF');
  dest.exec(schema);
  const origemSql = origemPath.replace(/\\/g, '/').replace(/'/g, "''");
  dest.exec(`ATTACH '${origemSql}' AS src`);
  dest.prepare('INSERT INTO escritorios SELECT * FROM src.escritorios WHERE id = ?').run(id);
  for (const tabela of TABELAS) {
    dest.exec(`INSERT INTO ${tabela} SELECT * FROM src.${tabela} WHERE escritorio_id = ${id}`);
  }
  dest.exec(`
    INSERT INTO processos_etiquetas
    SELECT pe.* FROM src.processos_etiquetas pe
    JOIN src.processos p ON p.id = pe.processo_id
    WHERE p.escritorio_id = ${id}
  `);
  dest.exec('DETACH src');
  dest.close();

  const uploadsEsc = path.join(projeto, 'uploads', String(id));
  if (fs.existsSync(uploadsEsc)) {
    fs.cpSync(uploadsEsc, path.join(pasta, 'uploads'), { recursive: true });
  }
  if (id === 1) {
    for (const sub of ['modelos', 'documentos']) {
      const legado = path.join(projeto, 'uploads', sub);
      if (!fs.existsSync(legado)) continue;
      fs.cpSync(legado, path.join(pasta, 'legado-uploads', sub), { recursive: true });
    }
  }
  return destinoDb;
}

function exportarTodos(snapshotPath, destinoRaiz, projeto) {
  const src = new DatabaseSync(snapshotPath, { readOnly: true });
  let ids;
  try {
    ids = src.prepare('SELECT id FROM escritorios ORDER BY id').all().map((r) => r.id);
  } catch (erro) {
    src.close();
    if (/no such table/i.test(erro.message)) return [];
    throw erro;
  }
  src.close();
  return ids.map((id) => exportarUm(snapshotPath, destinoRaiz, id, projeto));
}

if (require.main === module) {
  const snapshot = process.argv[2];
  const destino = process.argv[3];
  const projeto = process.argv[4] || path.join(__dirname, '..');
  if (!snapshot || !destino) {
    console.error('Uso: node implantacao/exportar-escritorio.js <snapshot.db> <destino> [projeto]');
    process.exit(1);
  }
  const pacotes = exportarTodos(snapshot, destino, projeto);
  console.log(`  pacotes por escritorio: ${pacotes.length}`);
}

module.exports = { exportarUm, exportarTodos };
