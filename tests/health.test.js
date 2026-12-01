// Testes de rota: o supertest faz requisições HTTP direto no app,
// sem precisar ligar o servidor (por isso app.js e server.js são separados).

const request = require('supertest');
const { criarApp } = require('../src/app');
const { criarBanco } = require('../src/db');

let app;

// Antes de cada teste: um banco novo, vazio, só na memória.
beforeEach(async () => {
  const db = await criarBanco(':memory:');
  app = criarApp({ db });
});

describe('GET /health', () => {
  it('responde 200 com status ok', async () => {
    const resposta = await request(app).get('/health');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({ status: 'ok' });
  });

  it('responde em formato JSON', async () => {
    const resposta = await request(app).get('/health');

    expect(resposta.headers['content-type']).toMatch(/application\/json/);
  });
});

describe('rota inexistente', () => {
  it('responde 404 com mensagem de erro', async () => {
    const resposta = await request(app).get('/rota-que-nao-existe');

    expect(resposta.status).toBe(404);
    expect(resposta.body).toEqual({ erro: 'Rota não encontrada' });
  });
});
