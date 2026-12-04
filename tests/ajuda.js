// ajuda.js: monta o app para os testes, já com login feito.
//
// Os valores abaixo são SÓ de teste (nunca a senha real do comércio).
// O custo do bcrypt fica baixo (4) para os testes rodarem rápido; no sistema real é 12.

const request = require('supertest');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../src/app');
const { criarBanco } = require('../src/db');

const SENHA_DE_TESTE = 'senha-de-teste';
const autenticacaoDeTeste = {
  senhaHash: bcrypt.hashSync(SENHA_DE_TESTE, 4),
  segredo: 'segredo-de-teste-com-pelo-menos-32-caracteres',
};

// App sem login feito, com banco novo em memória (ou o banco passado).
async function criarAppDeTeste({ db, ia } = {}) {
  return criarApp({ db: db ?? await criarBanco(':memory:'), autenticacao: autenticacaoDeTeste, ia });
}

// App com login feito: api.get('/rota') já manda o cabeçalho Authorization.
async function criarApiLogada(opcoes) {
  const app = await criarAppDeTeste(opcoes);
  const { body } = await request(app).post('/login').send({ senha: SENHA_DE_TESTE });

  const comToken = (metodo) => (url) =>
    request(app)[metodo](url).set('Authorization', `Bearer ${body.token}`);

  return {
    app,
    token: body.token,
    get: comToken('get'),
    post: comToken('post'),
    put: comToken('put'),
    patch: comToken('patch'),
    delete: comToken('delete'),
  };
}

module.exports = { criarAppDeTeste, criarApiLogada, SENHA_DE_TESTE, autenticacaoDeTeste };
