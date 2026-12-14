// CRUD de modelos de peca (arquivo local, ex.: .docx) + categorias customizaveis.
const express = require('express');
const db = require('../db/conexao');
const { uploadModelo, caminhoAbsoluto, removerArquivo } = require('../middleware/upload');
const auditoria = require('../servicos/auditoria');
const escopo = require('../servicos/escopo');

const router = express.Router();

const SELECT_MODELO = `
  SELECT m.id, m.titulo, m.categoria_id, m.nome_arquivo, m.tamanho_bytes, m.tipo_mime,
         m.criado_por, m.criado_em, m.atualizado_em, cat.nome AS categoria_nome, u.nome AS criado_por_nome
  FROM modelos m
  LEFT JOIN categorias_modelos cat ON cat.id = m.categoria_id
  LEFT JOIN usuarios u ON u.id = m.criado_por
`;

// GET /api/modelos?categoriaId=&q=
router.get('/', (req, res) => {
  const escritorioId = escopo.id(req);
  const { categoriaId, q } = req.query;
  let sql = SELECT_MODELO + ' WHERE m.escritorio_id = ?';
  const params = [escritorioId];
  if (categoriaId) { sql += ' AND m.categoria_id = ?'; params.push(categoriaId); }
  if (q) { sql += ' AND m.titulo LIKE ?'; params.push(`%${q}%`); }
  sql += ' ORDER BY m.titulo';
  res.json({ modelos: db.prepare(sql).all(...params) });
});

// GET /api/modelos/categorias
router.get('/categorias', (req, res) => {
  res.json({
    categorias: db.prepare('SELECT * FROM categorias_modelos WHERE escritorio_id = ? ORDER BY nome')
      .all(escopo.id(req))
  });
});

// POST /api/modelos/categorias
router.post('/categorias', (req, res) => {
  const escritorioId = escopo.id(req);
  const { nome } = req.body || {};
  if (!nome || !nome.trim()) return res.status(400).json({ erro: 'Informe o nome da categoria.' });
  try {
    const resultado = db.prepare('INSERT INTO categorias_modelos (escritorio_id, nome) VALUES (?, ?)').run(escritorioId, nome.trim());
    res.status(201).json({ categoria: { id: resultado.lastInsertRowid, nome: nome.trim() } });
  } catch (e) {
    res.status(409).json({ erro: 'Ja existe uma categoria com esse nome.' });
  }
});

// DELETE /api/modelos/categorias/:id
router.delete('/categorias/:id', (req, res) => {
  const escritorioId = escopo.id(req);
  if (!escopo.buscar(db, 'categorias_modelos', req.params.id, escritorioId)) {
    return res.status(404).json({ erro: 'Categoria não encontrada.' });
  }
  db.prepare('UPDATE modelos SET categoria_id = NULL WHERE categoria_id = ? AND escritorio_id = ?')
    .run(req.params.id, escritorioId);
  db.prepare('DELETE FROM categorias_modelos WHERE id = ? AND escritorio_id = ?').run(req.params.id, escritorioId);
  res.json({ ok: true });
});

// GET /api/modelos/:id
router.get('/:id', (req, res) => {
  const modelo = db.prepare(SELECT_MODELO + ' WHERE m.id = ? AND m.escritorio_id = ?')
    .get(req.params.id, escopo.id(req));
  if (!modelo) return res.status(404).json({ erro: 'Modelo nao encontrado.' });
  res.json({ modelo });
});

// GET /api/modelos/:id/arquivo - baixa o arquivo original
router.get('/:id/arquivo', (req, res) => {
  const modelo = escopo.buscar(db, 'modelos', req.params.id, escopo.id(req));
  if (!modelo || !modelo.caminho_arquivo) return res.status(404).json({ erro: 'Arquivo nao encontrado.' });
  res.download(caminhoAbsoluto('modelos', modelo.caminho_arquivo, modelo.escritorio_id), modelo.nome_arquivo);
});

// POST /api/modelos (multipart/form-data: titulo, categoria_id, arquivo)
router.post('/', uploadModelo.single('arquivo'), (req, res) => {
  const escritorioId = escopo.id(req);
  const { titulo, categoria_id } = req.body || {};
  if (!titulo || !titulo.trim()) return res.status(400).json({ erro: 'Informe o titulo do modelo.' });
  if (!req.file) return res.status(400).json({ erro: 'Selecione um arquivo para enviar.' });
  escopo.exigirOpcional(db, 'categorias_modelos', categoria_id, escritorioId, 'Categoria não encontrada.');

  const resultado = db.prepare(`
    INSERT INTO modelos (escritorio_id, titulo, categoria_id, nome_arquivo, caminho_arquivo, tamanho_bytes, tipo_mime, criado_por)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(escritorioId, titulo.trim(), categoria_id || null, req.file.originalname, req.file.filename,
    req.file.size, req.file.mimetype, req.session.usuario.id);

  const modelo = db.prepare(SELECT_MODELO + ' WHERE m.id = ?').get(resultado.lastInsertRowid);
  auditoria.registrar(req, { acao: 'criou', entidade: 'modelos', entidadeId: modelo.id, descricao: `Modelo "${modelo.titulo}"` });
  res.status(201).json({ modelo });
});

// PUT /api/modelos/:id (multipart/form-data: titulo, categoria_id, arquivo opcional)
router.put('/:id', uploadModelo.single('arquivo'), (req, res) => {
  const escritorioId = escopo.id(req);
  const existente = escopo.buscar(db, 'modelos', req.params.id, escritorioId);
  if (!existente) return res.status(404).json({ erro: 'Modelo nao encontrado.' });

  const { titulo, categoria_id } = req.body || {};
  if (!titulo || !titulo.trim()) return res.status(400).json({ erro: 'Informe o titulo do modelo.' });
  escopo.exigirOpcional(db, 'categorias_modelos', categoria_id, escritorioId, 'Categoria não encontrada.');

  if (req.file) {
    removerArquivo('modelos', existente.caminho_arquivo, escritorioId);
    db.prepare(`
      UPDATE modelos SET titulo = ?, categoria_id = ?, nome_arquivo = ?, caminho_arquivo = ?,
        tamanho_bytes = ?, tipo_mime = ?, atualizado_em = datetime('now', 'localtime')
      WHERE id = ? AND escritorio_id = ?
    `).run(titulo.trim(), categoria_id || null, req.file.originalname, req.file.filename,
      req.file.size, req.file.mimetype, req.params.id, escritorioId);
  } else {
    db.prepare(`
      UPDATE modelos SET titulo = ?, categoria_id = ?, atualizado_em = datetime('now', 'localtime')
    WHERE id = ? AND escritorio_id = ?
  `).run(titulo.trim(), categoria_id || null, req.params.id, escritorioId);
  }

  const modelo = db.prepare(SELECT_MODELO + ' WHERE m.id = ?').get(req.params.id);
  auditoria.registrar(req, {
    acao: 'alterou', entidade: 'modelos', entidadeId: modelo.id,
    descricao: req.file ? `Modelo "${modelo.titulo}" - arquivo substituído` : `Modelo "${modelo.titulo}"`
  });
  res.json({ modelo });
});

// DELETE /api/modelos/:id
router.delete('/:id', (req, res) => {
  const escritorioId = escopo.id(req);
  const existente = escopo.buscar(db, 'modelos', req.params.id, escritorioId);
  if (!existente) return res.status(404).json({ erro: 'Modelo nao encontrado.' });
  db.prepare('DELETE FROM modelos WHERE id = ? AND escritorio_id = ?').run(req.params.id, escritorioId);
  removerArquivo('modelos', existente.caminho_arquivo, escritorioId);
  auditoria.registrar(req, { acao: 'excluiu', entidade: 'modelos', entidadeId: existente.id, descricao: `Modelo "${existente.titulo}"` });
  res.json({ ok: true });
});

module.exports = router;
