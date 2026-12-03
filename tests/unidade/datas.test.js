const { ehDataValida, diasEntre, somarDias } = require('../../src/utils/datas');

describe('ehDataValida', () => {
  it.each(['2026-12-01', '2028-02-29'])('aceita %s', (data) => {
    expect(ehDataValida(data)).toBe(true);
  });

  it.each([
    ['dia que não existe', '2026-02-30'],
    ['29/02 em ano não bissexto', '2026-02-29'],
    ['mês 13', '2026-13-01'],
    ['formato brasileiro', '01/12/2026'],
    ['texto vazio', ''],
    ['não é texto', 20261201],
  ])('recusa %s', (_, data) => {
    expect(ehDataValida(data)).toBe(false);
  });
});

describe('diasEntre', () => {
  it.each([
    ['2026-12-02', '2026-12-05', 3],
    ['2026-12-02', '2026-11-30', -2],
    ['2026-12-02', '2026-12-02', 0],
    ['2026-12-30', '2027-01-02', 3], // virada de ano
    ['2028-02-28', '2028-03-01', 2], // 2028 é bissexto: tem 29 de fevereiro
  ])('de %s até %s = %i dias', (de, ate, esperado) => {
    expect(diasEntre(de, ate)).toBe(esperado);
  });
});

describe('somarDias', () => {
  it.each([
    ['2026-12-30', 3, '2027-01-02'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2026-01-31', 1, '2026-02-01'],
  ])('%s + %i dias = %s', (data, dias, esperado) => {
    expect(somarDias(data, dias)).toBe(esperado);
  });
});
