// Conferência da resposta da IA ao classificar os produtos da nota (sem modelo de verdade).

const { normalizarClassificacao } = require('../../src/ia/classificarProdutos');

describe('normalizarClassificacao', () => {
  it('aceita sugestões válidas e deixa a categoria decidir o tipo quando só existe num', () => {
    const dados = { produtos: [
      { numero: 6, uso: 'trabalho', categoria: 'Limpeza' },
      { numero: 7, uso: 'trabalho', categoria: 'Mercado da casa' }, // a categoria é da casa: vira pessoal
      { numero: 8, uso: 'pessoal', categoria: 'Outros' }, // "Outros" existe nos dois: vale o uso dito
    ] };

    expect(normalizarClassificacao(dados, [6, 7, 8])).toEqual([
      { numero: 6, tipo: 'trabalho', categoria: 'Limpeza' },
      { numero: 7, tipo: 'pessoal', categoria: 'Mercado da casa' },
      { numero: 8, tipo: 'pessoal', categoria: 'Outros' },
    ]);
  });

  it('descarta produto que não foi pedido, repetido ou com categoria inventada', () => {
    const dados = { produtos: [
      { numero: 99, uso: 'trabalho', categoria: 'Bebidas' },
      { numero: 1, uso: 'trabalho', categoria: 'Bebidas' },
      { numero: 1, uso: 'trabalho', categoria: 'Alimentos' },
      { numero: 2, uso: 'trabalho', categoria: 'Ferramentas' },
    ] };

    expect(normalizarClassificacao(dados, [1, 2])).toEqual([{ numero: 1, tipo: 'trabalho', categoria: 'Bebidas' }]);
  });

  it('aguenta resposta quebrada', () => {
    expect(normalizarClassificacao(null, [1])).toEqual([]);
    expect(normalizarClassificacao({ produtos: 'x' }, [1])).toEqual([]);
  });
});
