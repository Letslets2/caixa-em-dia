// TESTES DE UNIDADE: testam uma função sozinha, sem banco e sem HTTP.
// validarDespesa recebe os dados e devolve a lista de problemas (vazia = tudo certo).

const { validarDespesa } = require('../../src/servicos/despesasServico');

// Uma despesa válida, usada como base: cada teste muda só um campo para "quebrar".
const valida = {
  descricao: 'Refrigerante',
  estabelecimento: 'Mercado Exemplo',
  valor_centavos: 34050,
  data_compra: '2026-12-01',
  forma_pagamento: 'credito',
  cartao: 'Cartão 1',
  itens: [{ tipo: 'trabalho', categoria: 'Bebidas', valor_centavos: 34050 }],
};
const item = (tipo, categoria, valor_centavos) => ({ tipo, categoria, valor_centavos });

describe('validarDespesa', () => {
  it('aceita uma despesa válida', () => {
    expect(validarDespesa(valida)).toEqual([]);
  });

  it('aceita uma despesa sem data_compra (o serviço usa a data de hoje)', () => {
    const { data_compra, ...semData } = valida;
    expect(validarDespesa(semData)).toEqual([]);
  });

  it('exige descricao e estabelecimento', () => {
    const erros = validarDespesa({ ...valida, descricao: undefined, estabelecimento: '' });
    expect(erros).toContain('descricao é obrigatório');
    expect(erros).toContain('estabelecimento é obrigatório');
  });

  it('não aceita texto só com espaços', () => {
    expect(validarDespesa({ ...valida, descricao: '   ' })).toContain('descricao é obrigatório');
  });

  it('limita textos a 200 caracteres', () => {
    const erros = validarDespesa({ ...valida, descricao: 'a'.repeat(201) });
    expect(erros).toContain('descricao deve ter no máximo 200 caracteres');
  });

  it('recusa categoria fora da lista e tipo desconhecido', () => {
    expect(validarDespesa({ ...valida, itens: [item('trabalho', 'Roupas', 34050)] })[0])
      .toMatch(/^item 1: categoria de trabalho deve ser uma destas/);
    expect(validarDespesa({ ...valida, itens: [item('casa', 'Moradia', 34050)] }))
      .toContain('item 1: tipo deve ser "trabalho" ou "pessoal"');
  });

  it('aceita "Outros" nos dois tipos na mesma despesa', () => {
    const itens = [item('trabalho', 'Outros', 30000), item('pessoal', 'Outros', 4050)];
    expect(validarDespesa({ ...valida, itens })).toEqual([]);
  });

  it('exige pelo menos um item', () => {
    expect(validarDespesa({ ...valida, itens: [] })).toContain('itens deve ter pelo menos um item');
    expect(validarDespesa({ ...valida, itens: undefined })).toContain('itens deve ter pelo menos um item');
  });

  it('recusa a mesma categoria repetida (junta num item só)', () => {
    const itens = [item('trabalho', 'Bebidas', 30000), item('trabalho', 'Bebidas', 4050)];
    expect(validarDespesa({ ...valida, itens })[0]).toMatch(/^item 2: Bebidas \(trabalho\) aparece mais de uma vez/);
  });

  it('exige que a soma dos itens seja igual ao total', () => {
    const itens = [item('trabalho', 'Bebidas', 30000), item('pessoal', 'Mercado da casa', 4000)];
    expect(validarDespesa({ ...valida, itens }))
      .toEqual(['a soma dos itens (34000) deve ser igual ao valor_centavos da despesa (34050)']);
  });

  it('recusa item com valor inválido', () => {
    expect(validarDespesa({ ...valida, itens: [item('trabalho', 'Bebidas', 0)] }))
      .toContain('item 1: valor_centavos deve ser um número inteiro maior que zero');
  });

  it.each([
    ['zero', 0],
    ['negativo', -500],
    ['decimal', 340.5],
    ['texto', '34050'],
  ])('recusa valor_centavos %s', (_, valor) => {
    expect(validarDespesa({ ...valida, valor_centavos: valor }))
      .toContain('valor_centavos deve ser um número inteiro maior que zero');
  });

  it('recusa data no formato brasileiro e data que não existe', () => {
    const mensagem = 'data_compra deve ser uma data válida no formato AAAA-MM-DD';
    expect(validarDespesa({ ...valida, data_compra: '01/12/2026' })).toContain(mensagem);
    expect(validarDespesa({ ...valida, data_compra: '2026-02-30' })).toContain(mensagem);
  });

  it('recusa data_compra no futuro', () => {
    expect(validarDespesa({ ...valida, data_compra: '2999-01-01' }))
      .toContain('data_compra não pode ser no futuro');
  });

  it('exige o nome do cartão quando a forma de pagamento é crédito', () => {
    expect(validarDespesa({ ...valida, cartao: undefined }))
      .toContain('cartao é obrigatório quando a forma de pagamento é crédito');
  });

  it('não exige o nome do cartão no débito', () => {
    expect(validarDespesa({ ...valida, forma_pagamento: 'debito', cartao: undefined })).toEqual([]);
  });

  it('exige vencimento quando a forma de pagamento é boleto', () => {
    expect(validarDespesa({ ...valida, forma_pagamento: 'boleto', cartao: undefined }))
      .toContain('vencimento é obrigatório para boleto, no formato AAAA-MM-DD');
  });

  it('devolve todos os problemas de uma vez', () => {
    expect(validarDespesa({}).length).toBeGreaterThanOrEqual(5);
  });
});
