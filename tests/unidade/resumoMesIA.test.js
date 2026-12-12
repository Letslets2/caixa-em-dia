// Resumo do mês explicado: fatos calculados pelo código, conferência do texto da IA e texto padrão.

const { montarFatos, conferirTexto, textoPadrao } = require('../../src/ia/resumoMes');

// Resumos no formato do resumoServico. Sem gastos pessoais, o saldo é igual ao lucro.
const resumo = ({ mes, entradas, trabalho = {}, pessoal = {} }) => {
  const soma = (categorias) => Object.values(categorias).reduce((a, b) => a + b, 0);
  return {
    mes,
    entradas_centavos: entradas,
    saidas_centavos: soma(trabalho) + soma(pessoal),
    saidas_por_tipo: { trabalho: soma(trabalho), pessoal: soma(pessoal) },
    saidas_por_categoria: { trabalho, pessoal },
    lucro_centavos: entradas - soma(trabalho),
    saldo_centavos: entradas - soma(trabalho) - soma(pessoal),
  };
};
const dezembro = resumo({ mes: '2026-12', entradas: 1840000, trabalho: { Alimentos: 607500, Bebidas: 400000, Gás: 207500 } });
const novembro = resumo({ mes: '2026-11', entradas: 1500000, trabalho: { Alimentos: 1000000 } });
const vazio = (mes) => resumo({ mes, entradas: 0 });
// Prejuízo de R$ 2.150,00 no comércio (entrou R$ 10.000,00, saiu R$ 12.150,00).
const prejuizo = resumo({ ...dezembro, entradas: 1000000, trabalho: dezembro.saidas_por_categoria.trabalho });
// Dezembro com R$ 4.000,00 de gastos pessoais: saldo de R$ 2.250,00.
const comPessoal = resumo({ ...dezembro, entradas: 1840000, trabalho: dezembro.saidas_por_categoria.trabalho, pessoal: { Moradia: 400000 } });

describe('montarFatos', () => {
  it('calcula e formata os fatos do mês, com o maior gasto e a comparação', () => {
    const { fatos, permitidos } = montarFatos(dezembro, novembro);

    expect(fatos).toEqual({
      mes: 'dezembro de 2026',
      entrou: 'R$ 18.400,00',
      saiu_com_o_comercio: 'R$ 12.150,00',
      resultado: 'lucro',
      valor_do_resultado: 'R$ 6.250,00',
      periodo: 'mês completo',
      maior_gasto: { categoria: 'Alimentos', valor: 'R$ 6.075,00', porcentagem_das_saidas: '50%' },
      comparacao: { mes_anterior: 'novembro de 2026', resultado_anterior: 'lucro de R$ 5.000,00', este_mes_foi: 'melhor' },
    });
    expect([...permitidos].sort()).toEqual(['12.150,00', '18.400,00', '5.000,00', '50%', '6.075,00', '6.250,00'].sort());
  });

  it('em prejuízo, o valor vai sem sinal e o resultado diz "prejuízo"', () => {
    const { fatos } = montarFatos(prejuizo, null);

    expect(fatos.resultado).toBe('prejuízo');
    expect(fatos.valor_do_resultado).toBe('R$ 2.150,00');
  });

  it('sem comparação quando o mês anterior não tem lançamentos', () => {
    expect(montarFatos(dezembro, vazio('2026-11')).fatos.comparacao).toBeUndefined();
  });

  it('no mês em andamento, não compara com o anterior e marca os números como parciais', () => {
    const { fatos } = montarFatos(dezembro, novembro, { emAndamento: true });

    expect(fatos.comparacao).toBeUndefined();
    expect(fatos.periodo).toBe('parcial');
    expect(textoPadrao(fatos, dezembro)).toMatch(/^Em dezembro de 2026, até agora, o comércio teve R\$ 18\.400,00/);
  });

  it('sem maior gasto quando não houve saídas', () => {
    const soEntradas = resumo({ mes: '2026-12', entradas: 50000 });
    expect(montarFatos(soEntradas, null).fatos.maior_gasto).toBeUndefined();
  });

  it('o lucro é só do comércio; os gastos pessoais e o saldo entram à parte', () => {
    const { fatos, permitidos } = montarFatos(comPessoal, null);

    expect(fatos).toMatchObject({
      valor_do_resultado: 'R$ 6.250,00', gastos_pessoais: 'R$ 4.000,00', saldo_do_mes: 'R$ 2.250,00',
    });
    expect(fatos.maior_gasto.categoria).toBe('Alimentos'); // a Moradia (pessoal) não disputa o maior gasto do comércio
    expect(permitidos.has('2.250,00')).toBe(true);
  });

  it('sem gastos pessoais, não fala deles', () => {
    expect(montarFatos(dezembro, null).fatos.gastos_pessoais).toBeUndefined();
  });
});

describe('conferirTexto', () => {
  const { fatos, permitidos } = montarFatos(dezembro, novembro);

  it('aprova um texto que só usa os valores calculados', () => {
    const texto = 'Em dezembro entrou R$ 18.400,00 e saiu R$ 12.150,00, com lucro de R$ 6.250,00. '
      + 'Alimentos foi o maior gasto, 50% das saídas. Foi melhor que novembro (lucro de R$ 5.000,00).';
    expect(conferirTexto(texto, fatos, permitidos)).toBeNull();
  });

  it('recusa um valor inventado ou calculado pela IA', () => {
    expect(conferirTexto('Sobrou R$ 6.300,00 no mês, um lucro.', fatos, permitidos)).toBe('valor que não confere: 6.300,00');
    expect(conferirTexto('O lucro subiu R$ 1.250,00.', fatos, permitidos)).toBe('valor que não confere: 1.250,00');
  });

  it('recusa uma porcentagem que não foi calculada', () => {
    expect(conferirTexto('Alimentos foi 49% das saídas e o mês deu lucro.', fatos, permitidos)).toBe('porcentagem que não confere: 49%');
  });

  it('recusa texto vazio, que não é texto ou grande demais', () => {
    expect(conferirTexto('  ', fatos, permitidos)).toBe('texto vazio');
    expect(conferirTexto(undefined, fatos, permitidos)).toBe('texto vazio');
    expect(conferirTexto('lucro '.repeat(150), fatos, permitidos)).toBe('texto grande demais');
  });

  it('recusa chamar de parcial um mês completo, e exige isso no mês em andamento', () => {
    expect(conferirTexto('Novembro teve lucro de R$ 6.250,00 até agora.', fatos, permitidos)).toBe('diz que é parcial num mês completo');

    const parcial = montarFatos(dezembro, null, { emAndamento: true });
    expect(conferirTexto('Dezembro tem lucro de R$ 6.250,00.', parcial.fatos, parcial.permitidos)).toBe('não diz que o mês ainda está em andamento');
    expect(conferirTexto('Até agora, dezembro tem lucro de R$ 6.250,00.', parcial.fatos, parcial.permitidos)).toBeNull();
  });

  it('recusa trocar lucro por prejuízo e vice-versa', () => {
    expect(conferirTexto('O mês teve prejuízo de R$ 6.250,00.', fatos, permitidos)).toBe('fala em prejuízo num mês de lucro');

    const ruim = montarFatos(prejuizo, null);
    expect(conferirTexto('O mês fechou com R$ 2.150,00 de lucro.', ruim.fatos, ruim.permitidos)).toBe('não diz que foi prejuízo');
    expect(conferirTexto('O mês fechou com prejuízo de R$ 2.150,00.', ruim.fatos, ruim.permitidos)).toBeNull();
  });
});

describe('textoPadrao', () => {
  it('monta o texto só com os fatos calculados', () => {
    const { fatos } = montarFatos(dezembro, novembro);
    expect(textoPadrao(fatos, dezembro)).toBe(
      'Em dezembro de 2026 o comércio teve R$ 18.400,00 de receitas e R$ 12.150,00 de despesas: lucro de R$ 6.250,00. '
      + 'O maior gasto foi Alimentos, com R$ 6.075,00 (50% das despesas do comércio). '
      + 'O resultado foi melhor que o de novembro de 2026, que teve lucro de R$ 5.000,00.',
    );
  });

  it('o texto padrão sempre passa na própria conferência', () => {
    const casos = [[dezembro, novembro, false], [prejuizo, dezembro, false], [dezembro, null, true], [comPessoal, null, false]];
    for (const [doMes, anterior, emAndamento] of casos) {
      const { fatos, permitidos } = montarFatos(doMes, anterior, { emAndamento });
      expect(conferirTexto(textoPadrao(fatos, doMes), fatos, permitidos)).toBeNull();
    }
  });

  it('com gastos pessoais, diz quanto foram e o saldo do mês', () => {
    const { fatos } = montarFatos(comPessoal, null);
    expect(textoPadrao(fatos, comPessoal)).toContain('Os gastos pessoais foram R$ 4.000,00, e o saldo do mês ficou R$ 2.250,00.');
  });

  it('avisa quando o mês ainda não tem lançamentos', () => {
    const { fatos } = montarFatos(vazio('2026-12'), null);
    expect(textoPadrao(fatos, vazio('2026-12'))).toBe('Ainda não há lançamentos em dezembro de 2026.');
  });
});
