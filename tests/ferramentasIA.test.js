// Ferramentas do agente com um banco em memória: parâmetros conferidos e valores formatados pelo sistema.

const { criarBanco } = require('../src/db');
const { criarDespesasRepositorio } = require('../src/repositorios/despesasRepositorio');
const { criarFechamentosRepositorio } = require('../src/repositorios/fechamentosRepositorio');
const { criarFaturasRepositorio } = require('../src/repositorios/faturasRepositorio');
const { criarContasAPagarRepositorio } = require('../src/repositorios/contasAPagarRepositorio');
const { criarResumoServico } = require('../src/servicos/resumoServico');
const { criarContasAPagarServico } = require('../src/servicos/contasAPagarServico');
const { criarFerramentas } = require('../src/ia/ferramentas');
const { ErroDeValidacao } = require('../src/erros');
const { somarDias, hoje } = require('../src/utils/datas');

let ferramentas;
let despesas;
let faturas;

beforeEach(async () => {
  const db = await criarBanco(':memory:');
  despesas = criarDespesasRepositorio(db);
  faturas = criarFaturasRepositorio(db);
  ferramentas = criarFerramentas({
    resumoServico: criarResumoServico({ despesasRepositorio: despesas, fechamentosRepositorio: criarFechamentosRepositorio(db) }),
    contasAPagarServico: criarContasAPagarServico(criarContasAPagarRepositorio(db)),
    despesasRepositorio: despesas,
  });
});

const despesa = (campos) => despesas.inserir({
  descricao: 'Compra', categoria: 'Alimentos', estabelecimento: 'Mercado Exemplo', valor_centavos: 10000,
  data_compra: '2026-11-10', forma_pagamento: 'pix', cartao: null, vencimento: null, pago: true, data_pagamento: '2026-11-10', ...campos,
});

describe('buscar_despesas', () => {
  it('filtra por categoria e por pedaço do nome do lugar, e soma por lugar', async () => {
    await despesa({ estabelecimento: 'Atacado Exemplo', valor_centavos: 32000 });
    await despesa({ estabelecimento: 'Mercado Exemplo', valor_centavos: 80850 });
    await despesa({ categoria: 'Bebidas', valor_centavos: 5000 });
    await despesa({ data_compra: '2026-10-30' }); // outro mês

    const todas = await ferramentas.buscar_despesas({ mes: '2026-11', categoria: '', estabelecimento: '' });
    const noAtacado = await ferramentas.buscar_despesas({ mes: '2026-11', categoria: 'Alimentos', estabelecimento: 'atacado' });

    expect(todas.dados).toMatchObject({
      total: 'R$ 1.178,50', quantidade: 3,
      total_por_lugar: { 'Mercado Exemplo': 'R$ 858,50', 'Atacado Exemplo': 'R$ 320,00' },
    });
    expect(noAtacado.dados).toMatchObject({ total: 'R$ 320,00', quantidade: 1 });
    expect(noAtacado.permitidos.has('320,00')).toBe(true);
  });

  it.each([
    [{ mes: 'novembro' }, /mes inválido/],
    [{ mes: '2026-11', categoria: 'Cerveja' }, /categoria inválida/],
  ])('recusa parâmetro inválido %j', async (argumentos, mensagem) => {
    const erro = await ferramentas.buscar_despesas(argumentos).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroDeValidacao);
    expect(erro.detalhes[0]).toMatch(mensagem);
  });
});

describe('contas_a_pagar', () => {
  it('lista boletos e faturas pendentes com data e situação em português', async () => {
    await despesa({ descricao: 'Bebidas', forma_pagamento: 'boleto', pago: false, data_pagamento: null, vencimento: somarDias(hoje(), -2), valor_centavos: 120000 });
    await faturas.inserir({ cartao: 'Cartão Atacado', valor_centavos: 15800, vencimento: somarDias(hoje(), 3) });

    const { dados, permitidos } = await ferramentas.contas_a_pagar({});

    expect(dados).toMatchObject({ total_a_pagar: 'R$ 1.358,00', quantidade: 2, vencidas: 1, vencem_em_ate_7_dias: 1 });
    expect(dados.contas[0]).toMatch(/^Bebidas \(Mercado Exemplo\): R\$ 1\.200,00, vencimento \d{2}\/\d{2}\/\d{4} \(VENCIDA\)$/);
    expect(dados.contas[1]).toMatch(/^Fatura Cartão Atacado: R\$ 158,00, vencimento .* \(vence em até 7 dias\)$/);
    expect([...permitidos]).toEqual(expect.arrayContaining(['1.358,00', '1.200,00', '158,00']));
  });
});

describe('resumo_do_mes', () => {
  it('usa o mês atual quando a IA não informa o mês', async () => {
    const { dados } = await ferramentas.resumo_do_mes({ mes: '' });
    expect(dados).toMatchObject({ mes_em_andamento: true, resultado: 'lucro', valor_do_resultado: 'R$ 0,00' });
  });
});
