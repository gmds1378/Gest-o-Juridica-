process.env.TZ = 'America/Sao_Paulo';
process.env.GESTAO_DB = require('path').join(require('os').tmpdir(), `gestao-migracao-${process.pid}-${Date.now()}.db`);

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const antigo = new DatabaseSync(process.env.GESTAO_DB);
antigo.exec(`
  CREATE TABLE usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    login TEXT NOT NULL UNIQUE,
    senha_hash TEXT NOT NULL,
    perfil TEXT NOT NULL DEFAULT 'usuario',
    cor TEXT NOT NULL DEFAULT '#64748b',
    ativo INTEGER NOT NULL DEFAULT 1,
    criado_em TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  INSERT INTO usuarios (nome, login, senha_hash, perfil) VALUES ('Administrador', 'admin', 'hash', 'admin');

  CREATE TABLE clientes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    documento TEXT,
    telefone TEXT,
    email TEXT,
    observacoes TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    atualizado_em TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  INSERT INTO clientes (nome) VALUES ('Cliente que já estava');

  CREATE TABLE feriados (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    data TEXT NOT NULL UNIQUE,
    descricao TEXT NOT NULL,
    abrangencia TEXT NOT NULL DEFAULT 'nacional'
  );
  INSERT INTO feriados (data, descricao, abrangencia) VALUES ('2026-09-20', 'Revolução Farroupilha', 'estadual');

  CREATE TABLE configuracoes (
    chave TEXT PRIMARY KEY,
    valor TEXT
  );
  INSERT INTO configuracoes (chave, valor) VALUES ('groq_chave', 'chave-que-nao-pode-sumir');

  CREATE TABLE etiquetas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL UNIQUE,
    cor TEXT NOT NULL DEFAULT '#64748b'
  );
  INSERT INTO etiquetas (nome) VALUES ('Urgente');

  CREATE TABLE publicacoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    origem TEXT NOT NULL DEFAULT 'aasp',
    codigo_externo TEXT UNIQUE,
    numero_processo TEXT,
    titulo TEXT NOT NULL,
    texto TEXT NOT NULL,
    jornal TEXT,
    data_disponibilizacao TEXT,
    processo_id INTEGER,
    lida INTEGER NOT NULL DEFAULT 0,
    prazo_id INTEGER,
    criado_em TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  INSERT INTO publicacoes (titulo, texto, codigo_externo) VALUES ('Intimação antiga', 'texto', 'abc-1');
`);
antigo.close();

const db = require('../db/conexao');

after(() => {
  try { db.close(); } catch { /* ignore */ }
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(process.env.GESTAO_DB + sufixo); } catch { /* ignore */ }
  }
});

describe('migração do escritório 1', () => {
  it('guarda o que já existia no escritório 1', () => {
    const cliente = db.prepare('SELECT nome, escritorio_id FROM clientes WHERE nome = ?').get('Cliente que já estava');
    assert.equal(cliente.escritorio_id, 1);
    const usuario = db.prepare('SELECT login, escritorio_id FROM usuarios WHERE login = ?').get('admin');
    assert.equal(usuario.escritorio_id, 1);
    const feriado = db.prepare('SELECT descricao, escritorio_id FROM feriados WHERE data = ?').get('2026-09-20');
    assert.equal(feriado.descricao, 'Revolução Farroupilha');
    assert.equal(feriado.escritorio_id, 1);
    const chave = db.prepare("SELECT valor, escritorio_id FROM configuracoes WHERE chave = 'groq_chave'").get();
    assert.equal(chave.valor, 'chave-que-nao-pode-sumir');
    assert.equal(chave.escritorio_id, 1);
    const publicacao = db.prepare('SELECT titulo, escritorio_id FROM publicacoes WHERE codigo_externo = ?').get('abc-1');
    assert.equal(publicacao.titulo, 'Intimação antiga');
    assert.equal(publicacao.escritorio_id, 1);
  });

  it('permite o mesmo nome e a mesma data em outro escritório', () => {
    const outro = db.prepare("INSERT INTO escritorios (nome) VALUES ('Outro')").run().lastInsertRowid;
    db.prepare('INSERT INTO etiquetas (escritorio_id, nome) VALUES (?, ?)').run(outro, 'Urgente');
    db.prepare('INSERT INTO feriados (escritorio_id, data, descricao) VALUES (?, ?, ?)').run(outro, '2026-09-20', 'Outro foro');
    db.prepare("INSERT INTO configuracoes (escritorio_id, chave, valor) VALUES (?, 'groq_chave', 'outra')").run(outro);
    db.prepare(`
      INSERT INTO publicacoes (escritorio_id, titulo, texto, codigo_externo) VALUES (?, 'Outra', 't', 'abc-1')
    `).run(outro);
    db.prepare(`
      INSERT INTO usuarios (escritorio_id, nome, login, senha_hash, perfil) VALUES (?, 'Outro admin', 'admin', 'h', 'admin')
    `).run(outro);

    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM etiquetas WHERE nome = ?').get('Urgente').n, 2);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE login = ?').get('admin').n, 2);
    const chaveNova = db.prepare(
      "SELECT valor FROM configuracoes WHERE chave = 'groq_chave' AND escritorio_id = ?"
    ).get(outro);
    assert.equal(chaveNova.valor, 'outra');
    const chaveVelha = db.prepare(
      "SELECT valor FROM configuracoes WHERE chave = 'groq_chave' AND escritorio_id = 1"
    ).get();
    assert.equal(chaveVelha.valor, 'chave-que-nao-pode-sumir');
  });
});
