const {
  reaisParaCentavos, centavosParaReais, centavosParaCampo, dataParaBr, mesParaBr, hojeIso,
} = require('../../public/js/formatos');

describe('reaisParaCentavos', () => {
  it.each([
    ['340', 34000],
    ['340,5', 34050],
    ['340,50', 34050],
    ['0,01', 1],
    ['1.234,56', 123456],
    ['1.234.567,89', 123456789],
    ['R$ 12,00', 1200],
    ['  25,90  ', 2590],
    ['340.50', 34050], // teclado de celular só com ponto
    ['1.234', 123400], // ponto com 3 dígitos é milhar
    ['0,29', 29], // em ponto flutuante, 0.29 * 100 = 28.999999999999996
    ['0', 0],
  ])('"%s" -> %i centavos', (texto, esperado) => {
    expect(reaisParaCentavos(texto)).toBe(esperado);
  });

  it.each([
    ['vazio', ''],
    ['texto', 'abc'],
    ['três casas decimais', '12,345'],
    ['negativo', '-10'],
    ['milhar mal formado', '12.34.56'],
    ['duas vírgulas', '1,2,3'],
    ['não é texto', 340],
  ])('recusa %s', (_, texto) => {
    expect(reaisParaCentavos(texto)).toBeNull();
  });
});

describe('centavosParaReais', () => {
  it.each([
    [34050, 'R$ 340,50'],
    [5, 'R$ 0,05'],
    [0, 'R$ 0,00'],
    [123456789, 'R$ 1.234.567,89'],
    [-2000, '-R$ 20,00'],
  ])('%i -> "%s"', (centavos, esperado) => {
    expect(centavosParaReais(centavos)).toBe(esperado);
  });
});

it('centavosParaCampo volta para o formato digitável (e a ida e volta dá o mesmo valor)', () => {
  expect(centavosParaCampo(123456)).toBe('1.234,56');
  expect(reaisParaCentavos(centavosParaCampo(123456))).toBe(123456);
});

it('dataParaBr e mesParaBr mostram no formato brasileiro', () => {
  expect(dataParaBr('2026-12-03')).toBe('03/12/2026');
  expect(mesParaBr('2026-03')).toBe('março de 2026');
});

it('hojeIso usa a data local do aparelho', () => {
  expect(hojeIso(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
});
