const { criarApiLogada, comItem, relatorioStone } = require('./ajuda');

let api;

beforeEach(async () => {
  api = await criarApiLogada();
});

const despesa = (dados) => api.post('/despesas').send(comItem({
  descricao: 'Compra',
  estabelecimento: 'Mercado Exemplo',
  forma_pagamento: 'credito',
  cartao: 'Cartão 1',
  ...dados,
}));
// Receitas de um dia: cartões e Pix pela maquininha (importados) e dinheiro digitado no caixa.
async function caixa(data, { debito = 0, credito = 0, pix = 0, dinheiro = 0 }) {
  const vendas = [['debito', debito], ['credito', credito], ['pix', pix]].filter(([, valor]) => valor > 0);
  if (vendas.length) await api.post('/vendas-maquininhas').send(relatorioStone(vendas.map(([forma, valor]) => [data, forma, valor])));
  await api.put(`/fechamentos/${data}`).send({ dinheiro_centavos: dinheiro, pix_conta_centavos: 0 });
}

describe('GET /resumo', () => {
  it('calcula receitas por forma, despesas por tipo e categoria, lucro do comércio e saldo', async () => {
    await caixa('2026-11-10', { debito: 40000, credito: 60000, pix: 50000, dinheiro: 10000 });
    await caixa('2026-11-11', { debito: 30000, credito: 50000, dinheiro: 20000 });
    await despesa({ categoria: 'Bebidas', valor_centavos: 60000, data_compra: '2026-11-05' });
    await despesa({ categoria: 'Bebidas', valor_centavos: 40000, data_compra: '2026-11-20' });
    await despesa({ categoria: 'Gás', valor_centavos: 12000, data_compra: '2026-11-08' });
    await despesa({ categoria: 'Moradia', tipo: 'pessoal', valor_centavos: 65000, data_compra: '2026-11-10' });

    const resposta = await api.get('/resumo?mes=2026-11');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({
      mes: '2026-11',
      entradas_centavos: 260000,
      entradas_por_forma: { debito: 70000, credito: 110000, pix: 50000, dinheiro: 30000 },
      vendas_importadas_ate: '2026-11-11',
      saidas_centavos: 177000,
      saidas_por_tipo: { trabalho: 112000, pessoal: 65000 },
      saidas_por_categoria: { trabalho: { Bebidas: 100000, Gás: 12000 }, pessoal: { Moradia: 65000 } },
      lucro_centavos: 148000, // 260.000 - 112.000 (só o comércio)
      saldo_centavos: 83000, // 260.000 - 177.000 (comércio e casa)
    });
  });

  it('soma cada parte de uma nota dividida na sua categoria', async () => {
    await api.post('/despesas').send({
      descricao: 'Nota do mercado', estabelecimento: 'Mercado Exemplo', valor_centavos: 45000, data_compra: '2026-11-05',
      forma_pagamento: 'pix',
      itens: [
        { tipo: 'trabalho', categoria: 'Alimentos', valor_centavos: 30000 },
        { tipo: 'trabalho', categoria: 'Bebidas', valor_centavos: 10000 },
        { tipo: 'pessoal', categoria: 'Mercado da casa', valor_centavos: 5000 },
      ],
    });

    const { body } = await api.get('/resumo?mes=2026-11');

    expect(body.saidas_por_categoria).toEqual({
      trabalho: { Alimentos: 30000, Bebidas: 10000 }, pessoal: { 'Mercado da casa': 5000 },
    });
    expect(body.saidas_por_tipo).toEqual({ trabalho: 40000, pessoal: 5000 });
  });

  it('conta a despesa pelo mês da compra, mesmo que o boleto seja pago no mês seguinte', async () => {
    await despesa({
      categoria: 'Alimentos', valor_centavos: 50000, data_compra: '2026-10-28',
      forma_pagamento: 'boleto', cartao: undefined, vencimento: '2026-11-10',
    });
    await api.patch('/despesas/1/pagar').send({ data_pagamento: '2026-11-10' });

    const outubro = await api.get('/resumo?mes=2026-10');
    const novembro = await api.get('/resumo?mes=2026-11');

    expect(outubro.body.saidas_centavos).toBe(50000);
    expect(novembro.body.saidas_centavos).toBe(0);
  });

  it('mostra lucro negativo (prejuízo) quando gasta mais do que entra', async () => {
    await caixa('2026-11-10', { credito: 10000 });
    await despesa({ categoria: 'Alimentos', valor_centavos: 30000, data_compra: '2026-11-10' });

    const resposta = await api.get('/resumo?mes=2026-11');

    expect(resposta.body.lucro_centavos).toBe(-20000);
  });

  it('devolve tudo zerado para um mês sem movimento', async () => {
    const resposta = await api.get('/resumo?mes=2026-01');

    expect(resposta.body).toMatchObject({ entradas_centavos: 0, saidas_centavos: 0, lucro_centavos: 0 });
    expect(resposta.body.saidas_por_categoria).toEqual({ trabalho: {}, pessoal: {} });
  });

  it('recusa mês em formato inválido', async () => {
    const resposta = await api.get('/resumo?mes=2026-13');

    expect(resposta.status).toBe(400);
  });
});
