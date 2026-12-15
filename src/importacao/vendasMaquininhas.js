// vendasMaquininhas.js: entende os relatórios de VENDAS da Stone e da Getnet.
//
// Cada leitor sabe reconhecer o seu arquivo pelo cabeçalho (os nomes das colunas) e transformar
// cada linha numa venda padronizada: { data, forma, bruto_centavos, taxa_centavos }.
// Só contam as vendas aprovadas/pagas; estornos e devoluções já vêm descontados.
// Os dados pessoais que vêm nos relatórios (CPF, nome, número do cartão) são ignorados:
// nada disso é lido nem guardado.

const { decodificar, lerCsv, centavos, dataIso } = require('./csv');
const { ErroDeValidacao } = require('../erros');

const semAcento = (texto) => String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// "Debito Pre-pago" -> debito, "Pix QRcode" -> pix, "Crédito à Vista" -> credito. Desconhecida -> null.
function formaDaVenda(texto) {
  const t = semAcento(texto);
  if (t.startsWith('pix')) return 'pix';
  if (t.startsWith('debito')) return 'debito';
  if (t.startsWith('credito')) return 'credito';
  if (/voucher|refeicao|alimentacao/.test(t)) return 'voucher';
  return null;
}

const tem = (colunas, ...nomes) => nomes.every((nome) => colunas.includes(nome));

// Cada leitor devolve, para uma linha, a venda ou o motivo de ter sido ignorada.
const LEITORES = [
  {
    id: 'stone',
    nome: 'Stone: lista de vendas',
    maquina: 'stone',
    formas: ['debito', 'credito', 'pix', 'voucher'],
    reconhece: (c) => tem(c, 'VALOR BRUTO ATUALIZADO', 'FORMA DE PAGAMENTO', 'ULTIMO STATUS'),
    dataDaLinha: (l) => dataIso(l['DATA DE CAPTURA']) ?? dataIso(l['DATA DA AUTORIZACAO']),
    ler(l) {
      if (semAcento(l['ULTIMO STATUS']) !== 'aprovada') return { ignorada: `status "${l['ULTIMO STATUS']}"` };
      const bruto = centavos(l['VALOR BRUTO ATUALIZADO']); // já sem o valor estornado
      const liquido = centavos(l['VALOR LIQUIDO']);
      if (bruto === 0) return { ignorada: 'estornada' };
      // A Stone não tem coluna de taxa: a taxa é o que a máquina descontou (bruto - líquido).
      return { forma: formaDaVenda(l['FORMA DE PAGAMENTO']), bruto, taxa: bruto - liquido, textoForma: l['FORMA DE PAGAMENTO'] };
    },
  },
  {
    id: 'getnet_cartao',
    nome: 'Getnet: vendas no cartão',
    maquina: 'getnet',
    formas: ['debito', 'credito'],
    reconhece: (c) => tem(c, 'DATA/HORA DA VENDA', 'MODALIDADE', 'STATUS DA TRANSACAO', 'VALOR BRUTO', 'VALOR TAXA'),
    dataDaLinha: (l) => dataIso(l['DATA/HORA DA VENDA']),
    ler(l) {
      if (semAcento(l['STATUS DA TRANSACAO']) !== 'aprovada') return { ignorada: `status "${l['STATUS DA TRANSACAO']}"` };
      const taxa = centavos(l['VALOR TAXA']);
      return {
        forma: formaDaVenda(l.MODALIDADE), bruto: centavos(l['VALOR BRUTO']), taxa: taxa === null ? null : Math.abs(taxa), textoForma: l.MODALIDADE,
      };
    },
  },
  {
    id: 'getnet_pix',
    nome: 'Getnet: vendas no Pix',
    maquina: 'getnet',
    formas: ['pix'],
    reconhece: (c) => tem(c, 'DATA/HORA DA VENDA', 'ID DA TRANSACAO (E2EID)', 'VALOR DA VENDA', 'STATUS'),
    dataDaLinha: (l) => dataIso(l['DATA/HORA DA VENDA']),
    ler(l) {
      if (semAcento(l.STATUS) !== 'paga') return { ignorada: `status "${l.STATUS}"` };
      const venda = centavos(l['VALOR DA VENDA']);
      const devolvido = centavos(l['VALOR TOTAL DEVOLVIDO']);
      if (venda === null || devolvido === null) return { forma: 'pix', bruto: null };
      if (venda - devolvido <= 0) return { ignorada: 'devolvida' };
      const taxa = centavos(l['VALOR TAXA']);
      return { forma: 'pix', bruto: venda - devolvido, taxa: taxa === null ? null : Math.abs(taxa) };
    },
  },
  {
    id: 'getnet_voucher',
    nome: 'Getnet: vendas no voucher',
    maquina: 'getnet',
    formas: ['voucher'],
    reconhece: (c) => tem(c, 'DATA/HORA DA VENDA', 'MODALIDADE', 'VALOR DA VENDA', 'STATUS') && !c.includes('VALOR TAXA'),
    dataDaLinha: (l) => dataIso(l['DATA/HORA DA VENDA']),
    ler(l) {
      if (semAcento(l.STATUS) !== 'aprovada') return { ignorada: `status "${l.STATUS}"` };
      return { forma: 'voucher', bruto: centavos(l['VALOR DA VENDA']), taxa: 0 }; // o relatório não traz a taxa
    },
  },
];

// Lê um arquivo e devolve o resumo dele, com as vendas já somadas por dia e forma.
// nome: o nome do arquivo (só para as mensagens). bytes: o conteúdo (Buffer ou Uint8Array).
function lerRelatorioDeVendas(nome, bytes) {
  const { colunas, linhas } = lerCsv(decodificar(bytes));
  const leitor = LEITORES.find((l) => l.reconhece(colunas));
  if (!leitor) {
    throw new ErroDeValidacao([`${nome}: não é um relatório de vendas conhecido (Stone: lista de vendas; Getnet: extrato detalhado de cartão, Pix ou voucher)`]);
  }

  const erros = [];
  const ignoradas = {};
  const porDia = new Map(); // "data|forma" -> soma
  const datas = [];

  linhas.forEach((linha, i) => {
    const numero = i + 2; // +1 do cabeçalho, +1 porque a planilha começa no 1
    const data = leitor.dataDaLinha(linha);
    if (!data) { erros.push(`${nome}, linha ${numero}: data da venda inválida`); return; }
    datas.push(data);

    const venda = leitor.ler(linha);
    if (venda.ignorada) {
      ignoradas[venda.ignorada] = (ignoradas[venda.ignorada] ?? 0) + 1;
      return;
    }
    if (!venda.forma) { erros.push(`${nome}, linha ${numero}: forma de pagamento desconhecida "${venda.textoForma}"`); return; }
    if (!Number.isInteger(venda.bruto) || venda.bruto <= 0 || !Number.isInteger(venda.taxa)) {
      erros.push(`${nome}, linha ${numero}: valor inválido`);
      return;
    }

    const chave = `${data}|${venda.forma}`;
    const soma = porDia.get(chave) ?? { data, forma: venda.forma, quantidade: 0, bruto_centavos: 0, taxa_centavos: 0 };
    soma.quantidade += 1;
    soma.bruto_centavos += venda.bruto;
    soma.taxa_centavos += Math.max(venda.taxa, 0);
    porDia.set(chave, soma);
  });

  if (erros.length > 0) throw new ErroDeValidacao(erros.slice(0, 10));

  const dias = [...porDia.values()].sort((a, b) => a.data.localeCompare(b.data) || a.forma.localeCompare(b.forma));
  datas.sort();
  return {
    arquivo: nome,
    relatorio: leitor.nome,
    maquina: leitor.maquina,
    formas: leitor.formas,
    // O período que o relatório cobre: a importação substitui o que já havia nele.
    periodo: datas.length ? { inicio: datas[0], fim: datas[datas.length - 1] } : null,
    vendas: dias.reduce((soma, d) => soma + d.quantidade, 0),
    ignoradas,
    dias,
  };
}

module.exports = { lerRelatorioDeVendas, formaDaVenda, LEITORES };
