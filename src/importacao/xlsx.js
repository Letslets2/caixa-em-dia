// xlsx.js: lê a primeira planilha de um arquivo do Excel (.xlsx), sem biblioteca.
//
// Um .xlsx é um ZIP com arquivos XML dentro. Para um extrato basta:
// - xl/sharedStrings.xml: os textos da planilha, guardados uma vez só (as células apontam para eles);
// - xl/worksheets/sheet1.xml: as linhas e células.
// O ZIP é lido pelo "diretório central" (a lista de arquivos no fim do ZIP), e cada arquivo
// é descompactado com o zlib do próprio Node.

const zlib = require('zlib');
const { ErroDeValidacao } = require('../erros');

const ASSINATURA_ZIP = [0x50, 0x4b, 0x03, 0x04]; // "PK\3\4": início de todo arquivo ZIP
const FIM_DO_DIRETORIO = 0x06054b50;
const ENTRADA_DO_DIRETORIO = 0x02014b50;

function ehZip(bytes) {
  return bytes.length > 4 && ASSINATURA_ZIP.every((b, i) => bytes[i] === b);
}

// ZIP -> Map(nome -> Buffer), só com os arquivos que interessam (para não descompactar o resto).
function lerZip(bytes, interessa) {
  // O registro do fim do diretório fica nos últimos bytes (depois dele pode vir um comentário de até 64 KB).
  let fim = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (bytes.readUInt32LE(i) === FIM_DO_DIRETORIO) { fim = i; break; }
  }
  if (fim === -1) throw new Error('ZIP sem diretório central');

  const total = bytes.readUInt16LE(fim + 10);
  let pos = bytes.readUInt32LE(fim + 16);
  const arquivos = new Map();
  for (let n = 0; n < total; n++) {
    if (bytes.readUInt32LE(pos) !== ENTRADA_DO_DIRETORIO) throw new Error('diretório do ZIP inválido');
    const metodo = bytes.readUInt16LE(pos + 10);
    const tamanho = bytes.readUInt32LE(pos + 20);
    const tamNome = bytes.readUInt16LE(pos + 28);
    const tamExtra = bytes.readUInt16LE(pos + 30);
    const tamComentario = bytes.readUInt16LE(pos + 32);
    const local = bytes.readUInt32LE(pos + 42);
    const nome = bytes.toString('utf8', pos + 46, pos + 46 + tamNome);
    pos += 46 + tamNome + tamExtra + tamComentario;
    if (!interessa(nome)) continue;

    // O cabeçalho local repete o nome e pode ter um "extra" de tamanho diferente do diretório.
    const inicio = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const dados = bytes.subarray(inicio, inicio + tamanho);
    if (metodo === 0) arquivos.set(nome, dados);
    else if (metodo === 8) arquivos.set(nome, zlib.inflateRawSync(dados));
    else throw new Error(`compressão ${metodo} não suportada`);
  }
  return arquivos;
}

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function textoDoXml(xml) {
  return xml.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (inteira, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return ENTIDADES[e] ?? inteira;
  });
}

// Texto de um <si> ou <is>: junta todos os <t> (texto com partes em negrito vem em vários <t>).
function juntarTextos(xml) {
  return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => textoDoXml(m[1])).join('');
}

// "C" -> 2 (coluna zero-based a partir das letras da referência "C12").
function indiceDaColuna(letras) {
  let n = 0;
  for (const letra of letras) n = n * 26 + (letra.charCodeAt(0) - 64);
  return n - 1;
}

// Bytes do .xlsx -> linhas da primeira planilha: [[célula, ...], ...], cada célula como texto.
// Números vêm como o Excel guarda ("2345.67", "-0.75"); datas podem vir como texto ou número de série.
function lerPlanilha(nome, bytes) {
  let arquivos;
  try {
    arquivos = lerZip(bytes, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  } catch {
    throw new ErroDeValidacao([`${nome}: não foi possível abrir o arquivo do Excel`]);
  }
  const planilhas = [...arquivos.keys()].filter((n) => n.startsWith('xl/worksheets/')).sort();
  if (planilhas.length === 0) throw new ErroDeValidacao([`${nome}: o arquivo do Excel não tem planilha`]);

  const compartilhados = arquivos.has('xl/sharedStrings.xml')
    ? [...arquivos.get('xl/sharedStrings.xml').toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => juntarTextos(m[1]))
    : [];

  const xml = arquivos.get(planilhas[0]).toString('utf8');
  const linhas = [];
  for (const [, conteudo] of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const linha = [];
    for (const [, ref, atributos, interno = ''] of conteudo.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tipo = /\bt="(\w+)"/.exec(atributos)?.[1];
      const valor = /<v>([\s\S]*?)<\/v>/.exec(interno)?.[1] ?? '';
      let texto;
      if (tipo === 's') texto = compartilhados[Number(valor)] ?? '';
      else if (tipo === 'inlineStr') texto = juntarTextos(interno);
      else texto = textoDoXml(valor);
      linha[indiceDaColuna(ref)] = texto;
    }
    linhas.push(Array.from(linha, (c) => c ?? ''));
  }
  return linhas;
}

// Número do Excel ("2345.67", "-0.75", "2210.3000000000002") -> texto brasileiro ("2345,67"),
// para passar pela mesma conversão em centavos do CSV (sem multiplicar decimal por 100).
function numeroParaTextoBr(valor) {
  const numero = Number(valor);
  if (valor === '' || !Number.isFinite(numero)) return valor;
  return numero.toFixed(2).replace('.', ',');
}

// Data do Excel: texto "16/12/2026" fica como está; número de série (dias desde 30/12/1899) vira dd/mm/aaaa.
function dataDoExcel(valor) {
  if (!/^\d+(\.\d+)?$/.test(valor)) return valor;
  const data = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(valor)) * 86400000);
  const [ano, mes, dia] = data.toISOString().slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

module.exports = { ehZip, lerPlanilha, numeroParaTextoBr, dataDoExcel };
