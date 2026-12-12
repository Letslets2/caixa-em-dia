const { criarApiLogada } = require('./ajuda');
const { hoje } = require('../src/utils/datas');

let api;

// Antes de cada teste: um banco novo, vazio, só na memória.
// Assim um teste nunca interfere no outro e os dados reais nunca são tocados.
beforeEach(async () => {
  api = await criarApiLogada();
});

// Dados fictícios usados nos testes.
const compraNoCartao = {
  descricao: 'Refrigerante e cerveja',
  estabelecimento: 'Mercado Exemplo',
  valor_centavos: 34050,
  data_compra: '2026-12-01',
  forma_pagamento: 'credito',
  cartao: 'Cartão do mercado',
  itens: [{ tipo: 'trabalho', categoria: 'Bebidas', valor_centavos: 34050 }],
};

const boletoFornecedor = {
  descricao: 'Carne e frango',
  estabelecimento: 'Distribuidora Exemplo',
  valor_centavos: 120000,
  data_compra: '2026-12-01',
  forma_pagamento: 'boleto',
  vencimento: '2026-12-15',
  itens: [{ tipo: 'trabalho', categoria: 'Alimentos', valor_centavos: 120000 }],
};

// Nota do mercado dividida: comida e bebida do comércio e uma parte para a casa.
const notaDoMercado = {
  descricao: 'Compra do mês',
  estabelecimento: 'Mercado Exemplo',
  valor_centavos: 45000,
  data_compra: '2026-12-01',
  forma_pagamento: 'credito',
  cartao: 'Cartão do mercado',
  itens: [
    { tipo: 'trabalho', categoria: 'Alimentos', valor_centavos: 30000 },
    { tipo: 'trabalho', categoria: 'Bebidas', valor_centavos: 10000 },
    { tipo: 'pessoal', categoria: 'Mercado da casa', valor_centavos: 5000 },
  ],
};

const cadastrar = (despesa) => api.post('/despesas').send(despesa);

describe('POST /despesas', () => {
  it('cadastra uma compra no crédito já como paga, na data da compra, com o item', async () => {
    const resposta = await cadastrar(compraNoCartao);

    expect(resposta.status).toBe(201);
    expect(resposta.body).toMatchObject({
      id: 1,
      estabelecimento: 'Mercado Exemplo',
      valor_centavos: 34050,
      pago: true,
      data_pagamento: '2026-12-01',
      itens: [{ tipo: 'trabalho', categoria: 'Bebidas', valor_centavos: 34050 }],
    });
  });

  it('cadastra uma nota dividida em categorias de trabalho e pessoal', async () => {
    const resposta = await cadastrar(notaDoMercado);

    expect(resposta.status).toBe(201);
    expect(resposta.body.itens).toEqual(notaDoMercado.itens);
  });

  it('recusa itens cuja soma não fecha com o total, e não grava nada', async () => {
    const resposta = await cadastrar({ ...notaDoMercado, valor_centavos: 50000 });
    const lista = await api.get('/despesas');

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes).toContain('a soma dos itens (45000) deve ser igual ao valor_centavos da despesa (50000)');
    expect(lista.body).toEqual([]);
  });

  it('recusa categoria que não pertence ao tipo (Alimentos não é pessoal)', async () => {
    const resposta = await cadastrar({
      ...compraNoCartao, itens: [{ tipo: 'pessoal', categoria: 'Alimentos', valor_centavos: 34050 }],
    });

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes[0]).toMatch(/^item 1: categoria de pessoal deve ser uma destas/);
  });

  it('o banco também recusa um item com categoria errada (última barreira)', async () => {
    const { criarBanco } = require('../src/db');
    const db = await criarBanco(':memory:');
    await db.execute(`INSERT INTO despesas (descricao, estabelecimento, valor_centavos, data_compra, forma_pagamento)
                      VALUES ('x', 'y', 100, '2026-12-01', 'pix')`);

    await expect(db.execute(`INSERT INTO despesa_itens (despesa_id, tipo, categoria, valor_centavos)
                             VALUES (1, 'pessoal', 'Bebidas', 100)`)).rejects.toThrow(/CHECK/);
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

    const resposta = await api.get('/despesas');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toHaveLength(2);
  });

  it('filtra só as pendentes com ?status=pendente', async () => {
    await cadastrar(compraNoCartao);
    await cadastrar(boletoFornecedor);

    const resposta = await api.get('/despesas?status=pendente');

    expect(resposta.body).toHaveLength(1);
    expect(resposta.body[0].forma_pagamento).toBe('boleto');
  });

  it('filtra só as pagas com ?status=paga', async () => {
    await cadastrar(compraNoCartao);
    await cadastrar(boletoFornecedor);

    const resposta = await api.get('/despesas?status=paga');

    expect(resposta.body).toHaveLength(1);
    expect(resposta.body[0].forma_pagamento).toBe('credito');
  });
});

describe('GET /despesas/:id', () => {
  it('mostra uma despesa existente', async () => {
    await cadastrar(compraNoCartao);

    const resposta = await api.get('/despesas/1');

    expect(resposta.status).toBe(200);
    expect(resposta.body.descricao).toBe('Refrigerante e cerveja');
  });

  it('responde 404 para uma despesa que não existe', async () => {
    const resposta = await api.get('/despesas/999');

    expect(resposta.status).toBe(404);
    expect(resposta.body).toEqual({ erro: 'Despesa não encontrada' });
  });
});

describe('PATCH /despesas/:id/pagar', () => {
  it('marca um boleto como pago com a data de hoje', async () => {
    await cadastrar(boletoFornecedor);

    const resposta = await api.patch('/despesas/1/pagar');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ pago: true, data_pagamento: hoje() });
  });

  it('responde 409 se a despesa já estiver paga', async () => {
    await cadastrar(compraNoCartao);

    const resposta = await api.patch('/despesas/1/pagar');

    expect(resposta.status).toBe(409);
  });

  it('responde 404 para uma despesa que não existe', async () => {
    const resposta = await api.patch('/despesas/999/pagar');

    expect(resposta.status).toBe(404);
  });
});

describe('DELETE /despesas/:id', () => {
  it('apaga a despesa e depois ela não é mais encontrada', async () => {
    await cadastrar(compraNoCartao);

    const apagar = await api.delete('/despesas/1');
    const buscar = await api.get('/despesas/1');

    expect(apagar.status).toBe(204);
    expect(buscar.status).toBe(404);
  });

  it('apaga os itens junto com a despesa (não ficam itens soltos no banco)', async () => {
    const { criarBanco } = require('../src/db');
    const { criarApiLogada: criar } = require('./ajuda');
    const db = await criarBanco(':memory:');
    const apiComBanco = await criar({ db });
    await apiComBanco.post('/despesas').send(notaDoMercado);

    await apiComBanco.delete('/despesas/1');
    const { rows } = await db.execute('SELECT COUNT(*) AS n FROM despesa_itens');

    expect(rows[0].n).toBe(0);
  });

  it('responde 404 ao apagar uma despesa que não existe', async () => {
    const resposta = await api.delete('/despesas/999');

    expect(resposta.status).toBe(404);
  });
});
