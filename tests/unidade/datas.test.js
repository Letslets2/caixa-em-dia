const { ehDataValida } = require('../../src/utils/datas');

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
