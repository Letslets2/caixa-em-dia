// ajudaFatura.js: monta faturas FICTÍCIAS no layout de cada banco, como a pdf.js devolveria
// (textos com página, x, y). Assim os testes não dependem de PDFs reais.

const br = (iso) => iso.split('-').reverse().join('/');
const dm = (iso) => br(iso).slice(0, 5);
const reais = (c) => {
  const [int, dec] = (Math.abs(c) / 100).toFixed(2).split('.');
  return `${c < 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
};
const texto = (pagina, x, y, t) => ({ pagina, x, y, largura: t.length * 4.6, texto: t, larguraPagina: 595 });

// Itaú: página 1 com vencimento e totais; página 2 com duas colunas de lançamentos.
// compras: [{ data, descricao, valor }]; futuras: parcelas das próximas faturas (não entram).
function faturaItau({ vencimento, fechamento, compras, pagamento = 90000, futuras = [], total }) {
  const soma = compras.reduce((s, c) => s + c.valor, 0);
  const t = [
    texto(1, 45, 800, 'Itaú Cartões'),
    texto(1, 238, 676, `Postagem: ${br(fechamento)}`),
    texto(1, 233, 668, `Vencimento: ${br(vencimento)}`),
    texto(1, 365, 667, 'Total desta fatura'), texto(1, 529, 667, reais(total ?? soma)),
    texto(2, 133, 719, 'Pagamentos efetuados'),
    texto(2, 133, 699, dm(vencimento)), texto(2, 161, 699, 'PAGAMENTO PIX'), texto(2, 300, 699, reais(-pagamento)),
    texto(2, 133, 680, 'Lan'), texto(2, 146.8, 680, 'çamentos: compras e saques'),
  ];
  // Metade das compras na coluna da esquerda, o resto na da direita (como no PDF do banco).
  const meio = Math.ceil(compras.length / 2);
  compras.forEach((c, i) => {
    const direita = i >= meio;
    const y = 660 - (direita ? i - meio : i) * 18;
    const x = direita ? 351 : 133;
    t.push(texto(2, x, y, dm(c.data)), texto(2, x + 28, y, c.descricao), texto(2, x + (direita ? 178 : 178), y, reais(c.valor)));
  });
  const fim = 660 - meio * 18;
  t.push(texto(2, 351, fim - 20, 'Total dos lançamentos atuais'), texto(2, 519, fim - 20, reais(soma)));
  t.push(texto(2, 351, fim - 40, 'Compras parceladas - próximas faturas'));
  futuras.forEach((c, i) => t.push(
    texto(2, 351, fim - 60 - i * 18, dm(c.data)), texto(2, 379, fim - 60 - i * 18, c.descricao), texto(2, 529, fim - 60 - i * 18, reais(c.valor)),
  ));
  return t;
}

// Santander: uma coluna; "dd-mm-aaaa DESCRIÇÃO [PARC nn/nn] CIDADE valor"; total numa tabela.
// compras: [{ data, descricao, valor, parcela: '02/03' }] (valor negativo = pagamento ou estorno).
function faturaSantander({ vencimento, fechamento, compras, total }) {
  const positivas = compras.filter((c) => c.valor > 0).reduce((s, c) => s + c.valor, 0);
  const t = [
    texto(1, 20, 800, 'Santander'),
    texto(1, 271, 691, 'Data de Vencimento:'), texto(1, 351, 689, br(vencimento)),
    texto(1, 421, 691, 'Data do Fechamento da Fatura:'), texto(1, 530, 690, br(fechamento)),
    texto(1, 389, 670, 'Total'), texto(1, 384, 655, reais(total)),
  ];
  compras.forEach((c, i) => {
    const y = 525 - i * 11;
    t.push(texto(3, 18, y, br(c.data).replace(/\//g, '-')), texto(3, 66, y, c.descricao));
    if (c.parcela) t.push(texto(3, 178, y, 'PARC'), texto(3, 201, y, `${c.parcela} CIDADE\\`));
    else t.push(texto(3, 220, y, 'CIDADE EXEMPLO\\'));
    t.push(texto(3, 489, y - (i % 2), reais(c.valor))); // às vezes o valor fica 1 ponto abaixo
  });
  t.push(texto(3, 18, 116, 'Total de compras desta fatura (R$ + US$)'), texto(3, 480, 116, reais(positivas)));
  return t;
}

// "Arquivo" para a API com o leitor de PDF trocado: começa com %PDF- e traz os textos em JSON.
const arquivoFalso = (textos, nome = 'fatura-exemplo.pdf') => ({
  nome, conteudo_base64: Buffer.from(`%PDF-${JSON.stringify(textos)}`).toString('base64'),
});
const lerPdfFalso = async (bytes) => JSON.parse(bytes.subarray(5).toString());

module.exports = { faturaItau, faturaSantander, arquivoFalso, lerPdfFalso, reais };
