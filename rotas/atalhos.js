// CRUD de atalhos (links de tribunais e outros sites uteis), exibidos no Painel.
const express = require('express');
const db = require('../db/conexao');
const escopo = require('../servicos/escopo');

const router = express.Router();

function normalizarUrl(url) {
  const limpo = (url || '').trim();
  if (!limpo) return limpo;
  return /^https?:\/\//i.test(limpo) ? limpo : `https://${limpo}`;
}

router.get('/', (req, res) => {
  const escritorioId = escopo.id(req);
  res.json({
    atalhos: db.prepare('SELECT * FROM atalhos WHERE escritorio_id = ? ORDER BY titulo').all(escritorioId)
  });
});

router.post('/', (req, res) => {
  const escritorioId = escopo.id(req);
  const { titulo, url } = req.body || {};
  if (!titulo || !titulo.trim()) return res.status(400).json({ erro: 'Informe o título do atalho.' });
  if (!url || !url.trim()) return res.status(400).json({ erro: 'Informe o link.' });

  const resultado = db.prepare('INSERT INTO atalhos (escritorio_id, titulo, url) VALUES (?, ?, ?)')
    .run(escritorioId, titulo.trim(), normalizarUrl(url));

  const atalho = db.prepare('SELECT * FROM atalhos WHERE id = ? AND escritorio_id = ?')
    .get(resultado.lastInsertRowid, escritorioId);
  res.status(201).json({ atalho });
});

router.put('/:id', (req, res) => {
  const escritorioId = escopo.id(req);
  const existente = escopo.buscar(db, 'atalhos', req.params.id, escritorioId);
  if (!existente) return res.status(404).json({ erro: 'Atalho não encontrado.' });

  const { titulo, url } = req.body || {};
  if (!titulo || !titulo.trim()) return res.status(400).json({ erro: 'Informe o título do atalho.' });
  if (!url || !url.trim()) return res.status(400).json({ erro: 'Informe o link.' });

  db.prepare('UPDATE atalhos SET titulo = ?, url = ? WHERE id = ? AND escritorio_id = ?')
    .run(titulo.trim(), normalizarUrl(url), req.params.id, escritorioId);
  const atalho = db.prepare('SELECT * FROM atalhos WHERE id = ? AND escritorio_id = ?')
    .get(req.params.id, escritorioId);
  res.json({ atalho });
});

router.delete('/:id', (req, res) => {
  const escritorioId = escopo.id(req);
  const existente = escopo.buscar(db, 'atalhos', req.params.id, escritorioId);
  if (!existente) return res.status(404).json({ erro: 'Atalho não encontrado.' });
  db.prepare('DELETE FROM atalhos WHERE id = ? AND escritorio_id = ?').run(req.params.id, escritorioId);
  res.json({ ok: true });
});

module.exports = router;
