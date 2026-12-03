const request = require('supertest');
const { criarApp } = require('../src/app');
const { criarBanco } = require('../src/db');

let app;

beforeEach(async () => {
  const db = await criarBanco(':memory:');
  app = criarApp({ db });
});

const despesa = (dados) => request(app).post('/despesas').send({
  descricao: 'Compra',
  estabelecimento: 'Mercado Exemplo',
  forma_pagamento: 'cartao',
  cartao: 'Cartão 1',
  ...dados,
});
const caixa = (data, valores) => request(app).put(`/fechamentos/${data}`).send(valores);

describe('GET /resumo', () => {
  it('calcula entradas, saídas por categoria e lucro do mês', async () => {
    await caixa('2026-11-10', { cartao_centavos: 100000, pix_centavos: 50000, dinheiro_centavos: 10000 });
    await caixa('2026-11-11', { cartao_centavos: 80000, pix_centavos: 0, dinheiro_centavos: 20000 });
    await despesa({ categoria: 'Bebidas', valor_centavos: 60000, data_compra: '2026-11-05' });
    await despesa({ categoria: 'Bebidas', valor_centavos: 40000, data_compra: '2026-11-20' });
    await despesa({ categoria: 'Gás', valor_centavos: 12000, data_compra: '2026-11-08' });

    const resposta = await request(app).get('/resumo?mes=2026-11');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({
      mes: '2026-11',
      entradas_centavos: 260000,
      entradas_por_forma: { cartao: 180000, pix: 50000, dinheiro: 30000 },
      saidas_centavos: 112000,
      saidas_por_categoria: { Bebidas: 100000, Gás: 12000 },
      lucro_centavos: 148000,
    });
  });

  it('conta a despesa pelo mês da compra, mesmo que o boleto seja pago no mês seguinte', async () => {
    await despesa({
      categoria: 'Alimentos', valor_centavos: 50000, data_compra: '2026-10-28',
      forma_pagamento: 'boleto', cartao: undefined, vencimento: '2026-11-10',
    });
    await request(app).patch('/despesas/1/pagar').send({ data_pagamento: '2026-11-10' });

    const outubro = await request(app).get('/resumo?mes=2026-10');
    const novembro = await request(app).get('/resumo?mes=2026-11');

    expect(outubro.body.saidas_centavos).toBe(50000);
    expect(novembro.body.saidas_centavos).toBe(0);
  });

  it('mostra lucro negativo (prejuízo) quando gasta mais do que entra', async () => {
    await caixa('2026-11-10', { cartao_centavos: 10000, pix_centavos: 0, dinheiro_centavos: 0 });
    await despesa({ categoria: 'Alimentos', valor_centavos: 30000, data_compra: '2026-11-10' });

    const resposta = await request(app).get('/resumo?mes=2026-11');

    expect(resposta.body.lucro_centavos).toBe(-20000);
  });

  it('devolve tudo zerado para um mês sem movimento', async () => {
    const resposta = await request(app).get('/resumo?mes=2026-01');

    expect(resposta.body).toMatchObject({ entradas_centavos: 0, saidas_centavos: 0, lucro_centavos: 0 });
    expect(resposta.body.saidas_por_categoria).toEqual({});
  });

  it('recusa mês em formato inválido', async () => {
    const resposta = await request(app).get('/resumo?mes=2026-13');

    expect(resposta.status).toBe(400);
  });
});
