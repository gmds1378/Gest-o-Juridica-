// Middlewares de autenticacao baseados em sessao (express-session).
// A sessao em si e persistida no SQLite - ver middleware/sessaoSqlite.js.

const db = require('../db/conexao');

const TAMANHO_MINIMO_SENHA = 8;

// Sessao aberta antes desta versao nao traz o escritorio. Busca na conta,
// que ja foi ligada ao escritorio 1, para a pessoa nao cair no meio do expediente.
function completarSessao(req) {
  const usuario = req.session && req.session.usuario;
  if (!usuario || usuario.escritorio_id) return;
  const row = db.prepare(`
    SELECT u.escritorio_id, e.nome AS escritorio_nome
    FROM usuarios u
    LEFT JOIN escritorios e ON e.id = u.escritorio_id
    WHERE u.id = ?
  `).get(usuario.id);
  if (!row || !row.escritorio_id) return;
  usuario.escritorio_id = row.escritorio_id;
  usuario.escritorio_nome = row.escritorio_nome || 'Escritório';
}

function exigirLogin(req, res, next) {
  if (!req.session || !req.session.usuario) {
    return res.status(401).json({ erro: 'Sessao expirada ou usuario nao autenticado.' });
  }

  completarSessao(req);
  if (!req.session.usuario.escritorio_id) {
    return res.status(401).json({ erro: 'Sessao sem escritorio. Entre de novo.' });
  }

  // Senha provisoria (recem-criada ou resetada pelo administrador) da acesso
  // apenas a troca de senha, em /api/auth/me. Bloquear aqui, e nao so na tela,
  // e o que impede alguem de usar o sistema com a senha que o admin conhece.
  if (req.session.usuario.senha_provisoria) {
    return res.status(403).json({
      erro: 'Defina uma nova senha antes de usar o sistema.',
      senhaProvisoria: true
    });
  }

  return next();
}

function exigirAdmin(req, res, next) {
  exigirLogin(req, res, () => {
    if (req.session.usuario.perfil !== 'admin') {
      return res.status(403).json({ erro: 'Acao restrita ao administrador.' });
    }
    return next();
  });
}

module.exports = { exigirLogin, exigirAdmin, completarSessao, TAMANHO_MINIMO_SENHA };
