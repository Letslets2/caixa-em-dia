const { classificar, montarContasAPagar } = require('../../src/servicos/contasAPagarServico');

// Testes de FRONTEIRA: os bugs costumam aparecer exatamente nos limites.
describe('classificar', () => {
  it.each([
    [-1, 'vencida'],
    [0, 'vence_em_breve'], // vence hoje ainda não está vencida
    [7, 'vence_em_breve'], // último dia do prazo de 7 dias
    [8, 'em_dia'],
  ])('%i dias para vencer -> %s', (dias, situacao) => {
    expect(classificar(dias)).toBe(situacao);
  });
});

describe('montarContasAPagar', () => {
  it('calcula os dias a partir da data de hoje recebida (simulando um dia fixo)', () => {
    const contas = [
      { tipo: 'boleto', valor_centavos: 1000, vencimento: '2026-12-31' },
      { tipo: 'fatura', valor_centavos: 2000, vencimento: '2027-01-05' }, // virada de ano
    ];

    const resultado = montarContasAPagar(contas, '2026-12-30');

    expect(resultado.contas.map((c) => c.dias_para_vencer)).toEqual([1, 6]);
    expect(resultado).toMatchObject({ total_centavos: 3000, vencidas: 0, vencem_em_breve: 2 });
  });
});
