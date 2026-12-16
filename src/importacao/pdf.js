// pdf.js: tira os textos de um PDF com a POSIÇÃO de cada um (página, x, y, largura).
//
// As faturas dos cartões são PDFs em colunas: lido como texto corrido, o PDF mistura as colunas.
// Com a posição, quem lê a fatura consegue remontar as linhas e separar as colunas.
// Usa a pdfjs-dist (a mesma biblioteca do leitor de PDF do Firefox), só para ler o texto:
// sem executar nada do arquivo (isEvalSupported: false) e sem carregar fontes.

const { ErroDeValidacao } = require('../erros');

let pdfjs; // carregada só na primeira vez (é um módulo ES, por isso o import dinâmico)

async function extrairTextosDoPdf(bytes) {
  pdfjs ??= await import('pdfjs-dist/legacy/build/pdf.mjs');
  let documento;
  try {
    documento = await pdfjs.getDocument({
      data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, verbosity: 0,
    }).promise;
  } catch {
    throw new ErroDeValidacao(['não foi possível abrir o PDF (arquivo com senha ou que não é PDF)']);
  }

  const textos = [];
  for (let numero = 1; numero <= documento.numPages; numero++) {
    const pagina = await documento.getPage(numero);
    const { width: larguraPagina } = pagina.getViewport({ scale: 1 });
    const { items } = await pagina.getTextContent();
    for (const item of items) {
      if (!item.str.trim()) continue;
      textos.push({
        pagina: numero, x: item.transform[4], y: item.transform[5], largura: item.width, texto: item.str, larguraPagina,
      });
    }
  }
  await documento.destroy();
  return textos;
}

module.exports = { extrairTextosDoPdf };
