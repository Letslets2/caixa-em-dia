// Regras das contas fixas que não dependem do banco: datas e quais contas do mês criar.

const {
  contasParaCriar, vencimentoNoMes, primeiroMes, validarContaFixa,
} = require('../../src/servicos/contasFixasServico');

describe('vencimentoNoMes', () => {
  it.each([
    ['2026-12', 5, '2026-12-05'],
    ['2027-02', 30, '2027-02-28'], // fevereiro não tem dia 30: usa o último dia
    ['2028-02', 31, '2028-02-29'], // ano bissexto
    ['2026-11', 31, '2026-11-30'],
  ])('%s, dia %i -> %s', (mes, dia, esperado) => {
    expect(vencimentoNoMes(mes, dia)).toBe(esperado);
  });
});

describe('primeiroMes', () => {
  it('se o dia deste mês já passou, começa no mês seguinte (a deste mês já deve ter sido paga)', () => {
    expect(primeiroMes(5, '2026-12-15')).toBe('2027-01');
    expect(primeiroMes(15, '2026-12-15')).toBe('2026-12'); // vence hoje: ainda conta
    expect(primeiroMes(30, '2026-12-15')).toBe('2026-12');
    expect(primeiroMes(null, '2026-12-15')).toBe('2026-12'); // sem dia certo
  });
});

describe('contasParaCriar', () => {
  const molde = (dados) => ({ id: 1, valor_centavos: null, inicio_mes: '2026-12', ...dados });

  it('cria a do mês atual e a do mês seguinte só quando faltam até 7 dias', () => {
    const fixas = [molde({ id: 1, dia_vencimento: 5 }), molde({ id: 2, dia_vencimento: 20 })];

    // Dia 27: o dia 5 de janeiro está a 9 dias, então ainda não aparece.
    expect(contasParaCriar(fixas, '2026-12-27').map((r) => r.vencimento)).toEqual(['2026-12-05', '2026-12-20']);
    // Dia 29: faltam 7 dias, então a de janeiro já aparece.
    expect(contasParaCriar(fixas, '2026-12-29').map((r) => r.vencimento))
      .toEqual(['2026-12-05', '2027-01-05', '2026-12-20']);
  });

  it('cria os meses que ficaram para trás (aparecem como vencidas) e nada antes do primeiro mês', () => {
    const registros = contasParaCriar([molde({ dia_vencimento: 10, inicio_mes: '2026-10' })], '2026-12-15');

    expect(registros.map((r) => r.mes)).toEqual(['2026-10', '2026-11', '2026-12']);
  });

  it('conta sem dia certo: só a do mês atual, sem vencimento; o valor fixo já vem preenchido', () => {
    expect(contasParaCriar([molde({ dia_vencimento: null, valor_centavos: 9990 })], '2026-12-28')).toEqual([
      { conta_fixa_id: 1, mes: '2026-12', vencimento: null, valor_centavos: 9990 },
    ]);
  });
});

describe('validarContaFixa', () => {
  it('aceita fatura sem categoria e conta com categoria', () => {
    expect(validarContaFixa({ nome: 'Cartão Itaú', forma: 'fatura', dia_vencimento: 5 })).toEqual([]);
    expect(validarContaFixa({
      nome: 'Plano de saúde', forma: 'boleto', dia_vencimento: 10, tipo: 'pessoal', categoria: 'Farmácia e saúde',
    })).toEqual([]);
  });

  it('recusa dia, valor e categoria errados', () => {
    const erros = validarContaFixa({
      nome: ' ', forma: 'pix', dia_vencimento: 32, valor_centavos: 0, tipo: 'trabalho', categoria: 'Moradia',
    });

    expect(erros).toHaveLength(5);
  });
});
