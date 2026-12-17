// Leitura do extrato e sugestões que dependem só do texto do histórico.

const {
  lerExtratoSantander, sugerirPeloHistorico, chaveDoHistorico, descricaoDoHistorico,
} = require('../../src/importacao/extratoSantander');
const { CATEGORIA_BANCO } = require('../../src/db');
const { ErroDeValidacao } = require('../../src/erros');
const { gerarXlsx, extratoXlsx } = require('../ajudaXlsx');

const arquivo = (linhas) => Buffer.from([
  'AGENCIA;"0000";CONTA;"000000000"', '', 'ID_CONCILIAÇÃO;Data;Histórico;Documento;Valor (R$);Saldo (R$)', ...linhas,
].join('\r\n'), 'latin1');

describe('lerExtratoSantander', () => {
  it('lê data, histórico e valor com sinal; impressões diferentes mesmo para lançamentos iguais', () => {
    const { periodo, lancamentos } = lerExtratoSantander('e.csv', arquivo([
      '"";"02/12/2026";"Pix Recebido CLIENTE   UM";"";"1.028,00";"-500,00"',
      '"";"01/12/2026";"Tarifa Pix Recebido Qr Checkout";"";"-1,50";"-1.528,00"',
      '"";"01/12/2026";"Tarifa Pix Recebido Qr Checkout";"";"-1,50";"-1.528,00"',
    ]));

    expect(periodo).toEqual({ inicio: '2026-12-01', fim: '2026-12-02' });
    expect(lancamentos[0]).toMatchObject({ data: '2026-12-02', historico: 'Pix Recebido CLIENTE UM', valor_centavos: 102800 });
    expect(lancamentos[1].valor_centavos).toBe(-150);
    expect(new Set(lancamentos.map((l) => l.impressao)).size).toBe(3);
  });

  it('a mesma linha em outro arquivo tem a mesma impressão (é o que evita importar duas vezes)', () => {
    const linha = '"";"01/12/2026";"Pix Recebido CLIENTE UM";"";"28,00";"100,00"';
    const a = lerExtratoSantander('a.csv', arquivo([linha])).lancamentos[0];
    const b = lerExtratoSantander('b.csv', arquivo(['"";"02/12/2026";"Outro";"";"-5,00";"95,00"', linha])).lancamentos[1];

    expect(a.impressao).toBe(b.impressao);
  });

  it('recusa linha que não dá para ler', () => {
    expect(() => lerExtratoSantander('e.csv', arquivo(['"";"ontem";"Pix";"";"1,00";"1,00"']))).toThrow();
  });
});

describe('lerExtratoSantander com o arquivo do Excel (.xlsx)', () => {
  it('lê o extrato do Excel: textos, números com sinal e datas', () => {
    const { periodo, lancamentos } = lerExtratoSantander('e.xlsx', extratoXlsx([
      ['02/12/2026', 'Pix Recebido  CLIENTE UM', '', 102800, 50000],
      ['01/12/2026', 'Tarifa Pix Recebido Qr Checkout', '', -150, -52800],
    ]));

    expect(periodo).toEqual({ inicio: '2026-12-01', fim: '2026-12-02' });
    expect(lancamentos[0]).toMatchObject({ data: '2026-12-02', historico: 'PIX RECEBIDO CLIENTE UM', valor_centavos: 102800 });
    expect(lancamentos[1].valor_centavos).toBe(-150);
  });

  it('o mesmo lançamento tem a mesma impressão no CSV e no Excel (trocar de formato não duplica)', () => {
    const csv = lerExtratoSantander('e.csv', arquivo([
      '"";"01/12/2026";"Pix Recebido Cliente Um";"";"28,00";"1.100,00"',
      '"";"01/12/2026";"Pagamento Cartao De Debito GETNET-MAESTRO";"0000000001";"61,50";"1.161,50"',
    ])).lancamentos;
    const excel = lerExtratoSantander('e.xlsx', extratoXlsx([
      ['01/12/2026', 'PIX RECEBIDO  CLIENTE UM', '', 2800, 110000],
      ['01/12/2026', 'PAGAMENTO CARTAO DE DEBITO  GETNET-MAESTRO', '0000000001', 6150, 116150],
    ])).lancamentos;

    expect(excel.map((l) => l.impressao)).toEqual(csv.map((l) => l.impressao));
  });

  it('aceita números como o Excel guarda, datas como número de série, texto com "&" e sem compressão', () => {
    const planilha = gerarXlsx([
      ['Data', 'Histórico', 'Documento', 'Valor (R$)', 'Saldo (R$)'],
      [{ numero: '46357' }, 'PIX ENVIADO LOJA A & B', '', { numero: '-37.45' }, { numero: '2210.3000000000002' }],
    ], { comprimir: false });

    const [lancamento] = lerExtratoSantander('e.xlsx', planilha).lancamentos;

    expect(lancamento).toMatchObject({ data: '2026-12-01', historico: 'PIX ENVIADO LOJA A & B', valor_centavos: -3745 });
  });

  it('recusa arquivo do Excel quebrado ou sem as colunas do extrato', () => {
    const quebrado = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40)]);
    const outraPlanilha = gerarXlsx([['Nome', 'Telefone'], ['Exemplo', '0000']]);

    const problemas = (bytes) => {
      try { lerExtratoSantander('e.xlsx', bytes); } catch (erro) { return erro instanceof ErroDeValidacao && erro.detalhes.join(' '); }
      return 'aceitou';
    };

    expect(problemas(quebrado)).toMatch(/não foi possível abrir o arquivo do Excel/);
    expect(problemas(outraPlanilha)).toMatch(/não parece o extrato do Santander/);
  });
});

describe('sugerirPeloHistorico', () => {
  it.each([
    ['Pix Recebido CLIENTE UM', 2800, { acao: 'venda' }],
    ['Pix Recebido CLIENTE UM', 50000, { acao: 'venda', alerta: 'valor alto para uma venda: confira' }],
    ['Pagamento Cartao De Credito GETNET-MASTER', 9000, { acao: 'maquininha' }],
    ['Antecipacao Getnet', 7710, { acao: 'maquininha' }],
    ['Rendimento Liquido De Contamax', 1, { acao: 'ignorar', motivo: 'rendimento da conta' }],
    ['Juros Saldo Utiliz Ate Limite PERIODO: 01/11 A 30/11/26', -8420, { acao: 'despesa', tipo: 'trabalho', categoria: CATEGORIA_BANCO, origem: 'regra' }],
    ['Pagamento Darf Em Canais INTERNET SIMPLES NACIONAL', -5275, { acao: 'despesa', tipo: 'trabalho', categoria: 'Taxas e impostos (MEI)', origem: 'regra' }],
    ['Compra Cartao Deb Mc 25/11 MERCADO EXEMPLO', -7340, { acao: 'escolher' }],
  ])('%s (%i)', (historico, valor, esperado) => {
    expect(sugerirPeloHistorico({ historico, valor_centavos: valor })).toEqual(esperado);
  });
});

it('chave e descrição sem datas e números', () => {
  expect(chaveDoHistorico('Compra Cartao Deb Mc 25/11 Mercado Exemplo 12')).toBe('COMPRA CARTAO DEB MC MERCADO EXEMPLO');
  expect(chaveDoHistorico('Compra Cartão Deb Mc 03/12 MERCADO EXEMPLO 7')).toBe('COMPRA CARTAO DEB MC MERCADO EXEMPLO');
  expect(descricaoDoHistorico('Juros Saldo Utiliz Ate Limite PERIODO: 01/11 A 30/11/26')).toBe('Juros Saldo Utiliz Ate Limite');
  expect(descricaoDoHistorico('Debito Emprestimo PARC 003/024 000000000000')).toBe('Debito Emprestimo PARC 003/024');
});
