// notaFiscal.js: lê a página da nota fiscal (NFC-e/NF-e) salva do site da Fazenda (Ctrl + S).
//
// A página que abre pelo QR code do cupom mostra os campos como pares
//   <label>Nome do campo</label><span>valor</span>
// e cada produto numa linha com as classes "fixo-prod-serv-...", seguida dos detalhes
// (código NCM, código de barras, desconto). O leitor procura esses padrões, sem biblioteca.
// Os dados do comprador (CPF, nome) não são lidos.

const { decodificar, centavos } = require('./csv');
const { ErroDeValidacao } = require('../erros');

const ENTIDADES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const ACENTOS = { acute: '́', grave: '̀', circ: '̂', tilde: '̃', uml: '̈', cedil: '̧' };

// HTML -> texto: tira as tags, troca &nbsp; &amp; &#231; ... e junta os espaços.
function textoDoHtml(html) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (original, nome) => {
      if (nome[0] === '#') {
        const codigo = nome[1].toLowerCase() === 'x' ? parseInt(nome.slice(2), 16) : Number(nome.slice(1));
        return String.fromCodePoint(codigo);
      }
      // &atilde; &ccedil; &Eacute; ...: letra + acento.
      const acento = /^([a-z])(acute|grave|circ|tilde|uml|cedil)$/i.exec(nome);
      if (acento) return (acento[1] + ACENTOS[acento[2].toLowerCase()]).normalize('NFC');
      return ENTIDADES[nome.toLowerCase()] ?? original;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

const normalizar = (texto) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// Todos os pares <label>campo</label><span>valor</span> de um trecho, na ordem da página.
function paresDoTrecho(html) {
  const pares = [];
  for (const [, rotulo, valor] of html.matchAll(/<label[^>]*>([\s\S]*?)<\/label>\s*<span[^>]*>([\s\S]*?)<\/span>/gi)) {
    pares.push([normalizar(textoDoHtml(rotulo)), textoDoHtml(valor)]);
  }
  return pares;
}

// Valor do primeiro campo com esse rótulo (sem acento e minúsculo), ou ''.
const campo = (pares, rotulo) => pares.find(([nome]) => nome === rotulo)?.[1] ?? '';

// "14/12/2026 19:16:44-03:00" -> "2026-12-14".
function dataDaEmissao(texto) {
  const partes = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(texto);
  return partes ? `${partes[3]}-${partes[2]}-${partes[1]}` : null;
}

// Código de barras só vale se for numérico (a nota pode trazer "SEM GTIN").
const eanValido = (texto) => (/^\d{8,14}$/.test(texto) ? texto : null);

// Meio de pagamento da nota (tabela da Receita) -> forma de pagamento do sistema.
// "Crédito Loja" é o cartão do próprio mercado: entra como crédito.
const MEIOS = { '01': 'dinheiro', '03': 'credito', '04': 'debito', '05': 'credito', '15': 'boleto', '17': 'pix' };
function formaDoMeio(texto) {
  const codigo = /^(\d{1,2})\s*-/.exec(texto)?.[1]?.padStart(2, '0');
  return MEIOS[codigo] ?? null;
}

// Os produtos: cada um começa numa célula "fixo-prod-serv-numero" com <span> (o cabeçalho
// da tabela usa <label>, então não entra). Os detalhes do produto vêm logo depois, antes do
// primeiro <legend> (que abre os blocos de impostos).
function lerItens(html) {
  const inicio = /<td class="fixo-prod-serv-numero"><span>\s*(\d+)\s*<\/span>/gi;
  const posicoes = [...html.matchAll(inicio)].map((m) => m.index);

  return posicoes.map((posicao, i) => {
    const proximo = posicoes[i + 1] ?? html.length;
    const legenda = html.indexOf('<legend', posicao);
    const trecho = html.slice(posicao, legenda !== -1 && legenda < proximo ? legenda : proximo);
    const celula = (classe) => textoDoHtml(new RegExp(`class="fixo-prod-serv-${classe}"><span>([\\s\\S]*?)</span>`, 'i').exec(trecho)?.[1] ?? '');
    const pares = paresDoTrecho(trecho);

    return {
      numero: Number(celula('numero')),
      descricao: celula('descricao'),
      quantidade: celula('qtd'),
      unidade: celula('uc'),
      bruto_centavos: centavos(celula('vb')),
      desconto_centavos: centavos(campo(pares, 'valor do desconto')),
      ncm: campo(pares, 'codigo ncm').replace(/\D/g, ''),
      ean: eanValido(campo(pares, 'codigo ean comercial')),
    };
  });
}

// Pagamentos: na seção "Formas de Pagamento", cada um é uma linha "toggle box"
// (indicador, meio) seguida dos detalhes, onde o primeiro número é o valor pago.
function lerPagamentos(html) {
  const inicio = html.search(/Formas de Pagamento/i);
  if (inicio === -1) return [];
  const fim = html.indexOf('</fieldset>', inicio);
  const secao = html.slice(inicio, fim === -1 ? undefined : fim);

  return secao.split(/class="toggle box"/i).slice(1).map((trecho) => {
    const spans = [...trecho.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/gi)].map(([, valor]) => textoDoHtml(valor));
    const meio = spans[1] ?? '';
    const valor = spans.slice(2).find((texto) => /^\d[\d.]*,\d+$/.test(texto));
    return { meio, forma: formaDoMeio(meio), valor_centavos: valor ? centavos(valor) : null };
  }).filter((p) => p.meio);
}

// Distribui uma diferença (ex.: desconto no total da nota) entre os valores, proporcionalmente,
// sem perder centavo: arredonda para baixo e dá o que sobrou aos de maior resto.
function distribuir(valores, diferenca) {
  const base = valores.reduce((soma, v) => soma + v, 0);
  if (diferenca === 0 || base === 0) return [...valores];
  const partes = valores.map((v, i) => {
    const exato = (v * diferenca) / base;
    return { i, inteiro: Math.trunc(exato), resto: Math.abs(exato - Math.trunc(exato)) };
  });
  let sobra = diferenca - partes.reduce((soma, p) => soma + p.inteiro, 0);
  const passo = Math.sign(sobra);
  for (const p of [...partes].sort((a, b) => b.resto - a.resto)) {
    if (sobra === 0) break;
    p.inteiro += passo;
    sobra -= passo;
  }
  return valores.map((v, i) => v + partes[i].inteiro);
}

function lerNotaFiscal(nome, bytes) {
  const html = decodificar(bytes);
  const pares = paresDoTrecho(html);
  const chave = campo(pares, 'chave de acesso').replace(/\D/g, '');
  const itens = lerItens(html);

  if (chave.length !== 44 || itens.length === 0) {
    throw new ErroDeValidacao([`${nome}: não parece a página da nota fiscal. Abra a nota pelo QR code e salve com Ctrl + S ("Página da Web, somente HTML").`]);
  }

  const erros = [];
  const total = centavos(campo(pares, 'valor total da nota fiscal'));
  const data = dataDaEmissao(campo(pares, 'data de emissao'));
  if (!Number.isInteger(total) || total <= 0) erros.push(`${nome}: valor total da nota não encontrado`);
  if (!data) erros.push(`${nome}: data de emissão não encontrada`);
  for (const item of itens) {
    if (!item.descricao || !Number.isInteger(item.bruto_centavos) || item.bruto_centavos <= 0
      || !Number.isInteger(item.desconto_centavos)) {
      erros.push(`${nome}: produto ${item.numero} com descrição ou valor inválido`);
    }
  }
  if (erros.length) throw new ErroDeValidacao(erros);

  // Valor de cada produto = valor - desconto do próprio produto. Se a soma ainda não bater com
  // o total pago (desconto no total, arredondamento), a diferença é distribuída entre os produtos.
  const liquidos = itens.map((item) => item.bruto_centavos - item.desconto_centavos);
  const ajustados = distribuir(liquidos, total - liquidos.reduce((soma, v) => soma + v, 0));
  if (ajustados.some((v) => v <= 0)) throw new ErroDeValidacao([`${nome}: descontos maiores que os produtos`]);

  const pagamentos = lerPagamentos(html);
  const maior = [...pagamentos].sort((a, b) => (b.valor_centavos ?? 0) - (a.valor_centavos ?? 0))[0];

  return {
    chave,
    numero: campo(pares, 'numero'),
    data_compra: data,
    // Nome fantasia ("Loja 286") costuma ser só a filial: a razão social diz qual é o mercado.
    estabelecimento: campo(pares, 'nome / razao social') || campo(pares, 'nome fantasia'),
    total_centavos: total,
    pagamentos,
    forma_sugerida: maior?.forma ?? null,
    itens: itens.map((item, i) => ({ ...item, valor_centavos: ajustados[i] })),
  };
}

module.exports = { lerNotaFiscal, textoDoHtml, distribuir, formaDoMeio };
