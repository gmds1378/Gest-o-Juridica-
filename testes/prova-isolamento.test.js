process.env.TZ = 'America/Sao_Paulo';
process.env.GESTAO_DB = require('path').join(require('os').tmpdir(), `gestao-prova-${process.pid}-${Date.now()}.db`);
process.env.SESSION_SECRET = 'prova-isolamento';
process.env.DATAJUD_API_KEY = '';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const bcrypt = require('bcryptjs');

const { criarEscritorio } = require('../db/novo-escritorio');
const app = require('../server');
const db = require('../db/conexao');
const auth = require('../rotas/auth');

const senha = 'senha-igual-123';
const hash = bcrypt.hashSync(senha, 4);

db.prepare(`
  INSERT INTO usuarios (escritorio_id, nome, login, email, senha_hash, perfil, senha_provisoria)
  VALUES (1, 'Admin Um', 'admin', 'igual@escritorio.test', ?, 'admin', 0)
`).run(hash);
db.prepare(`
  INSERT INTO feriados (escritorio_id, data, descricao, abrangencia)
  VALUES (1, '2026-09-20', 'Revolução Farroupilha', 'estadual')
`).run();

const segundo = criarEscritorio({
  nome: 'Segundo',
  login: 'admin',
  nomeAdmin: 'Admin Dois',
  email: 'igual@escritorio.test'
});
assert.equal(db.prepare('SELECT senha_provisoria AS s FROM usuarios WHERE id = ?').get(segundo.usuarioId).s, 1);
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM feriados WHERE escritorio_id = ?').get(segundo.escritorioId).n, 0);
db.prepare('UPDATE usuarios SET senha_hash = ?, senha_provisoria = 0 WHERE id = ?').run(hash, segundo.usuarioId);

function criarUsuario(escritorioId, login) {
  return Number(db.prepare(`
    INSERT INTO usuarios (escritorio_id, nome, login, senha_hash, perfil, senha_provisoria)
    VALUES (?, ?, ?, ?, 'usuario', 0)
  `).run(escritorioId, login, login, hash).lastInsertRowid);
}

const usuario1 = criarUsuario(1, 'pessoa1');
const usuario2 = criarUsuario(segundo.escritorioId, 'pessoa2');

const cliente1 = Number(db.prepare(
  "INSERT INTO clientes (escritorio_id, nome) VALUES (1, 'Cliente Sigiloso')"
).run().lastInsertRowid);
const cliente2 = Number(db.prepare(
  'INSERT INTO clientes (escritorio_id, nome) VALUES (?, ?)'
).run(segundo.escritorioId, 'Cliente Dois').lastInsertRowid);

const processo2 = Number(db.prepare(`
  INSERT INTO processos (escritorio_id, cliente_id, numero_cnj, status)
  VALUES (?, ?, '0000002-00.2024.8.21.0001', 'ativo')
`).run(segundo.escritorioId, cliente2).lastInsertRowid);

db.prepare(`
  INSERT INTO prazos (escritorio_id, titulo, vencimento, cliente_id)
  VALUES (?, 'Prazo do dois', '2000-01-01', ?)
`).run(segundo.escritorioId, cliente2);

const publicacao2 = Number(db.prepare(`
  INSERT INTO publicacoes (escritorio_id, titulo, texto) VALUES (?, 'Pub dois', 'texto secreto')
`).run(segundo.escritorioId).lastInsertRowid);

const arquivo = 'prova-isolamento.txt';
const pastaDoc = path.join(__dirname, '..', 'uploads', '1', 'documentos');
fs.mkdirSync(pastaDoc, { recursive: true });
fs.writeFileSync(path.join(pastaDoc, arquivo), 'segredo do um');
const documento1 = Number(db.prepare(`
  INSERT INTO documentos (escritorio_id, titulo, nome_arquivo, caminho_arquivo, tamanho_bytes, tipo_mime)
  VALUES (1, 'Doc Um', 'doc.txt', ?, 14, 'text/plain')
`).run(arquivo).lastInsertRowid);

function pedir(servidor, metodo, caminho, { cookie, corpo } = {}) {
  const { port } = servidor.address();
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      method: metodo,
      path: caminho,
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {})
      }
    }, (res) => {
      const pedacos = [];
      res.on('data', (p) => pedacos.push(p));
      res.on('end', () => {
        const texto = Buffer.concat(pedacos).toString('utf8');
        let json = null;
        try { json = JSON.parse(texto); } catch { /* arquivo ou vazio */ }
        const bruto = res.headers['set-cookie'] || [];
        resolve({
          status: res.statusCode,
          json,
          texto,
          cookie: bruto.map((c) => c.split(';')[0]).join('; ') || cookie || ''
        });
      });
    });
    req.on('error', reject);
    if (corpo !== undefined) req.write(JSON.stringify(corpo));
    req.end();
  });
}

describe('prova de isolamento', () => {
  let servidor;
  let cookie1;
  let cookie2;
  let cookieAdmin1;
  let cookieAdmin2;

  it('sobe e autentica os dois escritórios', async () => {
    servidor = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const ambiguo = await pedir(servidor, 'POST', '/api/auth/login', {
      corpo: { login: 'admin', senha }
    });
    assert.equal(ambiguo.status, 409);
    assert.equal(ambiguo.json.precisaEscritorio, true);

    const admin1 = await pedir(servidor, 'POST', '/api/auth/login', {
      corpo: { login: 'admin', senha, escritorio_id: 1 }
    });
    assert.equal(admin1.status, 200);
    assert.equal(admin1.json.usuario.escritorio_id, 1);
    cookieAdmin1 = admin1.cookie;

    const admin2 = await pedir(servidor, 'POST', '/api/auth/login', {
      corpo: { login: 'admin', senha, escritorio_id: segundo.escritorioId }
    });
    assert.equal(admin2.status, 200);
    assert.equal(admin2.json.usuario.escritorio_id, segundo.escritorioId);
    cookieAdmin2 = admin2.cookie;

    const p1 = await pedir(servidor, 'POST', '/api/auth/login', { corpo: { login: 'pessoa1', senha } });
    const p2 = await pedir(servidor, 'POST', '/api/auth/login', { corpo: { login: 'pessoa2', senha } });
    assert.equal(p1.json.usuario.id, usuario1);
    assert.equal(p2.json.usuario.escritorio_id, segundo.escritorioId);
    cookie1 = p1.cookie;
    cookie2 = p2.cookie;
  });

  it('usuário comum altera e apaga o próprio cliente e não o do outro', async () => {
    const criado = await pedir(servidor, 'POST', '/api/clientes', {
      cookie: cookie1,
      corpo: { nome: 'Cliente que a pessoa 1 apaga' }
    });
    assert.equal(criado.status, 201);
    const apagado = await pedir(servidor, 'DELETE', '/api/clientes/' + criado.json.cliente.id, { cookie: cookie1 });
    assert.equal(apagado.status, 200);

    const alheio = await pedir(servidor, 'GET', '/api/clientes/' + cliente2, { cookie: cookie1 });
    assert.equal(alheio.status, 404);
    const lista = await pedir(servidor, 'GET', '/api/clientes', { cookie: cookie1 });
    assert.deepEqual(lista.json.clientes.map((c) => c.nome), ['Cliente Sigiloso']);
    const tentativa = await pedir(servidor, 'DELETE', '/api/clientes/' + cliente2, { cookie: cookie1 });
    assert.equal(tentativa.status, 404);
    assert.equal(db.prepare('SELECT nome FROM clientes WHERE id = ?').get(cliente2).nome, 'Cliente Dois');
    const alteracao = await pedir(servidor, 'PUT', '/api/clientes/' + cliente2, {
      cookie: cookie1,
      corpo: { nome: 'Invadido' }
    });
    assert.equal(alteracao.status, 404);
  });

  it('busca, painel, sino e feriados não misturam', async () => {
    const busca = await pedir(servidor, 'GET', '/api/busca?q=Sigiloso', { cookie: cookie2 });
    assert.deepEqual(busca.json.clientes, []);
    const painel = await pedir(servidor, 'GET', '/api/dashboard', { cookie: cookie2 });
    assert.equal(painel.json.totais.clientes, 1);
    assert.equal(painel.json.totais.processosAtivos, 1);
    const sino = await pedir(servidor, 'GET', '/api/dashboard/alertas', { cookie: cookie1 });
    assert.equal(sino.json.alertas.some((a) => a.titulo === 'Prazo do dois'), false);
    const feriados2 = await pedir(servidor, 'GET', '/api/feriados', { cookie: cookie2 });
    assert.equal(feriados2.json.feriados.some((f) => f.data === '2026-09-20'), false);
    const feriados1 = await pedir(servidor, 'GET', '/api/feriados', { cookie: cookie1 });
    assert.equal(feriados1.json.feriados.some((f) => f.data === '2026-09-20'), true);
  });

  it('não baixa o documento nem sincroniza o processo do outro', async () => {
    const negado = await pedir(servidor, 'GET', '/api/documentos/' + documento1 + '/arquivo', { cookie: cookie2 });
    assert.equal(negado.status, 404);
    const permitido = await pedir(servidor, 'GET', '/api/documentos/' + documento1 + '/arquivo', { cookie: cookie1 });
    assert.equal(permitido.status, 200);
    assert.match(permitido.texto, /segredo do um/);

    const sync = await pedir(servidor, 'POST', '/api/processos/' + processo2 + '/sincronizar-movimentacoes', {
      cookie: cookie1
    });
    assert.equal(sync.status, 404);
    const meta = db.prepare('SELECT movimentacao_tentativa_em FROM processos WHERE id = ?').get(processo2);
    assert.equal(meta.movimentacao_tentativa_em, null);

    const resumo = await pedir(servidor, 'POST', '/api/publicacoes/' + publicacao2 + '/resumir', { cookie: cookie1 });
    assert.equal(resumo.status, 404);
    assert.equal(db.prepare('SELECT resumo FROM publicacoes WHERE id = ?').get(publicacao2).resumo, null);
  });

  it('administrador só vê e mexe nas pessoas do próprio escritório', async () => {
    const lista = await pedir(servidor, 'GET', '/api/usuarios', { cookie: cookieAdmin1 });
    assert.equal(lista.status, 200);
    assert.equal(lista.json.usuarios.some((u) => u.id === usuario2), false);
    assert.equal(lista.json.usuarios.some((u) => u.id === segundo.usuarioId), false);
    const colegas = await pedir(servidor, 'GET', '/api/auth/usuarios', { cookie: cookie1 });
    assert.equal(colegas.json.usuarios.some((u) => u.id === usuario2), false);

    const bloqueio = await pedir(servidor, 'GET', '/api/usuarios', { cookie: cookie1 });
    assert.equal(bloqueio.status, 403);
    const reset = await pedir(servidor, 'POST', '/api/usuarios/' + segundo.usuarioId + '/resetar-senha', {
      cookie: cookieAdmin1
    });
    assert.equal(reset.status, 404);

    const rebaixar = await pedir(servidor, 'PUT', '/api/usuarios/' + segundo.usuarioId, {
      cookie: cookieAdmin2,
      corpo: { nome: 'Admin Dois', login: 'admin', email: 'igual@escritorio.test', perfil: 'usuario' }
    });
    assert.equal(rebaixar.status, 400);
  });

  it('o e-mail do Google escolhe a conta do escritório informado', () => {
    const varias = auth.escolherContaGoogle('igual@escritorio.test');
    assert.equal(varias.length, 2);
    const uma = auth.escolherContaGoogle('igual@escritorio.test', segundo.escritorioId);
    assert.equal(uma.length, 1);
    assert.equal(uma[0].escritorio_id, segundo.escritorioId);
    assert.equal(auth.escolherContaGoogle('ninguem@escritorio.test', 1).length, 0);
  });

  after(async () => {
    if (servidor) await new Promise((resolve) => servidor.close(resolve));
    fs.rmSync(path.join(__dirname, '..', 'uploads', '1'), { recursive: true, force: true });
    try { db.close(); } catch { /* ignore */ }
    for (const sufixo of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(process.env.GESTAO_DB + sufixo); } catch { /* ignore */ }
    }
  });
});
