// Leitura dos relatórios de vendas das maquininhas. Os arquivos em tests/arquivos/vendas/ são
// FICTÍCIOS, no mesmo formato dos relatórios reais (cabeçalhos, codificação, números).

const fs = require('fs');
const path = require('path');
const { decodificar, lerCsv, centavos, dataIso } = require('../../src/importacao/csv');
const { lerRelatorioDeVendas, formaDaVenda } = require('../../src/importacao/vendasMaquininhas');
const { ErroDeValidacao } = require('../../src/erros');

const arquivo = (nome) => fs.readFileSync(path.join(__dirname, '..', 'arquivos', 'vendas', nome));

describe('csv', () => {
  it('converte reais em centavos pelo texto, com milhar, sinal e casas a mais', () => {
    expect(centavos('1.080,57')).toBe(108057);
    expect(centavos('54,000000')).toBe(5400);
    expect(centavos('-1,10')).toBe(-110);
    expect(centavos('-0,485900')).toBe(-49); // arredonda pela terceira casa
    expect(centavos('7')).toBe(700);
    expect(centavos('')).toBe(0);
    expect(centavos('abc')).toBeNull();
  });

  it('converte a data brasileira (com ou sem hora) para AAAA-MM-DD', () => {
    expect(dataIso('30/11/2026 14:48')).toBe('2026-11-30');
    expect(dataIso('01/12/2026')).toBe('2026-12-01');
    expect(dataIso('2026-12-01')).toBeNull();
  });

  it('lê UTF-8 (com BOM) e Latin-1, mantendo os acentos', () => {
    expect(decodificar(Buffer.from('﻿STATUS;AÇÃO', 'utf8'))).toBe('STATUS;AÇÃO');
    expect(decodificar(Buffer.from('STATUS;AÇÃO', 'latin1'))).toBe('STATUS;AÇÃO');
  });

  it('separa os campos por ";" respeitando aspas e deixa os nomes das colunas sem acento', () => {
    const { colunas, linhas } = lerCsv('Razão Social;Valor\r\n"Loja; Centro";10,00\r\n\r\n');

    expect(colunas).toEqual(['RAZAO SOCIAL', 'VALOR']);
    expect(linhas).toEqual([{ 'RAZAO SOCIAL': 'Loja; Centro', VALOR: '10,00' }]);
  });
});

describe('formaDaVenda', () => {
  it.each([
    ['Pix QRcode', 'pix'], ['Debito', 'debito'], ['Debito Pre-pago', 'debito'], ['Débito', 'debito'],
    ['Credito', 'credito'], ['Crédito à Vista', 'credito'], ['Voucher', 'voucher'], ['Boleto', null],
  ])('"%s" vira %s', (texto, forma) => {
    expect(formaDaVenda(texto)).toBe(forma);
  });
});

describe('lerRelatorioDeVendas', () => {
  it('Stone: soma por dia e forma, desconta estorno, calcula a taxa e ignora a venda que falhou', () => {
    const r = lerRelatorioDeVendas('stone.csv', arquivo('stone-vendas.csv'));

    expect(r).toMatchObject({
      relatorio: 'Stone: lista de vendas', maquina: 'stone', periodo: { inicio: '2026-11-28', fim: '2026-11-30' },
      vendas: 5, ignoradas: { 'status "Falha na transacao"': 1 },
    });
    expect(r.dias).toEqual([
      { data: '2026-11-28', forma: 'debito', quantidade: 1, bruto_centavos: 600, taxa_centavos: 7 }, // 10,00 - 4,00 estornado
      { data: '2026-11-29', forma: 'credito', quantidade: 1, bruto_centavos: 10000, taxa_centavos: 300 },
      { data: '2026-11-29', forma: 'debito', quantidade: 1, bruto_centavos: 2000, taxa_centavos: 24 },
      { data: '2026-11-30', forma: 'debito', quantidade: 1, bruto_centavos: 4300, taxa_centavos: 49 }, // pré-pago é débito
      { data: '2026-11-30', forma: 'pix', quantidade: 1, bruto_centavos: 5400, taxa_centavos: 40 },
    ]);
  });

  it('Getnet cartão (Latin-1): débito e crédito com a taxa do relatório, sem as negadas', () => {
    const r = lerRelatorioDeVendas('cartao.csv', arquivo('getnet-cartao.csv'));

    expect(r).toMatchObject({ maquina: 'getnet', formas: ['debito', 'credito'], vendas: 3, ignoradas: { 'status "Negada"': 1 } });
    expect(r.dias).toEqual([
      { data: '2026-11-02', forma: 'debito', quantidade: 2, bruto_centavos: 7600, taxa_centavos: 149 },
      { data: '2026-11-03', forma: 'credito', quantidade: 1, bruto_centavos: 108057, taxa_centavos: 2306 },
    ]);
  });

  it('Getnet Pix: só os pagos, descontando o que foi devolvido', () => {
    const r = lerRelatorioDeVendas('pix.csv', arquivo('getnet-pix.csv'));

    expect(r).toMatchObject({ formas: ['pix'], vendas: 2, ignoradas: { 'status "Qr Code Expirado"': 1 } });
    expect(r.dias).toEqual([{ data: '2026-11-02', forma: 'pix', quantidade: 2, bruto_centavos: 7200, taxa_centavos: 0 }]);
  });

  it('Getnet voucher: vale-refeição separado (o resumo soma no crédito)', () => {
    const r = lerRelatorioDeVendas('voucher.csv', arquivo('getnet-voucher.csv'));

    expect(r.dias).toEqual([{ data: '2026-11-12', forma: 'voucher', quantidade: 2, bruto_centavos: 3300, taxa_centavos: 0 }]);
  });

  it('recusa um arquivo que não é relatório de vendas conhecido', () => {
    expect(() => lerRelatorioDeVendas('planilha.csv', Buffer.from('DATA;VALOR\n01/11/2026;10,00')))
      .toThrow(ErroDeValidacao);
  });

  it('aponta a linha com valor ou forma que não entende, em vez de importar errado', () => {
    const texto = arquivo('stone-vendas.csv').toString('utf8')
      .replace('Pix QRcode', 'Cheque')
      .replace('100,000000;0,000000;100,000000', '100,000000;0,000000;cem reais');

    try {
      lerRelatorioDeVendas('stone.csv', Buffer.from(texto, 'utf8'));
      throw new Error('deveria ter recusado');
    } catch (erro) {
      expect(erro.detalhes).toEqual([
        'stone.csv, linha 2: forma de pagamento desconhecida "Cheque"',
        'stone.csv, linha 4: valor inválido',
      ]);
    }
  });
});
