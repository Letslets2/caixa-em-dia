const request = require('supertest');
const { criarApp } = require('../src/app');
const { criarBanco } = require('../src/db');

let app;

beforeEach(async () => {
  const db = await criarBanco(':memory:');
  app = criarApp({ db });
});

const caixa = { cartao_centavos: 120000, pix_centavos: 45000, dinheiro_centavos: 20000 };
const salvarCaixa = (data, valores) => request(app).put(`/fechamentos/${data}`).send(valores);

describe('PUT /fechamentos/:data', () => {
  it('registra o caixa do dia com status 201 e calcula o total', async () => {
    const resposta = await salvarCaixa('2026-11-30', caixa);

    expect(resposta.status).toBe(201);
    expect(resposta.body).toMatchObject({ data: '2026-11-30', ...caixa, total_centavos: 185000 });
  });

  it('corrige o caixa do mesmo dia com status 200, sem criar outro (idempotente)', async () => {
    await salvarCaixa('2026-11-30', caixa);

    const correcao = await salvarCaixa('2026-11-30', { ...caixa, pix_centavos: 50000 });
    const lista = await request(app).get('/fechamentos?mes=2026-11');

    expect(correcao.status).toBe(200);
    expect(correcao.body.total_centavos).toBe(190000);
    expect(lista.body).toHaveLength(1);
  });

  it('aceita um dia com tudo zero', async () => {
    const resposta = await salvarCaixa('2026-11-29', { cartao_centavos: 0, pix_centavos: 0, dinheiro_centavos: 0 });

    expect(resposta.status).toBe(201);
    expect(resposta.body.total_centavos).toBe(0);
  });

  it('recusa data no futuro', async () => {
    const resposta = await salvarCaixa('2999-01-01', caixa);

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes).toContain('data não pode ser no futuro');
  });

  it('recusa data inválida e valores negativos ou faltando', async () => {
    const resposta = await salvarCaixa('30-11-2026', { cartao_centavos: -1, pix_centavos: 100 });

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes).toEqual([
      'data deve ser uma data válida no formato AAAA-MM-DD',
      'cartao_centavos deve ser um número inteiro maior ou igual a zero',
      'dinheiro_centavos deve ser um número inteiro maior ou igual a zero',
    ]);
  });
});

describe('GET /fechamentos', () => {
  it('lista só os fechamentos do mês pedido, em ordem de data', async () => {
    await salvarCaixa('2026-11-30', caixa);
    await salvarCaixa('2026-11-02', caixa);
    await salvarCaixa('2026-10-31', caixa);

    const resposta = await request(app).get('/fechamentos?mes=2026-11');

    expect(resposta.status).toBe(200);
    expect(resposta.body.map((f) => f.data)).toEqual(['2026-11-02', '2026-11-30']);
  });

  it('recusa mês em formato inválido', async () => {
    const resposta = await request(app).get('/fechamentos?mes=11-2026');

    expect(resposta.status).toBe(400);
  });
});
