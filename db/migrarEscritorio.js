// Leva um banco de um escritorio so para a coluna escritorio_id.
// Nao apaga linhas: o que ja estava gravado passa a pertencer ao escritorio 1.
// Banco novo, criado pelo schema atual, nao e reconstruido.

const TABELAS_COM_ESCRITORIO = [
  'usuarios',
  'auditoria',
  'clientes',
  'processos',
  'etiquetas',
  'categorias_modelos',
  'modelos',
  'documentos',
  'prazos',
  'anotacoes',
  'feriados',
  'atalhos',
  'configuracoes',
  'publicacoes',
  'movimentacoes'
];

function tabelaExiste(db, nome) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nome);
}

function colunas(db, tabela) {
  return db.prepare(`PRAGMA table_info('${tabela}')`).all();
}

function temColuna(db, tabela, nome) {
  return colunas(db, tabela).some((c) => c.name === nome);
}

function adicionarColuna(db, tabela, definicao) {
  if (!tabelaExiste(db, tabela)) return;
  const nome = definicao.split(/\s+/)[0];
  if (!temColuna(db, tabela, nome)) {
    db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${definicao}`);
  }
}

function indicesUnicos(db, tabela) {
  return db.prepare(`PRAGMA index_list('${tabela}')`).all()
    .filter((i) => i.unique)
    .map((i) => ({
      origin: i.origin,
      cols: db.prepare(`PRAGMA index_info('${i.name}')`).all()
        .sort((a, b) => a.seqno - b.seqno)
        .map((c) => c.name)
    }));
}

function temUnicoExato(db, tabela, esperadas) {
  return indicesUnicos(db, tabela).some((i) => (
    i.cols.length === esperadas.length && esperadas.every((c, n) => i.cols[n] === c)
  ));
}

function reconstruir(db, tabela, sqlCriar, colunasDestino) {
  const presentes = new Set(colunas(db, tabela).map((c) => c.name));
  const cols = colunasDestino.filter((c) => presentes.has(c));
  const select = cols.map((c) => (c === 'escritorio_id' ? 'COALESCE(escritorio_id, 1)' : c)).join(', ');
  const novo = `${tabela}_novo`;

  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(sqlCriar);
    db.exec(`INSERT INTO ${novo} (${cols.join(', ')}) SELECT ${select} FROM ${tabela}`);
    db.exec(`DROP TABLE ${tabela}`);
    db.exec(`ALTER TABLE ${novo} RENAME TO ${tabela}`);
    db.exec('COMMIT');
  } catch (erro) {
    try { db.exec('ROLLBACK'); } catch { /* transacao ja desfeita */ }
    db.exec('PRAGMA foreign_keys = ON');
    throw erro;
  }
  db.exec('PRAGMA foreign_keys = ON');
  console.log(`[escritorio] Tabela ${tabela} passou a valer por escritorio. Os registros continuam no escritorio 1.`);
}

function migrar(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS escritorios (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      nome      TEXT NOT NULL,
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    )
  `);
  db.prepare(`
    INSERT INTO escritorios (id, nome)
    SELECT 1, 'Escritório'
    WHERE NOT EXISTS (SELECT 1 FROM escritorios WHERE id = 1)
  `).run();

  // SQLite nao aceita ADD COLUMN com REFERENCES e DEFAULT ao mesmo tempo.
  // A chave fica no schema novo; aqui o que importa e nao perder a linha.
  const definicao = 'escritorio_id INTEGER NOT NULL DEFAULT 1';
  for (const tabela of TABELAS_COM_ESCRITORIO) {
    adicionarColuna(db, tabela, definicao);
    if (temColuna(db, tabela, 'escritorio_id')) {
      db.exec(`UPDATE ${tabela} SET escritorio_id = 1 WHERE escritorio_id IS NULL`);
    }
  }

  db.exec('DROP INDEX IF EXISTS idx_usuarios_email');
  db.exec('DROP INDEX IF EXISTS idx_usuarios_google_sub');

  if (tabelaExiste(db, 'usuarios') && (
    temUnicoExato(db, 'usuarios', ['login']) || temUnicoExato(db, 'usuarios', ['google_sub'])
  )) {
    reconstruir(db, 'usuarios', `
      CREATE TABLE usuarios_novo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        escritorio_id INTEGER NOT NULL DEFAULT 1 REFERENCES escritorios(id),
        nome TEXT NOT NULL,
        login TEXT NOT NULL,
        senha_hash TEXT NOT NULL,
        perfil TEXT NOT NULL DEFAULT 'usuario' CHECK (perfil IN ('admin', 'usuario')),
        cor TEXT NOT NULL DEFAULT '#64748b',
        ativo INTEGER NOT NULL DEFAULT 1,
        email TEXT,
        google_sub TEXT,
        senha_provisoria INTEGER NOT NULL DEFAULT 0,
        criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        UNIQUE (escritorio_id, login)
      )
    `, [
      'id', 'escritorio_id', 'nome', 'login', 'senha_hash', 'perfil', 'cor', 'ativo',
      'email', 'google_sub', 'senha_provisoria', 'criado_em'
    ]);
  }

  if (tabelaExiste(db, 'etiquetas') && temUnicoExato(db, 'etiquetas', ['nome'])) {
    reconstruir(db, 'etiquetas', `
      CREATE TABLE etiquetas_novo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        escritorio_id INTEGER NOT NULL DEFAULT 1 REFERENCES escritorios(id),
        nome TEXT NOT NULL,
        cor TEXT NOT NULL DEFAULT '#64748b',
        UNIQUE (escritorio_id, nome)
      )
    `, ['id', 'escritorio_id', 'nome', 'cor']);
  }

  if (tabelaExiste(db, 'categorias_modelos') && temUnicoExato(db, 'categorias_modelos', ['nome'])) {
    reconstruir(db, 'categorias_modelos', `
      CREATE TABLE categorias_modelos_novo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        escritorio_id INTEGER NOT NULL DEFAULT 1 REFERENCES escritorios(id),
        nome TEXT NOT NULL,
        UNIQUE (escritorio_id, nome)
      )
    `, ['id', 'escritorio_id', 'nome']);
  }

  if (tabelaExiste(db, 'feriados') && temUnicoExato(db, 'feriados', ['data'])) {
    reconstruir(db, 'feriados', `
      CREATE TABLE feriados_novo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        escritorio_id INTEGER NOT NULL DEFAULT 1 REFERENCES escritorios(id),
        data TEXT NOT NULL,
        descricao TEXT NOT NULL,
        abrangencia TEXT NOT NULL DEFAULT 'nacional' CHECK (abrangencia IN ('nacional', 'estadual', 'municipal')),
        UNIQUE (escritorio_id, data)
      )
    `, ['id', 'escritorio_id', 'data', 'descricao', 'abrangencia']);
  }

  if (tabelaExiste(db, 'configuracoes') && temUnicoExato(db, 'configuracoes', ['chave'])) {
    reconstruir(db, 'configuracoes', `
      CREATE TABLE configuracoes_novo (
        escritorio_id INTEGER NOT NULL DEFAULT 1 REFERENCES escritorios(id),
        chave TEXT NOT NULL,
        valor TEXT,
        PRIMARY KEY (escritorio_id, chave)
      )
    `, ['escritorio_id', 'chave', 'valor']);
  }

  if (tabelaExiste(db, 'publicacoes') && temUnicoExato(db, 'publicacoes', ['codigo_externo'])) {
    reconstruir(db, 'publicacoes', `
      CREATE TABLE publicacoes_novo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        escritorio_id INTEGER NOT NULL DEFAULT 1 REFERENCES escritorios(id),
        origem TEXT NOT NULL DEFAULT 'aasp',
        codigo_externo TEXT,
        numero_processo TEXT,
        titulo TEXT NOT NULL,
        texto TEXT NOT NULL,
        jornal TEXT,
        data_disponibilizacao TEXT,
        processo_id INTEGER REFERENCES processos(id) ON DELETE SET NULL,
        lida INTEGER NOT NULL DEFAULT 0,
        prazo_id INTEGER REFERENCES prazos(id) ON DELETE SET NULL,
        resumo TEXT,
        criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        UNIQUE (escritorio_id, codigo_externo)
      )
    `, [
      'id', 'escritorio_id', 'origem', 'codigo_externo', 'numero_processo', 'titulo', 'texto',
      'jornal', 'data_disponibilizacao', 'processo_id', 'lida', 'prazo_id', 'resumo', 'criado_em'
    ]);
    db.exec('CREATE INDEX IF NOT EXISTS idx_publicacoes_lida ON publicacoes(lida)');
  }

  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_email_escritorio ON usuarios(escritorio_id, email) WHERE email IS NOT NULL');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_google_escritorio ON usuarios(escritorio_id, google_sub) WHERE google_sub IS NOT NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_usuarios_escritorio ON usuarios(escritorio_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_clientes_escritorio ON clientes(escritorio_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_processos_escritorio ON processos(escritorio_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_documentos_escritorio ON documentos(escritorio_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_prazos_escritorio ON prazos(escritorio_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_publicacoes_escritorio ON publicacoes(escritorio_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_movimentacoes_escritorio ON movimentacoes(escritorio_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_auditoria_escritorio ON auditoria(escritorio_id)');
}

module.exports = migrar;
