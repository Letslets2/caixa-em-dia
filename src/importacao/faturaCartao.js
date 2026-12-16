// faturaCartao.js: lê a fatura do cartão de crédito (Itaú ou Santander) a partir dos textos do PDF
// com posição (veja pdf.js). Só lê; quem grava é o faturaImportacaoServico.
//
// Passos:
//   1. remontar as linhas: textos com o mesmo y (com folga de 2,5 pontos) são a mesma linha;
//      no Itaú, a página tem duas colunas, então cada metade vira uma linha separada;
//   2. achar o vencimento, o fechamento e os totais pelos rótulos;
//   3. achar as compras: linhas que começam com data e terminam com valor.
// No fim, a soma das compras é conferida com o total que o próprio banco escreve na fatura.

const { centavos } = require('./csv');
const { ErroDeValidacao } = require('../erros');
const { CATEGORIA_BANCO } = require('../db');

const DINHEIRO = /-?\d{1,3}(?:\.\d{3})*,\d{2}/;
const DIVISAO_ITAU = 0.57; // a coluna da direita do Itaú começa em ~59% da largura da página

// Textos -> linhas [{ pagina, coluna, y, texto, partes }], na ordem de leitura.
function montarLinhas(textos, divisao = null) {
  const grupos = new Map();
  for (const t of textos) {
    const coluna = divisao && t.x >= t.larguraPagina * divisao ? 1 : 0;
    const chave = `${t.pagina}|${coluna}`;
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(t);
  }

  const linhas = [];
  for (const [chave, lista] of [...grupos].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))) {
    const [pagina, coluna] = chave.split('|').map(Number);
    const porY = [];
    for (const t of [...lista].sort((a, b) => b.y - a.y)) {
      const atual = porY[porY.length - 1];
      if (atual && Math.abs(atual.y - t.y) <= 2.5) atual.partes.push(t);
      else porY.push({ y: t.y, partes: [t] });
    }
    for (const { y, partes } of porY) {
      partes.sort((a, b) => a.x - b.x);
      // Junta sem espaço os pedaços colados (o PDF quebra palavras com acento: "Emiss" "ã" "o").
      let texto = '';
      partes.forEach((p, i) => {
        const anterior = partes[i - 1];
        const colado = anterior && p.x - (anterior.x + anterior.largura) < 1;
        texto += (i === 0 || colado ? '' : ' ') + p.texto.trim();
      });
      linhas.push({ pagina, coluna, y, texto: texto.replace(/\s+/g, ' ').trim(), partes });
    }
  }
  return linhas;
}

const dataBr = (texto) => {
  const m = /(\d{2})[/-](\d{2})[/-](\d{4})/.exec(texto ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const buscar = (linhas, regex) => {
  for (const l of linhas) {
    const m = regex.exec(l.texto);
    if (m) return m;
  }
  return null;
};
// Parcela no fim da descrição: "LOJA EXEMPLO 02/10" -> { numero: 2, total: 10 }.
function separarParcela(descricao) {
  const m = /\s(\d{2})\/(\d{2})$/.exec(descricao);
  if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2])) return { descricao, parcela: null };
  return { descricao: descricao.slice(0, m.index).trim(), parcela: { numero: Number(m[1]), total: Number(m[2]) } };
}

// Itaú: compras "dd/mm DESCRIÇÃO valor" nas seções "Lançamentos: compras e saques" e
// "produtos e serviços". "Compras parceladas - próximas faturas" são parcelas FUTURAS: ficam de fora.
function lerItau(textos) {
  const linhas = montarLinhas(textos, DIVISAO_ITAU);
  const vencimento = dataBr(buscar(linhas, /Vencimento:\s*(\d{2}\/\d{2}\/\d{4})/)?.[1]);
  const fechamento = dataBr(buscar(linhas, /(?:Emiss[aã]o|Postagem):\s*(\d{2}\/\d{2}\/\d{4})/)?.[1]);
  const total = buscar(linhas, /Total desta fatura\s+(-?[\d.]+,\d{2})/)?.[1];
  const totalCompras = buscar(linhas, /Total dos lan[cç]amentos atuais\s+(-?[\d.]+,\d{2})/)?.[1];
  if (!vencimento) return null;

  const [anoVenc, mesVenc] = vencimento.split('-').map(Number);
  const compras = [];
  let secao = null;
  for (const { texto } of linhas) {
    if (/pr[oó]ximas faturas/i.test(texto)) secao = 'futuras';
    else if (/amentos:\s*(compras|produtos)|amentos internacionais/i.test(texto)) secao = 'compras';
    else if (/Pagamentos efetuados/i.test(texto)) secao = 'pagamentos';
    if (secao !== 'compras') continue;

    const m = /^(\d{2})\/(\d{2})\s+(.+?)\s+(-?\d{1,3}(?:\.\d{3})*,\d{2})$/.exec(texto);
    if (!m) continue;
    const mes = Number(m[2]);
    const ano = mes > mesVenc ? anoVenc - 1 : anoVenc; // compra de dezembro numa fatura de janeiro
    compras.push({ data: `${ano}-${m[2]}-${m[1]}`, ...separarParcela(m[3].trim()), valor_centavos: centavos(m[4]) });
  }
  return { banco: 'Itaú', vencimento, fechamento, total, totalCompras, compras };
}

// Santander: uma coluna; "dd-mm-aaaa DESCRIÇÃO [PARC 02/03] CIDADE valor". A descrição fica
// entre x≈60 e x≈175; a parcela logo depois de "PARC"; o valor em R$ é o último número da linha.
function lerSantander(textos) {
  const linhas = montarLinhas(textos);
  const cabecalho = buscar(linhas, /Data de Vencimento:\s*(\d{2}\/\d{2}\/\d{4}).*Fechamento da Fatura:\s*(\d{2}\/\d{2}\/\d{4})/);
  const vencimento = dataBr(cabecalho?.[1]);
  if (!vencimento) return null;

  // O total fica numa tabela: o rótulo "Total" em cima e o valor logo abaixo, na mesma coluna.
  const rotuloTotal = textos.find((t) => t.texto.trim() === 'Total');
  const valorTotal = rotuloTotal && textos.find((t) => t.pagina === rotuloTotal.pagina
    && t.y < rotuloTotal.y && rotuloTotal.y - t.y < 25 && Math.abs(t.x - rotuloTotal.x) < 15 && DINHEIRO.test(t.texto));

  const compras = [];
  for (const { texto, partes } of linhas) {
    const m = /^(\d{2})-(\d{2})-(\d{4})\s/.exec(texto);
    if (!m) continue;
    const valores = partes.filter((p) => p.x >= p.larguraPagina * 0.72 && DINHEIRO.test(p.texto));
    if (valores.length === 0) continue;
    const descricao = partes.filter((p) => p.x >= p.larguraPagina * 0.09 && p.x < p.larguraPagina * 0.29)
      .map((p) => p.texto.trim()).join(' ').replace(/\s+/g, ' ').trim();
    const parcela = /PARC\s*(\d{2})\/(\d{2})/.exec(texto); // "PARC 02/03" ou, colado, "PARC02/03"
    compras.push({
      data: `${m[3]}-${m[2]}-${m[1]}`,
      descricao: descricao || 'Compra no cartão',
      parcela: parcela ? { numero: Number(parcela[1]), total: Number(parcela[2]) } : null,
      valor_centavos: centavos(DINHEIRO.exec(valores[valores.length - 1].texto)[0]),
    });
  }
  return {
    banco: 'Santander',
    vencimento,
    fechamento: dataBr(cabecalho[2]),
    total: valorTotal ? DINHEIRO.exec(valorTotal.texto)[0] : null,
    totalCompras: buscar(linhas, /\(R\$ \+ US\$\)\s+(-?[\d.]+,\d{2})/)?.[1],
    compras,
  };
}

// Textos do PDF -> fatura. Compras com valor negativo são pagamentos ou estornos: ficam de fora.
function lerFaturaCartao(nome, textos) {
  const tudo = textos.map((t) => t.texto).join(' ');
  const leitor = /Santander/i.test(tudo) ? lerSantander : /Ita[uú]/i.test(tudo) ? lerItau : null;
  const lida = leitor?.(textos);
  if (!lida) {
    throw new ErroDeValidacao([`${nome}: não reconheci a fatura (por enquanto: Itaú e Santander, em PDF)`]);
  }

  const todas = lida.compras.filter((c) => c.valor_centavos !== 0);
  const compras = todas.filter((c) => c.valor_centavos > 0).map((c, indice) => ({ indice, ...c }));
  const soma = compras.reduce((s, c) => s + c.valor_centavos, 0);
  const totalCompras = lida.totalCompras ? centavos(lida.totalCompras) : null;
  // O Itaú soma os estornos no total dos lançamentos; o Santander não. Vale qualquer um dos dois.
  const somaComEstornos = todas.filter((c) => !/PAGAMENTO/i.test(c.descricao)).reduce((s, c) => s + c.valor_centavos, 0);
  if (compras.length === 0) throw new ErroDeValidacao([`${nome}: a fatura não tem compras`]);

  return {
    arquivo: nome,
    banco: lida.banco,
    vencimento: lida.vencimento,
    fechamento: lida.fechamento,
    total_centavos: lida.total ? centavos(lida.total) : soma,
    soma_compras_centavos: soma,
    soma_confere: totalCompras !== null && (totalCompras === soma || totalCompras === somaComEstornos),
    creditos: todas.length - compras.length,
    compras,
  };
}

// Juros, IOF, anuidade e tarifas cobrados na fatura são custo do banco.
function sugerirCategoriaDaCompra(descricao) {
  if (/\b(JUROS|IOF|ANUIDADE|ENCARGO|MULTA|TARIFA)/i.test(descricao)) {
    return { tipo: 'trabalho', categoria: CATEGORIA_BANCO, origem: 'regra' };
  }
  return null;
}

module.exports = { lerFaturaCartao, montarLinhas, separarParcela, sugerirCategoriaDaCompra };
