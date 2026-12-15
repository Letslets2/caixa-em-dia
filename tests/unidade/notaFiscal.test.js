// Leitura da nota fiscal (página da Fazenda salva em HTML) e classificação dos produtos.
// tests/arquivos/notas/nota-mercado.html é FICTÍCIA, no mesmo formato da página real.

const fs = require('fs');
const path = require('path');
const { lerNotaFiscal, textoDoHtml, distribuir, formaDoMeio } = require('../../src/importacao/notaFiscal');
const { classificarItens, categoriaPeloNcm, chaveDaMemoria } = require('../../src/importacao/classificarItens');
const { ErroDeValidacao } = require('../../src/erros');

const NOTA = fs.readFileSync(path.join(__dirname, '..', 'arquivos', 'notas', 'nota-mercado.html'));

describe('lerNotaFiscal', () => {
  const nota = lerNotaFiscal('nota.html', NOTA);

  it('lê a chave, a data, o mercado (razão social), o total e os pagamentos', () => {
    expect(nota).toMatchObject({
      chave: '33261200000000000001650010000012341000000010',
      numero: '1234',
      data_compra: '2026-11-10',
      estabelecimento: 'MERCADO EXEMPLO LTDA',
      total_centavos: 7738,
      forma_sugerida: 'credito', // o maior pagamento foi no Crédito Loja
      pagamentos: [
        { meio: '5 - Crédito Loja', forma: 'credito', valor_centavos: 5000 },
        { meio: '17 - Pagamento Instantâneo (PIX)', forma: 'pix', valor_centavos: 2738 },
      ],
    });
  });

  it('lê cada produto com NCM e código de barras ("SEM GTIN" vira null), sem os campos de imposto', () => {
    expect(nota.itens[1]).toMatchObject({
      numero: 2, descricao: 'ARROZ T1 5KG', bruto_centavos: 2590, desconto_centavos: 100, ncm: '10063021', ean: '7890000000024',
    });
    expect(nota.itens[4]).toMatchObject({ descricao: 'CEBOLA NAC kg', ean: null });
    expect(nota.itens[6].bruto_centavos).toBe(1235); // 12,345 arredonda para cima
  });

  it('desconta o desconto de cada produto e distribui o resto, fechando exatamente com o total', () => {
    expect(nota.itens.map((i) => i.valor_centavos)).toEqual([996, 2484, 248, 848, 434, 1496, 1232]);
    expect(nota.itens.reduce((soma, i) => soma + i.valor_centavos, 0)).toBe(7738);
  });

  it('não lê o CPF do comprador', () => {
    expect(JSON.stringify(nota)).not.toContain('000.000.000-00');
  });

  it('recusa um HTML que não é a página da nota', () => {
    expect(() => lerNotaFiscal('outra.html', Buffer.from('<html><body>Olá</body></html>'))).toThrow(ErroDeValidacao);
  });
});

describe('funções da nota', () => {
  it('textoDoHtml tira as tags e entende entidades, inclusive acentos', () => {
    expect(textoDoHtml('Data de Emiss&atilde;o&nbsp;<b>x</b> &amp; &#231;')).toBe('Data de Emissão x & ç');
  });

  it('distribuir não perde nem cria centavos', () => {
    expect(distribuir([100, 100, 100], -10)).toEqual([96, 97, 97]); // empate: o primeiro leva o centavo
    expect(distribuir([300, 100], 0)).toEqual([300, 100]);
    expect(distribuir([1, 2, 3], 6).reduce((a, b) => a + b, 0)).toBe(12);
  });

  it.each([
    ['1 - Dinheiro', 'dinheiro'], ['3 - Cartão de Crédito', 'credito'], ['04 - Cartão de Débito', 'debito'],
    ['5 - Crédito Loja', 'credito'], ['17 - Pagamento Instantâneo (PIX)', 'pix'], ['10 - Vale Alimentação', null],
  ])('meio "%s" vira %s', (meio, forma) => {
    expect(formaDoMeio(meio)).toBe(forma);
  });
});

describe('classificação', () => {
  it.each([
    ['22021000', 'Bebidas'], ['22011000', 'Bebidas'], ['34022000', 'Limpeza'], ['28289011', 'Limpeza'],
    ['48183000', 'Descartáveis'], ['39241000', 'Descartáveis'], ['02013000', 'Alimentos'], ['19021900', 'Alimentos'],
    ['34011190', null], ['96031000', null], ['', null], // 3401: sabonete costuma ser da casa
  ])('NCM %s -> %s', (ncm, categoria) => {
    expect(categoriaPeloNcm(ncm)).toBe(categoria);
  });

  it('a memória vem antes da regra; sem memória nem regra, fica sem sugestão', () => {
    const itens = lerNotaFiscal('nota.html', NOTA).itens;
    const memoria = new Map([
      ['ean:7890000000062', { tipo: 'pessoal', categoria: 'Mercado da casa' }], // sabão em pó: é da casa
      ['desc:CEBOLA NAC KG', { tipo: 'trabalho', categoria: 'Alimentos' }],
    ]);

    const resultado = classificarItens(itens, memoria).map((i) => [i.descricao, i.tipo, i.categoria, i.origem]);

    expect(resultado).toEqual([
      ['REFRIG COLA 2L', 'trabalho', 'Bebidas', 'ncm'],
      ['ARROZ T1 5KG', 'trabalho', 'Alimentos', 'ncm'],
      ['DETERGENTE 500ML', 'trabalho', 'Limpeza', 'ncm'],
      ['COPO DESCART 200ML C/100', 'trabalho', 'Descartáveis', 'ncm'],
      ['CEBOLA NAC kg', 'trabalho', 'Alimentos', 'memoria'],
      ['VASSOURA PELO', null, null, null],
      ['SABAO EM PO 1KG', 'pessoal', 'Mercado da casa', 'memoria'],
    ]);
  });

  it('a chave da memória é o código de barras ou, sem ele, a descrição padronizada', () => {
    expect(chaveDaMemoria({ ean: '7890000000017', descricao: 'X' })).toBe('ean:7890000000017');
    expect(chaveDaMemoria({ ean: null, descricao: 'Cebola  Nac kg ' })).toBe('desc:CEBOLA NAC KG');
  });
});
