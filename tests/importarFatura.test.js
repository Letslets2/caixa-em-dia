// Importação da fatura do cartão pela API, com o leitor de PDF trocado por textos fictícios.

const { criarApiLogada } = require('./ajuda');
const { faturaItau, arquivoFalso, lerPdfFalso } = require('./ajudaFatura');
const { hoje, somarDias } = require('../src/utils/datas');
const { CATEGORIA_BANCO } = require('../src/db');

let api;
beforeEach(async () => { api = await criarApiLogada({ lerPdf: lerPdfFalso }); });

const daquiA = (dias) => somarDias(hoje(), dias);
const VENCIMENTO = daquiA(20);
const FECHAMENTO = daquiA(-5);
const fatura = (compras = [
  { data: daquiA(-25), descricao: 'MERCADO EXEMPLO', valor: 15000 },
  { data: daquiA(-12), descricao: 'LOJA EXEMPLO 02/03', valor: 10000 },
  { data: daquiA(-8), descricao: 'ANUIDADE DIFERENCIADA', valor: 2000 },
]) => arquivoFalso(faturaItau({ vencimento: VENCIMENTO, fechamento: FECHAMENTO, compras }));
const cartaoDoDia = () => api.post('/contas-fixas').send({
  nome: 'Cartão Exemplo', forma: 'fatura', dia_vencimento: Number(VENCIMENTO.slice(8, 10)),
});

describe('POST /importar-fatura/previa', () => {
  it('lê a fatura, sugere a categoria das tarifas e o cartão que vence no mesmo dia', async () => {
    const { body: cartao } = await cartaoDoDia();

    const { status, body } = await api.post('/importar-fatura/previa').send({ arquivo: fatura() });

    expect(status).toBe(200);
    expect(body).toMatchObject({
      banco: 'Itaú', vencimento: VENCIMENTO, total_centavos: 27000, soma_confere: true, ja_importadas: 0,
      cartao_sugerido: cartao.id, cartoes: [{ id: cartao.id, nome: 'Cartão Exemplo' }],
    });
    expect(body.compras.map((c) => [c.descricao, c.data_despesa, c.sugestao])).toEqual([
      ['MERCADO EXEMPLO', daquiA(-25), null],
      ['LOJA EXEMPLO', FECHAMENTO, null], // 2ª parcela: entra na data do fechamento
      ['ANUIDADE DIFERENCIADA', daquiA(-8), { acao: 'despesa', tipo: 'trabalho', categoria: CATEGORIA_BANCO, origem: 'regra' }],
    ]);
  });

  it('recusa arquivo que não é PDF', async () => {
    const arquivo = { nome: 'f.csv', conteudo_base64: Buffer.from('a;b').toString('base64') };
    const { status, body } = await api.post('/importar-fatura/previa').send({ arquivo });

    expect(status).toBe(400);
    expect(body.detalhes[0]).toMatch(/PDF/);
  });
});

describe('POST /importar-fatura', () => {
  it('exige o cartão e a categoria de cada compra', async () => {
    const semCartao = await api.post('/importar-fatura').send({ arquivo: fatura() });
    expect(semCartao.status).toBe(400);
    expect(semCartao.body.detalhes).toEqual(['diga de qual cartão é a fatura']);

    const semCategoria = await api.post('/importar-fatura').send({ arquivo: fatura(), cartao: 'Cartão Exemplo' });
    expect(semCategoria.body.detalhes.join(' ')).toMatch(/escolha a categoria: .* MERCADO EXEMPLO/);
  });

  it('com conta fixa: cria as despesas no crédito, preenche o valor da conta e não duplica', async () => {
    const { body: cartao } = await cartaoDoDia();
    const decisoes = [
      { indice: 0, acao: 'despesa', tipo: 'pessoal', categoria: 'Mercado da casa' },
      { indice: 1, acao: 'ignorar' },
    ];

    const { status, body } = await api.post('/importar-fatura').send({ arquivo: fatura(), conta_fixa_id: cartao.id, decisoes });

    expect(status).toBe(200);
    expect(body).toMatchObject({ cartao: 'Cartão Exemplo', despesas_criadas: 2, ignoradas: 1, conta: 'valor da conta fixa preenchido' });
    const despesas = (await api.get('/despesas')).body;
    expect(despesas.map((d) => [d.descricao, d.forma_pagamento, d.cartao, d.valor_centavos]).sort()).toEqual([
      ['ANUIDADE DIFERENCIADA', 'credito', 'Cartão Exemplo', 2000],
      ['MERCADO EXEMPLO', 'credito', 'Cartão Exemplo', 15000],
    ]);
    const conta = (await api.get('/contas-a-pagar')).body.contas.find((c) => c.descricao === 'Fatura Cartão Exemplo');
    expect(conta).toMatchObject({ valor_centavos: 27000, vencimento: VENCIMENTO });

    const denovo = await api.post('/importar-fatura').send({ arquivo: fatura(), conta_fixa_id: cartao.id });
    expect(denovo.body).toMatchObject({ despesas_criadas: 0, ja_importadas: 3 });
    expect((await api.get('/despesas')).body).toHaveLength(2);
  });

  it('próxima fatura: lembra a categoria do estabelecimento; cartão avulso vira fatura em contas a pagar', async () => {
    await api.post('/importar-fatura').send({
      arquivo: fatura(), cartao: 'Cartão Avulso',
      decisoes: [{ indice: 0, acao: 'despesa', tipo: 'pessoal', categoria: 'Mercado da casa' }, { indice: 1, acao: 'ignorar' }],
    });
    expect((await api.get('/faturas')).body).toEqual([
      expect.objectContaining({ cartao: 'Cartão Avulso', valor_centavos: 27000, vencimento: VENCIMENTO, pago: false }),
    ]);

    const outra = arquivoFalso(faturaItau({
      vencimento: daquiA(50), fechamento: daquiA(-1),
      compras: [{ data: daquiA(-2), descricao: 'MERCADO EXEMPLO', valor: 9000 }, { data: daquiA(-1), descricao: 'LOJA EXEMPLO 03/03', valor: 10000 }],
    }));
    const { body } = await api.post('/importar-fatura/previa').send({ arquivo: outra });

    expect(body.compras.map((c) => c.sugestao)).toEqual([
      { acao: 'despesa', tipo: 'pessoal', categoria: 'Mercado da casa', origem: 'memoria' },
      { acao: 'ignorar', origem: 'memoria' },
    ]);
  });
});
