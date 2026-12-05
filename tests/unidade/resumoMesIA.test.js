// Resumo do mês explicado: fatos calculados pelo código, conferência do texto da IA e texto padrão.

const { montarFatos, conferirTexto, textoPadrao } = require('../../src/ia/resumoMes');

const dezembro = {
  mes: '2026-12',
  entradas_centavos: 1840000,
  saidas_centavos: 1215000,
  saidas_por_categoria: { Alimentos: 607500, Bebidas: 400000, Gás: 207500 },
  lucro_centavos: 625000,
};
const novembro = {
  mes: '2026-11', entradas_centavos: 1500000, saidas_centavos: 1000000, saidas_por_categoria: { Alimentos: 1000000 }, lucro_centavos: 500000,
};
const vazio = (mes) => ({ mes, entradas_centavos: 0, saidas_centavos: 0, saidas_por_categoria: {}, lucro_centavos: 0 });

describe('montarFatos', () => {
  it('calcula e formata os fatos do mês, com o maior gasto e a comparação', () => {
    const { fatos, permitidos } = montarFatos(dezembro, novembro);

    expect(fatos).toEqual({
      mes: 'dezembro de 2026',
      entrou: 'R$ 18.400,00',
      saiu: 'R$ 12.150,00',
      resultado: 'lucro',
      valor_do_resultado: 'R$ 6.250,00',
      periodo: 'mês completo',
      maior_gasto: { categoria: 'Alimentos', valor: 'R$ 6.075,00', porcentagem_das_saidas: '50%' },
      comparacao: { mes_anterior: 'novembro de 2026', resultado_anterior: 'lucro de R$ 5.000,00', este_mes_foi: 'melhor' },
    });
    expect([...permitidos].sort()).toEqual(['12.150,00', '18.400,00', '5.000,00', '50%', '6.075,00', '6.250,00'].sort());
  });

  it('em prejuízo, o valor vai sem sinal e o resultado diz "prejuízo"', () => {
    const { fatos } = montarFatos({ ...dezembro, entradas_centavos: 1000000, lucro_centavos: -215000 }, null);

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
    expect(textoPadrao(fatos, dezembro)).toMatch(/^Em dezembro de 2026, até agora, entrou R\$ 18\.400,00/);
  });

  it('sem maior gasto quando não houve saídas', () => {
    const soEntradas = { ...vazio('2026-12'), entradas_centavos: 50000, lucro_centavos: 50000 };
    expect(montarFatos(soEntradas, null).fatos.maior_gasto).toBeUndefined();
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

    const prejuizo = montarFatos({ ...dezembro, entradas_centavos: 1000000, lucro_centavos: -215000 }, null);
    expect(conferirTexto('O mês fechou com R$ 2.150,00 de lucro.', prejuizo.fatos, prejuizo.permitidos)).toBe('não diz que foi prejuízo');
    expect(conferirTexto('O mês fechou com prejuízo de R$ 2.150,00.', prejuizo.fatos, prejuizo.permitidos)).toBeNull();
  });
});

describe('textoPadrao', () => {
  it('monta o texto só com os fatos calculados', () => {
    const { fatos } = montarFatos(dezembro, novembro);
    expect(textoPadrao(fatos, dezembro)).toBe(
      'Em dezembro de 2026 entrou R$ 18.400,00 e saiu R$ 12.150,00: lucro de R$ 6.250,00. '
      + 'O maior gasto foi Alimentos, com R$ 6.075,00 (50% das saídas). '
      + 'O resultado foi melhor que o de novembro de 2026, que teve lucro de R$ 5.000,00.',
    );
  });

  it('o texto padrão sempre passa na própria conferência', () => {
    const prejuizo = { ...dezembro, entradas_centavos: 1000000, lucro_centavos: -215000 };
    for (const [resumo, anterior, emAndamento] of [[dezembro, novembro, false], [prejuizo, dezembro, false], [dezembro, null, true]]) {
      const { fatos, permitidos } = montarFatos(resumo, anterior, { emAndamento });
      expect(conferirTexto(textoPadrao(fatos, resumo), fatos, permitidos)).toBeNull();
    }
  });

  it('avisa quando o mês ainda não tem lançamentos', () => {
    const { fatos } = montarFatos(vazio('2026-12'), null);
    expect(textoPadrao(fatos, vazio('2026-12'))).toBe('Ainda não há lançamentos em dezembro de 2026.');
  });
});
