// CRUD de feriados, usados na calculadora de prazos em dias uteis.
const express = require('express');
const db = require('../db/conexao');
const escopo = require('../servicos/escopo');

const router = express.Router();

router.get('/', (req, res) => {
  const escritorioId = escopo.id(req);
  res.json({
    feriados: db.prepare('SELECT * FROM feriados WHERE escritorio_id = ? ORDER BY data').all(escritorioId)
  });
});

router.post('/', (req, res) => {
  const escritorioId = escopo.id(req);
  const { data, descricao, abrangencia } = req.body || {};
  if (!data || !descricao) return res.status(400).json({ erro: 'Informe a data e a descricao do feriado.' });
  try {
    const resultado = db.prepare(
      'INSERT INTO feriados (escritorio_id, data, descricao, abrangencia) VALUES (?, ?, ?, ?)'
    ).run(escritorioId, data, descricao, abrangencia || 'nacional');
    res.status(201).json({
      feriado: { id: resultado.lastInsertRowid, data, descricao, abrangencia: abrangencia || 'nacional' }
    });
  } catch (e) {
    res.status(409).json({ erro: 'Ja existe um feriado cadastrado nesta data.' });
  }
});

router.delete('/:id', (req, res) => {
  const escritorioId = escopo.id(req);
  const existente = escopo.buscar(db, 'feriados', req.params.id, escritorioId);
  if (!existente) return res.status(404).json({ erro: 'Feriado não encontrado.' });
  db.prepare('DELETE FROM feriados WHERE id = ? AND escritorio_id = ?').run(req.params.id, escritorioId);
  res.json({ ok: true });
});

module.exports = router;
