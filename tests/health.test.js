// Testes de rota: o supertest faz requisições HTTP direto no app,
// sem precisar ligar o servidor (por isso app.js e server.js são separados).

const request = require('supertest');
const { criarAppDeTeste, criarApiLogada } = require('./ajuda');

describe('GET /health (aberta, sem login)', () => {
  let app;

  beforeEach(async () => {
    app = await criarAppDeTeste();
  });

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
  it('responde 404 com mensagem de erro para quem está logado', async () => {
    const api = await criarApiLogada();

    const resposta = await api.get('/rota-que-nao-existe');

    expect(resposta.status).toBe(404);
    expect(resposta.body).toEqual({ erro: 'Rota não encontrada' });
  });

  it('responde 401 sem login (não revela quais rotas existem)', async () => {
    const app = await criarAppDeTeste();

    const resposta = await request(app).get('/rota-que-nao-existe');

    expect(resposta.status).toBe(401);
  });
});
