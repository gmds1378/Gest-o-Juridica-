// Abre um escritório novo com um administrador inicial.
//
//   npm run novo-escritorio -- "Nome do escritório"
//
// Não há cadastro público. A senha provisória aparece uma vez no terminal.
// Não copia feriados nem dados do escritório 1. O login "admin" pode repetir,
// porque a unicidade é dentro do escritório.

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./conexao');

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function gerarSenha(tamanho = 14) {
  const bytes = crypto.randomBytes(tamanho);
  return Array.from(bytes, (b) => ALFABETO[b % ALFABETO.length]).join('');
}

function criarEscritorio({ nome, login, nomeAdmin, email } = {}) {
  const nomeLimpo = (nome || '').trim();
  if (!nomeLimpo) {
    const erro = new Error('Informe o nome do escritório.');
    erro.status = 400;
    throw erro;
  }
  const loginAdmin = (login || 'admin').trim();
  const nomePessoa = (nomeAdmin || 'Administrador').trim();
  const emailLimpo = (email || '').trim().toLowerCase() || null;

  const escritorio = db.prepare('INSERT INTO escritorios (nome) VALUES (?)').run(nomeLimpo);
  const escritorioId = Number(escritorio.lastInsertRowid);
  const senha = gerarSenha();
  const usuario = db.prepare(`
    INSERT INTO usuarios (escritorio_id, nome, login, email, senha_hash, perfil, cor, senha_provisoria)
    VALUES (?, ?, ?, ?, ?, 'admin', '#334155', 1)
  `).run(escritorioId, nomePessoa, loginAdmin, emailLimpo, bcrypt.hashSync(senha, 10));

  return {
    escritorioId,
    nome: nomeLimpo,
    usuarioId: Number(usuario.lastInsertRowid),
    login: loginAdmin,
    senha
  };
}

function imprimir(criado) {
  console.log('\n' + '='.repeat(58));
  console.log('  ESCRITÓRIO CRIADO - anote a senha agora');
  console.log('='.repeat(58));
  console.log(`  Escritório: ${criado.escritorioId} — ${criado.nome}`);
  console.log(`  Login: ${criado.login}`);
  console.log(`  Senha: ${criado.senha}`);
  console.log('='.repeat(58));
  console.log('  Esta senha não será exibida de novo. No login, informe o');
  console.log('  número do escritório se o mesmo usuário já existir em outro.');
  console.log('  O sistema pede a troca da senha no primeiro acesso.');
  console.log('='.repeat(58) + '\n');
}

if (require.main === module) {
  const nome = process.argv[2];
  if (!nome || !nome.trim()) {
    console.error('Uso: npm run novo-escritorio -- "Nome do escritório"');
    process.exit(1);
  }
  try {
    const criado = criarEscritorio({
      nome,
      login: process.env.ADMIN_LOGIN || 'admin',
      nomeAdmin: process.env.ADMIN_NOME || 'Administrador',
      email: process.env.ADMIN_EMAIL || ''
    });
    imprimir(criado);
  } catch (erro) {
    console.error(erro.message);
    process.exit(1);
  }
}

module.exports = { criarEscritorio };
