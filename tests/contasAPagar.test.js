const { criarApiLogada, comItem } = require('./ajuda');
const { hoje, somarDias } = require('../src/utils/datas');

let api;

beforeEach(async () => {
  api = await criarApiLogada();
});

// Datas relativas a hoje, para o teste funcionar em qualquer dia em que rodar.
const daquiA = (dias) => somarDias(hoje(), dias);

const boleto = (descricao, valor_centavos, vencimento) => api.post('/despesas').send(comItem({
  descricao, categoria: 'Alimentos', estabelecimento: 'Distribuidora Exemplo',
  valor_centavos, forma_pagamento: 'boleto', vencimento,
}));
const fatura = (cartao, valor_centavos, vencimento) =>
  api.post('/faturas').send({ cartao, valor_centavos, vencimento });

describe('GET /contas-a-pagar', () => {
  it('junta boletos e faturas pendentes, em ordem de vencimento, com a situação de cada um', async () => {
    await fatura('Cartão 1', 30000, daquiA(20));
    await boleto('Carne', 120000, daquiA(-2));
    await fatura('Assaí', 250000, daquiA(3));

    const resposta = await api.get('/contas-a-pagar');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ total_centavos: 400000, vencidas: 1, vencem_em_breve: 1 });
    expect(resposta.body.contas).toEqual([
      { tipo: 'boleto', id: 1, descricao: 'Carne (Distribuidora Exemplo)', valor_centavos: 120000,
        vencimento: daquiA(-2), dias_para_vencer: -2, situacao: 'vencida', forma: null, sem_data: false },
      { tipo: 'fatura', id: 2, descricao: 'Fatura Assaí', valor_centavos: 250000,
        vencimento: daquiA(3), dias_para_vencer: 3, situacao: 'vence_em_breve', forma: null, sem_data: false },
      { tipo: 'fatura', id: 1, descricao: 'Fatura Cartão 1', valor_centavos: 30000,
        vencimento: daquiA(20), dias_para_vencer: 20, situacao: 'em_dia', forma: null, sem_data: false },
    ]);
  });

  it('deixa de fora o que já foi pago e as compras à vista', async () => {
    await boleto('Pago', 10000, daquiA(1));
    await api.patch('/despesas/1/pagar').send({});
    await fatura('Cartão 1', 20000, daquiA(1));
    await api.patch('/faturas/1/pagar').send({});
    await api.post('/despesas').send(comItem({
      descricao: 'Gás', categoria: 'Gás', estabelecimento: 'Loja', valor_centavos: 12000, forma_pagamento: 'pix',
    }));

    const resposta = await api.get('/contas-a-pagar');

    expect(resposta.body).toEqual({ total_centavos: 0, vencidas: 0, vencem_em_breve: 0, sem_valor: 0, contas: [] });
  });
});
