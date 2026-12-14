// CRUD simples de etiquetas coloridas (usadas para organizar processos).
const express = require('express');
const db = require('../db/conexao');
const escopo = require('../servicos/escopo');

const router = express.Router();

router.get('/', (req, res) => {
  const escritorioId = escopo.id(req);
  res.json({
    etiquetas: db.prepare('SELECT * FROM etiquetas WHERE escritorio_id = ? ORDER BY nome').all(escritorioId)
  });
});

router.post('/', (req, res) => {
  const escritorioId = escopo.id(req);
  const { nome, cor } = req.body || {};
  if (!nome || !nome.trim()) return res.status(400).json({ erro: 'Informe o nome da etiqueta.' });
  try {
    const resultado = db.prepare(
      'INSERT INTO etiquetas (escritorio_id, nome, cor) VALUES (?, ?, ?)'
    ).run(escritorioId, nome.trim(), cor || '#64748b');
    res.status(201).json({
      etiqueta: { id: resultado.lastInsertRowid, nome: nome.trim(), cor: cor || '#64748b' }
    });
  } catch (e) {
    res.status(409).json({ erro: 'Ja existe uma etiqueta com esse nome.' });
  }
});

router.delete('/:id', (req, res) => {
  const escritorioId = escopo.id(req);
  const existente = escopo.buscar(db, 'etiquetas', req.params.id, escritorioId);
  if (!existente) return res.status(404).json({ erro: 'Etiqueta não encontrada.' });
  db.prepare('DELETE FROM etiquetas WHERE id = ? AND escritorio_id = ?').run(req.params.id, escritorioId);
  res.json({ ok: true });
});

module.exports = router;
