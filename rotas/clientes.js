// CRUD de clientes.
const express = require('express');
const db = require('../db/conexao');
const auditoria = require('../servicos/auditoria');
const escopo = require('../servicos/escopo');

const router = express.Router();

// GET /api/clientes?q=termo
router.get('/', (req, res) => {
  const escritorioId = escopo.id(req);
  const { q } = req.query;
  let clientes;
  if (q) {
    clientes = db.prepare(`
      SELECT * FROM clientes
      WHERE escritorio_id = ? AND (nome LIKE ? OR documento LIKE ? OR email LIKE ?)
      ORDER BY nome
    `).all(escritorioId, `%${q}%`, `%${q}%`, `%${q}%`);
  } else {
    clientes = db.prepare('SELECT * FROM clientes WHERE escritorio_id = ? ORDER BY nome').all(escritorioId);
  }
  res.json({ clientes });
});

// GET /api/clientes/:id
router.get('/:id', (req, res) => {
  const cliente = escopo.buscar(db, 'clientes', req.params.id, escopo.id(req));
  if (!cliente) return res.status(404).json({ erro: 'Cliente nao encontrado.' });
  res.json({ cliente });
});

// POST /api/clientes
router.post('/', (req, res) => {
  const { nome, documento, telefone, email, observacoes } = req.body || {};
  if (!nome || !nome.trim()) return res.status(400).json({ erro: 'Nome do cliente e obrigatorio.' });

  const escritorioId = escopo.id(req);
  const resultado = db.prepare(`
    INSERT INTO clientes (escritorio_id, nome, documento, telefone, email, observacoes)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(escritorioId, nome.trim(), documento || null, telefone || null, email || null, observacoes || null);

  const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(resultado.lastInsertRowid);
  auditoria.registrar(req, { acao: 'criou', entidade: 'clientes', entidadeId: cliente.id, descricao: `Cliente "${cliente.nome}"` });
  res.status(201).json({ cliente });
});

// PUT /api/clientes/:id
router.put('/:id', (req, res) => {
  const escritorioId = escopo.id(req);
  const existente = escopo.buscar(db, 'clientes', req.params.id, escritorioId);
  if (!existente) return res.status(404).json({ erro: 'Cliente nao encontrado.' });

  const { nome, documento, telefone, email, observacoes } = req.body || {};
  if (!nome || !nome.trim()) return res.status(400).json({ erro: 'Nome do cliente e obrigatorio.' });

  db.prepare(`
    UPDATE clientes SET nome = ?, documento = ?, telefone = ?, email = ?, observacoes = ?,
      atualizado_em = datetime('now', 'localtime')
    WHERE id = ? AND escritorio_id = ?
  `).run(nome.trim(), documento || null, telefone || null, email || null, observacoes || null, req.params.id, escritorioId);

  const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(req.params.id);
  auditoria.registrar(req, { acao: 'alterou', entidade: 'clientes', entidadeId: cliente.id, descricao: `Cliente "${cliente.nome}"` });
  res.json({ cliente });
});

// DELETE /api/clientes/:id
router.delete('/:id', (req, res) => {
  const escritorioId = escopo.id(req);
  const existente = escopo.buscar(db, 'clientes', req.params.id, escritorioId);
  if (!existente) return res.status(404).json({ erro: 'Cliente nao encontrado.' });

  const temProcessos = db.prepare(
    'SELECT COUNT(*) AS total FROM processos WHERE cliente_id = ? AND escritorio_id = ?'
  ).get(req.params.id, escritorioId);
  if (temProcessos.total > 0) {
    return res.status(409).json({ erro: 'Este cliente possui processos vinculados. Remova ou realoque os processos antes de excluir.' });
  }

  db.prepare('DELETE FROM clientes WHERE id = ? AND escritorio_id = ?').run(req.params.id, escritorioId);
  auditoria.registrar(req, { acao: 'excluiu', entidade: 'clientes', entidadeId: existente.id, descricao: `Cliente "${existente.nome}"` });
  res.json({ ok: true });
});

module.exports = router;
