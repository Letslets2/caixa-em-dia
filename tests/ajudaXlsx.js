// Gera arquivos .xlsx FICTÍCIOS para os testes: um ZIP com a planilha em XML, montado à mão
// (o mesmo formato que o Excel e o banco geram, sem precisar de biblioteca).

const zlib = require('zlib');

// CRC-32 (o ZIP guarda o CRC de cada arquivo).
const TABELA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = TABELA_CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// arquivos: [{ nome, conteudo, comprimir }] -> Buffer do ZIP.
function gerarZip(arquivos) {
  const locais = [];
  const centrais = [];
  let posicao = 0;
  for (const { nome, conteudo, comprimir = true } of arquivos) {
    const dados = Buffer.from(conteudo, 'utf8');
    const gravado = comprimir ? zlib.deflateRawSync(dados) : dados;
    const nomeBytes = Buffer.from(nome, 'utf8');
    const comum = (b, o) => {
      b.writeUInt16LE(20, o); b.writeUInt16LE(0, o + 2); b.writeUInt16LE(comprimir ? 8 : 0, o + 4);
      b.writeUInt32LE(0, o + 6); b.writeUInt32LE(crc32(dados), o + 10);
      b.writeUInt32LE(gravado.length, o + 14); b.writeUInt32LE(dados.length, o + 18);
      b.writeUInt16LE(nomeBytes.length, o + 22); b.writeUInt16LE(0, o + 24);
    };
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    comum(local, 4);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    comum(central, 6);
    central.writeUInt32LE(posicao, 42);
    locais.push(local, nomeBytes, gravado);
    centrais.push(central, nomeBytes);
    posicao += local.length + nomeBytes.length + gravado.length;
  }
  const diretorio = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(arquivos.length, 8);
  fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(diretorio.length, 12);
  fim.writeUInt32LE(posicao, 16);
  return Buffer.concat([...locais, diretorio, fim]);
}

const escapar = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const letra = (i) => String.fromCharCode(65 + i);

// linhas: [[célula, ...]]. Texto vira "texto compartilhado"; { numero: '1234.5' } vira célula numérica
// (o texto do número é gravado como está, para simular o que o Excel guarda, ex.: '2210.3000000000002').
function gerarXlsx(linhas, { comprimir = true } = {}) {
  const textos = [];
  const indiceDoTexto = (t) => {
    if (!textos.includes(t)) textos.push(t);
    return textos.indexOf(t);
  };
  const linhasXml = linhas.map((linha, l) => `<row r="${l + 1}">${linha.map((celula, c) => {
    const ref = `${letra(c)}${l + 1}`;
    if (celula === null || celula === undefined) return '';
    if (typeof celula === 'object') return `<c r="${ref}" s="5"><v>${celula.numero}</v></c>`;
    return `<c r="${ref}" t="s" s="4"><v>${indiceDoTexto(celula)}</v></c>`;
  }).join('')}</row>`).join('');

  const compartilhados = textos.map((t) => `<si><t xml:space="preserve">${escapar(t)}</t></si>`).join('');
  return gerarZip([
    { nome: '[Content_Types].xml', conteudo: '<?xml version="1.0"?><Types/>', comprimir: false },
    { nome: 'xl/workbook.xml', conteudo: '<?xml version="1.0"?><workbook/>', comprimir },
    { nome: 'xl/sharedStrings.xml', conteudo: `<?xml version="1.0"?><sst count="${textos.length}">${compartilhados}</sst>`, comprimir },
    { nome: 'xl/worksheets/sheet1.xml', conteudo: `<?xml version="1.0"?><worksheet><sheetData>${linhasXml}</sheetData></worksheet>`, comprimir },
  ]);
}

// Extrato no layout do Excel do Santander. lancamentos: [[dd/mm/aaaa, histórico, documento, valor, saldo]],
// com valor e saldo em centavos; o histórico vai em MAIÚSCULAS, como o banco manda no Excel.
function extratoXlsx(lancamentos) {
  const numero = (centavos) => ({ numero: String(centavos / 100) });
  return gerarXlsx([
    ['AGENCIA', '0000', 'CONTA', '000000000'],
    ['', '', '', '', ''],
    ['Data', 'Histórico', 'Documento', 'Valor (R$)', 'Saldo (R$)'],
    ...lancamentos.map(([data, historico, documento, valor, saldo]) => [data, historico.toUpperCase(), documento, numero(valor), numero(saldo)]),
  ]);
}

module.exports = { gerarZip, gerarXlsx, extratoXlsx };
