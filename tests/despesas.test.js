const request = require('supertest');
const { criarApp } = require('../src/app');
const { criarBanco } = require('../src/db');
const { hoje } = require('../src/rotas/despesas');

let app;

// Antes de cada teste: um banco novo, vazio, só na memória.
// Assim um teste nunca interfere no outro e os dados reais nunca são tocados.
beforeEach(async () => {
  const db = await criarBanco(':memory:');
  app = criarApp({ db });
});

// Dados fictícios usados nos testes.
const compraNoCartao = {
  descricao: 'Refrigerante e cerveja',
  categoria: 'Bebidas',
  estabelecimento: 'Mercado Exemplo',
  valor_centavos: 34050,
  data_compra: '2026-12-01',
  forma_pagamento: 'cartao',
  cartao: 'Cartão do mercado',
};

const boletoFornecedor = {
  descricao: 'Carne e frango',
  categoria: 'Alimentos',
  estabelecimento: 'Distribuidora Exemplo',
  valor_centavos: 120000,
  data_compra: '2026-12-01',
  forma_pagamento: 'boleto',
  vencimento: '2026-12-15',
};

const cadastrar = (despesa) => request(app).post('/despesas').send(despesa);

describe('POST /despesas', () => {
  it('cadastra uma compra no cartão já como paga, na data da compra', async () => {
    const resposta = await cadastrar(compraNoCartao);

    expect(resposta.status).toBe(201);
    expect(resposta.body).toMatchObject({
      id: 1,
      estabelecimento: 'Mercado Exemplo',
      valor_centavos: 34050,
      pago: true,
      data_pagamento: '2026-12-01',
    });
  });

  it('cadastra um boleto como pendente, sem data de pagamento', async () => {
    const resposta = await cadastrar(boletoFornecedor);

    expect(resposta.status).toBe(201);
    expect(resposta.body).toMatchObject({ pago: false, data_pagamento: null, vencimento: '2026-12-15' });
  });

  it('usa a data de hoje quando data_compra não é informada', async () => {
    const { data_compra, ...semData } = compraNoCartao;
    const resposta = await cadastrar(semData);

    expect(resposta.body.data_compra).toBe(hoje());
  });
});

describe('GET /despesas', () => {
  it('lista todas as despesas', async () => {
    await cadastrar(compraNoCartao);
    await cadastrar(boletoFornecedor);

    const resposta = await request(app).get('/despesas');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toHaveLength(2);
  });

  it('filtra só as pendentes com ?status=pendente', async () => {
    await cadastrar(compraNoCartao);
    await cadastrar(boletoFornecedor);

    const resposta = await request(app).get('/despesas?status=pendente');

    expect(resposta.body).toHaveLength(1);
    expect(resposta.body[0].forma_pagamento).toBe('boleto');
  });

  it('filtra só as pagas com ?status=paga', async () => {
    await cadastrar(compraNoCartao);
    await cadastrar(boletoFornecedor);

    const resposta = await request(app).get('/despesas?status=paga');

    expect(resposta.body).toHaveLength(1);
    expect(resposta.body[0].forma_pagamento).toBe('cartao');
  });
});

describe('GET /despesas/:id', () => {
  it('mostra uma despesa existente', async () => {
    await cadastrar(compraNoCartao);

    const resposta = await request(app).get('/despesas/1');

    expect(resposta.status).toBe(200);
    expect(resposta.body.descricao).toBe('Refrigerante e cerveja');
  });

  it('responde 404 para uma despesa que não existe', async () => {
    const resposta = await request(app).get('/despesas/999');

    expect(resposta.status).toBe(404);
    expect(resposta.body).toEqual({ erro: 'Despesa não encontrada' });
  });
});

describe('PATCH /despesas/:id/pagar', () => {
  it('marca um boleto como pago com a data de hoje', async () => {
    await cadastrar(boletoFornecedor);

    const resposta = await request(app).patch('/despesas/1/pagar');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ pago: true, data_pagamento: hoje() });
  });

  it('responde 409 se a despesa já estiver paga', async () => {
    await cadastrar(compraNoCartao);

    const resposta = await request(app).patch('/despesas/1/pagar');

    expect(resposta.status).toBe(409);
  });

  it('responde 404 para uma despesa que não existe', async () => {
    const resposta = await request(app).patch('/despesas/999/pagar');

    expect(resposta.status).toBe(404);
  });
});

describe('DELETE /despesas/:id', () => {
  it('apaga a despesa e depois ela não é mais encontrada', async () => {
    await cadastrar(compraNoCartao);

    const apagar = await request(app).delete('/despesas/1');
    const buscar = await request(app).get('/despesas/1');

    expect(apagar.status).toBe(204);
    expect(buscar.status).toBe(404);
  });

  it('responde 404 ao apagar uma despesa que não existe', async () => {
    const resposta = await request(app).delete('/despesas/999');

    expect(resposta.status).toBe(404);
  });
});
