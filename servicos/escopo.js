// Escritorio da sessao. As rotas usam isto para nao misturar acervos.

const TABELAS = new Set([
  'clientes', 'processos', 'etiquetas', 'categorias_modelos', 'modelos',
  'documentos', 'prazos', 'anotacoes', 'feriados', 'atalhos', 'publicacoes',
  'movimentacoes', 'usuarios'
]);

function id(req) {
  const valor = Number(req.session && req.session.usuario && req.session.usuario.escritorio_id);
  if (!Number.isInteger(valor) || valor <= 0) {
    const erro = new Error('Sessão sem escritório.');
    erro.status = 401;
    throw erro;
  }
  return valor;
}

function buscar(db, tabela, registroId, escritorioId) {
  if (!TABELAS.has(tabela)) throw new Error('Tabela fora do escopo do escritório.');
  if (registroId === undefined || registroId === null || registroId === '') return null;
  return db.prepare(`SELECT * FROM ${tabela} WHERE id = ? AND escritorio_id = ?`).get(registroId, escritorioId) || null;
}

function exigirOpcional(db, tabela, registroId, escritorioId, mensagem) {
  if (!registroId) return;
  if (!buscar(db, tabela, registroId, escritorioId)) {
    const erro = new Error(mensagem);
    erro.status = 400;
    throw erro;
  }
}

module.exports = { id, buscar, exigirOpcional };
