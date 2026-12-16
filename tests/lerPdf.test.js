// Leitura de um PDF DE VERDADE (gerado aqui, com dados fictícios) pela pdfjs-dist.
// A biblioteca é um módulo ES: roda num processo Node separado, porque o Jest deste projeto
// usa CommonJS. Confere a parte "PDF -> textos com posição" junto com o leitor da fatura.

const { execFileSync } = require('child_process');
const path = require('path');
const { faturaSantander } = require('./ajudaFatura');

// PDF mínimo: uma página por número de página dos textos, fonte Helvetica, cada texto na sua posição.
function gerarPdf(textos) {
  const paginas = [...new Set(textos.map((t) => t.pagina))].sort();
  const escapar = (s) => s.replace(/([\\()])/g, '\\$1');
  const objetos = [];
  const add = (conteudo) => { objetos.push(conteudo); return objetos.length; };
  const catalogo = add(null);
  const raiz = add(null);
  const fonte = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const filhos = paginas.map((p) => {
    const fluxo = textos.filter((t) => t.pagina === p)
      .map((t) => `BT /F1 8 Tf ${t.x} ${t.y} Td (${escapar(t.texto)}) Tj ET`).join('\n');
    const conteudo = add(`<< /Length ${Buffer.byteLength(fluxo, 'latin1')} >>\nstream\n${fluxo}\nendstream`);
    return add(`<< /Type /Page /Parent ${raiz} 0 R /MediaBox [0 0 595 842] /Contents ${conteudo} 0 R /Resources << /Font << /F1 ${fonte} 0 R >> >> >>`);
  });
  objetos[catalogo - 1] = `<< /Type /Catalog /Pages ${raiz} 0 R >>`;
  objetos[raiz - 1] = `<< /Type /Pages /Kids [${filhos.map((f) => `${f} 0 R`).join(' ')}] /Count ${filhos.length} >>`;

  let pdf = '%PDF-1.4\n';
  const posicoes = objetos.map((obj, i) => {
    const pos = Buffer.byteLength(pdf, 'latin1');
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    return pos;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posicoes.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root ${catalogo} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

it('tira os textos com posição de um PDF e a fatura é lida igual', () => {
  const pdf = gerarPdf(faturaSantander({
    vencimento: '2027-01-30', fechamento: '2027-01-23', total: 14340,
    compras: [
      { data: '2026-11-20', descricao: 'LOJA EXEMPLO', parcela: '02/03', valor: 9800 },
      { data: '2027-01-05', descricao: 'PADARIA EXEMPLO', valor: 4540 },
    ],
  }));
  const raiz = path.join(__dirname, '..').replace(/\\/g, '/');
  const programa = `
    const { extrairTextosDoPdf } = require('${raiz}/src/importacao/pdf');
    const { lerFaturaCartao } = require('${raiz}/src/importacao/faturaCartao');
    const bytes = require('fs').readFileSync(0);
    extrairTextosDoPdf(bytes).then((t) => process.stdout.write(JSON.stringify(lerFaturaCartao('f.pdf', t))));`;

  const fatura = JSON.parse(execFileSync(process.execPath, ['-e', programa], { input: pdf }).toString());

  expect(fatura).toMatchObject({ banco: 'Santander', vencimento: '2027-01-30', total_centavos: 14340, soma_confere: true });
  expect(fatura.compras.map((c) => [c.descricao, c.parcela, c.valor_centavos])).toEqual([
    ['LOJA EXEMPLO', { numero: 2, total: 3 }, 9800],
    ['PADARIA EXEMPLO', null, 4540],
  ]);
});

it('PDF com defeito dá erro de validação, não derruba o servidor', () => {
  const raiz = path.join(__dirname, '..').replace(/\\/g, '/');
  const programa = `
    require('${raiz}/src/importacao/pdf').extrairTextosDoPdf(Buffer.from('%PDF-1.4 quebrado'))
      .then(() => process.stdout.write('ok'), (e) => process.stdout.write(e.constructor.name));`;

  expect(execFileSync(process.execPath, ['-e', programa]).toString()).toBe('ErroDeValidacao');
});
