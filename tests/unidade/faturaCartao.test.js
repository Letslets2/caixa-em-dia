// Leitura das faturas de cartão (textos com posição, no layout de cada banco; dados fictícios).

const { lerFaturaCartao, separarParcela } = require('../../src/importacao/faturaCartao');
const { CATEGORIA_BANCO } = require('../../src/db');
const { sugerirCategoriaDaCompra } = require('../../src/importacao/faturaCartao');
const { faturaItau, faturaSantander } = require('../ajudaFatura');

describe('Itaú', () => {
  const textos = faturaItau({
    vencimento: '2027-01-05',
    fechamento: '2026-12-28',
    compras: [
      { data: '2026-11-28', descricao: 'MERCADO EXEMPLO', valor: 15000 },
      { data: '2026-12-10', descricao: 'LOJA EXEMPLO 02/03', valor: 10000 },
      { data: '2026-12-12', descricao: 'FARMACIA EXEMPLO', valor: 4590 },
    ],
    futuras: [{ data: '2027-01-10', descricao: 'LOJA EXEMPLO 03/03', valor: 10000 }],
  });

  it('lê vencimento, fechamento, total e as compras das duas colunas (sem pagamentos e parcelas futuras)', () => {
    const fatura = lerFaturaCartao('f.pdf', textos);

    expect(fatura).toMatchObject({
      banco: 'Itaú', vencimento: '2027-01-05', fechamento: '2026-12-28',
      total_centavos: 29590, soma_compras_centavos: 29590, soma_confere: true, creditos: 0,
    });
    expect(fatura.compras).toEqual([
      { indice: 0, data: '2026-11-28', descricao: 'MERCADO EXEMPLO', parcela: null, valor_centavos: 15000 },
      { indice: 1, data: '2026-12-10', descricao: 'LOJA EXEMPLO', parcela: { numero: 2, total: 3 }, valor_centavos: 10000 },
      { indice: 2, data: '2026-12-12', descricao: 'FARMACIA EXEMPLO', parcela: null, valor_centavos: 4590 },
    ]);
  });

  it('avisa quando a soma não bate com o total do banco', () => {
    const semUma = textos.filter((t) => t.texto !== 'FARMACIA EXEMPLO');
    expect(lerFaturaCartao('f.pdf', semUma).soma_confere).toBe(false);
  });
});

describe('Santander', () => {
  it('lê descrição, parcela e valor (mesmo um ponto abaixo da linha); pagamento e estorno ficam de fora', () => {
    const fatura = lerFaturaCartao('f.pdf', faturaSantander({
      vencimento: '2027-01-30',
      fechamento: '2027-01-23',
      total: 29340,
      compras: [
        { data: '2026-11-20', descricao: 'LOJA EXEMPLO', parcela: '02/03', valor: 9800 },
        { data: '2027-01-05', descricao: 'PADARIA EXEMPLO', valor: 4540 },
        { data: '2027-01-06', descricao: 'PAGAMENTO DE FATURA', valor: -50000 },
        { data: '2027-01-07', descricao: 'ESTORNO EXEMPLO', valor: -1000 },
        { data: '2027-01-08', descricao: 'ANUIDADE DIFERENCIADA', valor: 16000 },
      ],
    }));

    expect(fatura).toMatchObject({
      banco: 'Santander', vencimento: '2027-01-30', fechamento: '2027-01-23',
      total_centavos: 29340, soma_compras_centavos: 30340, soma_confere: true, creditos: 2,
    });
    expect(fatura.compras.map((c) => [c.data, c.descricao, c.parcela, c.valor_centavos])).toEqual([
      ['2026-11-20', 'LOJA EXEMPLO', { numero: 2, total: 3 }, 9800],
      ['2027-01-05', 'PADARIA EXEMPLO', null, 4540],
      ['2027-01-08', 'ANUIDADE DIFERENCIADA', null, 16000],
    ]);
  });
});

it('recusa PDF que não é fatura conhecida', () => {
  expect(() => lerFaturaCartao('x.pdf', [{ pagina: 1, x: 1, y: 1, largura: 10, texto: 'Outro banco', larguraPagina: 595 }]))
    .toThrow();
});

it('parcela e categoria sugerida', () => {
  expect(separarParcela('LOJA EXEMPLO 02/10')).toEqual({ descricao: 'LOJA EXEMPLO', parcela: { numero: 2, total: 10 } });
  expect(separarParcela('LOJA 24/7')).toEqual({ descricao: 'LOJA 24/7', parcela: null });
  expect(separarParcela('LOJA 05/03')).toEqual({ descricao: 'LOJA 05/03', parcela: null });
  expect(sugerirCategoriaDaCompra('ANUIDADE DIFERENCIADA')).toMatchObject({ categoria: CATEGORIA_BANCO });
  expect(sugerirCategoriaDaCompra('MERCADO EXEMPLO')).toBeNull();
});
