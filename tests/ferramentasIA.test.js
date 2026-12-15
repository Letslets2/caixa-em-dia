// Ferramentas do agente com um banco em memória: parâmetros conferidos e valores formatados pelo sistema.

const { criarBanco } = require('../src/db');
const { criarDespesasRepositorio } = require('../src/repositorios/despesasRepositorio');
const { criarFechamentosRepositorio } = require('../src/repositorios/fechamentosRepositorio');
const { criarVendasRepositorio } = require('../src/repositorios/vendasRepositorio');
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
    resumoServico: criarResumoServico({
      despesasRepositorio: despesas, fechamentosRepositorio: criarFechamentosRepositorio(db), vendasRepositorio: criarVendasRepositorio(db),
    }),
    contasAPagarServico: criarContasAPagarServico(criarContasAPagarRepositorio(db)),
    despesasRepositorio: despesas,
  });
});

// Despesa de uma categoria só (o repositório recebe os itens prontos).
const despesa = ({ categoria = 'Alimentos', tipo = 'trabalho', ...campos }) => {
  const dados = {
    descricao: 'Compra', estabelecimento: 'Mercado Exemplo', valor_centavos: 10000,
    data_compra: '2026-11-10', forma_pagamento: 'pix', cartao: null, vencimento: null, pago: true, data_pagamento: '2026-11-10', ...campos,
  };
  return despesas.inserir({ ...dados, itens: [{ tipo, categoria, valor_centavos: dados.valor_centavos }] });
};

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

  it('numa nota dividida, o filtro de categoria pega só a parte daquela categoria', async () => {
    await despesas.inserir({
      descricao: 'Nota do mercado', estabelecimento: 'Mercado Exemplo', valor_centavos: 45000, data_compra: '2026-11-10',
      forma_pagamento: 'pix', cartao: null, vencimento: null, pago: true, data_pagamento: '2026-11-10',
      itens: [
        { tipo: 'trabalho', categoria: 'Alimentos', valor_centavos: 30000 },
        { tipo: 'trabalho', categoria: 'Bebidas', valor_centavos: 10000 },
        { tipo: 'pessoal', categoria: 'Mercado da casa', valor_centavos: 5000 },
      ],
    });

    const bebidas = await ferramentas.buscar_despesas({ mes: '2026-11', categoria: 'Bebidas' });
    const todas = await ferramentas.buscar_despesas({ mes: '2026-11' });

    expect(bebidas.dados).toMatchObject({ total: 'R$ 100,00', quantidade: 1 });
    expect(todas.dados).toMatchObject({ total: 'R$ 450,00', quantidade: 1 }); // 3 itens, mas 1 compra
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
    expect(dados).toMatchObject({ mes_em_andamento: true, resultado_do_comercio: 'lucro', valor_do_resultado: 'R$ 0,00' });
  });

  it('separa o resultado do comércio dos gastos pessoais e mostra o saldo', async () => {
    await despesa({ categoria: 'Bebidas', valor_centavos: 30000 });
    await despesa({ categoria: 'Moradia', tipo: 'pessoal', valor_centavos: 65000 });

    const { dados, permitidos } = await ferramentas.resumo_do_mes({ mes: '2026-11' });

    expect(dados).toMatchObject({
      entrou: 'R$ 0,00', saiu_com_o_comercio: 'R$ 300,00', resultado_do_comercio: 'prejuízo', valor_do_resultado: 'R$ 300,00',
      gastos_pessoais: 'R$ 650,00', saldo_do_mes: 'negativo em R$ 950,00',
      saidas_do_comercio_por_categoria: { Bebidas: 'R$ 300,00' }, gastos_pessoais_por_categoria: { Moradia: 'R$ 650,00' },
    });
    expect(permitidos.has('950,00')).toBe(true);
  });
});
