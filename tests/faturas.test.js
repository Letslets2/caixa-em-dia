const request = require('supertest');
const { criarApp } = require('../src/app');
const { criarBanco } = require('../src/db');

let app;

beforeEach(async () => {
  const db = await criarBanco(':memory:');
  app = criarApp({ db });
});

const fatura = { cartao: 'Assaí', valor_centavos: 250000, vencimento: '2026-12-10' };
const cadastrar = (dados) => request(app).post('/faturas').send(dados);

describe('POST /faturas', () => {
  it('cadastra a fatura pendente com status 201', async () => {
    const resposta = await cadastrar(fatura);

    expect(resposta.status).toBe(201);
    expect(resposta.body).toMatchObject({ id: 1, ...fatura, pago: false, data_pagamento: null });
  });

  it('recusa fatura sem cartão, com valor inválido e vencimento inválido', async () => {
    const resposta = await cadastrar({ cartao: '  ', valor_centavos: 10.5, vencimento: '10/12/2026' });

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes).toEqual([
      'cartao é obrigatório',
      'valor_centavos deve ser um número inteiro maior que zero',
      'vencimento deve ser uma data válida no formato AAAA-MM-DD',
    ]);
  });
});

describe('GET /faturas', () => {
  it('lista em ordem de vencimento e filtra por status', async () => {
    await cadastrar({ ...fatura, cartao: 'Cartão 2', vencimento: '2026-12-20' });
    await cadastrar(fatura);
    await request(app).patch('/faturas/1/pagar').send({});

    const todas = await request(app).get('/faturas');
    const pendentes = await request(app).get('/faturas?status=pendente');

    expect(todas.body.map((f) => f.vencimento)).toEqual(['2026-12-10', '2026-12-20']);
    expect(pendentes.body.map((f) => f.cartao)).toEqual(['Assaí']);
  });

  it('recusa status inválido', async () => {
    const resposta = await request(app).get('/faturas?status=atrasada');

    expect(resposta.status).toBe(400);
  });
});

describe('PATCH /faturas/:id/pagar', () => {
  it('marca como paga com a data informada e recusa pagar de novo (409)', async () => {
    await cadastrar(fatura);

    const pagamento = await request(app).patch('/faturas/1/pagar').send({ data_pagamento: '2026-12-09' });
    const deNovo = await request(app).patch('/faturas/1/pagar').send({});

    expect(pagamento.status).toBe(200);
    expect(pagamento.body).toMatchObject({ pago: true, data_pagamento: '2026-12-09' });
    expect(deNovo.status).toBe(409);
  });

  it('responde 404 para fatura que não existe', async () => {
    const resposta = await request(app).patch('/faturas/99/pagar').send({});

    expect(resposta.status).toBe(404);
  });
});

describe('DELETE /faturas/:id', () => {
  it('apaga com 204 e depois responde 404', async () => {
    await cadastrar(fatura);

    const apagar = await request(app).delete('/faturas/1');
    const buscar = await request(app).get('/faturas/1');

    expect(apagar.status).toBe(204);
    expect(buscar.status).toBe(404);
  });
});

it('a fatura NÃO entra no lucro do mês (as compras no cartão já contaram)', async () => {
  await cadastrar(fatura);

  const resumo = await request(app).get('/resumo?mes=2026-12');

  expect(resumo.body.saidas_centavos).toBe(0);
});
