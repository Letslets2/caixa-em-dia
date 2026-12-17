// extratoSantander.js: lê o extrato da conta PJ do Santander (CSV ou Excel) e sugere o que cada
// lançamento é. Só lê e sugere; quem grava é o extratoServico, depois da pessoa conferir.
//
// Os dois formatos têm o mesmo conteúdo: a 1ª linha tem agência e conta, depois uma linha vazia
// e o cabeçalho Data | Histórico | Documento | Valor (R$) | Saldo (R$).
// - CSV: Latin-1, separador ";", valores como texto ("1.234,56").
// - Excel (.xlsx): histórico em maiúsculas, valores como número (1234.56).
// O mesmo lançamento tem a mesma "impressão" nos dois formatos (ver lerExtratoSantander).

const crypto = require('crypto');
const { decodificar, lerCsv, normalizarColuna, centavos, dataIso } = require('./csv');
const { ehZip, lerPlanilha, numeroParaTextoBr, dataDoExcel } = require('./xlsx');
const { ErroDeValidacao } = require('../erros');
const { CATEGORIA_BANCO } = require('../db');

const VALOR_ALTO_PARA_VENDA = 30000; // Pix recebido acima de R$ 300: pede para conferir

// Chave do histórico para a memória: sem acento, maiúscula, sem números nem datas.
// "Debito Aut. Cta Energia 12/12" e "Debito Aut. Cta Energia 15/01" têm a mesma chave.
function chaveDoHistorico(historico) {
  return normalizarColuna(historico)
    .replace(/[\d/:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Texto curto para a descrição da despesa: sem datas, horas e números longos.
function descricaoDoHistorico(historico) {
  const limpo = historico
    .replace(/\b\d{2}\/\d{2}(\/\d{2,4})?\b|\b\d{2}:\d{2}\b|\b\d{5,}\b/g, ' ')
    .replace(/PERIODO:.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return limpo.slice(0, 120) || 'Lançamento do extrato';
}

const ERRO_FORMATO = 'não parece o extrato do Santander (CSV ou Excel com as colunas Data, Histórico e Valor)';
const ehCabecalho = (texto) => texto.includes('HISTORICO') && texto.includes('VALOR (R$)');

// CSV -> { inicio, registros: [{ DATA, HISTORICO, DOCUMENTO, 'VALOR (R$)', 'SALDO (R$)' }] }
function registrosDoCsv(nome, bytes) {
  const linhas = decodificar(bytes).split(/\r?\n/);
  const inicio = linhas.findIndex((linha) => ehCabecalho(normalizarColuna(linha)));
  if (inicio === -1) throw new ErroDeValidacao([`${nome}: ${ERRO_FORMATO}`]);
  return { inicio, registros: lerCsv(linhas.slice(inicio).join('\n')).linhas };
}

// Excel -> os mesmos registros do CSV, com os números já no formato brasileiro ("1234,56").
function registrosDoExcel(nome, bytes) {
  const linhas = lerPlanilha(nome, bytes);
  const inicio = linhas.findIndex((linha) => ehCabecalho(linha.map(normalizarColuna).join('|')));
  if (inicio === -1) throw new ErroDeValidacao([`${nome}: ${ERRO_FORMATO}`]);
  const colunas = linhas[inicio].map(normalizarColuna);
  const registros = linhas.slice(inicio + 1)
    .filter((linha) => linha.some((celula) => celula.trim() !== ''))
    .map((linha) => {
      const r = Object.fromEntries(colunas.map((coluna, i) => [coluna, (linha[i] ?? '').trim()]));
      r.DATA = dataDoExcel(r.DATA ?? '');
      r['VALOR (R$)'] = numeroParaTextoBr(r['VALOR (R$)'] ?? '');
      r['SALDO (R$)'] = numeroParaTextoBr(r['SALDO (R$)'] ?? '');
      return r;
    });
  return { inicio, registros };
}

// Bytes -> { periodo, lancamentos: [{ indice, data, historico, documento, valor_centavos, impressao }] }
// valor_centavos: positivo = entrou na conta; negativo = saiu.
function lerExtratoSantander(nome, bytes) {
  const { inicio, registros } = ehZip(bytes) ? registrosDoExcel(nome, bytes) : registrosDoCsv(nome, bytes);
  const erros = [];
  const lancamentos = [];
  const vistas = new Map(); // impressões iguais no mesmo arquivo ganham um número de ordem

  registros.forEach((r, i) => {
    const data = dataIso(r.DATA);
    const valor = centavos(r['VALOR (R$)']);
    const historico = (r.HISTORICO ?? '').replace(/\s+/g, ' ').trim();
    if (!data || valor === null || !historico) {
      erros.push(`${nome}: linha ${inicio + i + 2} com data, histórico ou valor que não deu para ler`);
      return;
    }
    if (valor === 0) return;

    // Impressão: campos comparáveis entre CSV e Excel (histórico sem acento e em maiúsculas,
    // saldo em centavos), para o mesmo lançamento não entrar duas vezes se mudar o formato.
    const base = [data, normalizarColuna(historico), (r.DOCUMENTO ?? '').trim(), valor, centavos(r['SALDO (R$)']) ?? ''].join('|');
    const repeticao = vistas.get(base) ?? 0;
    vistas.set(base, repeticao + 1);
    const impressao = crypto.createHash('sha256').update(`${base}|${repeticao}`).digest('hex').slice(0, 32);

    lancamentos.push({ indice: lancamentos.length, data, historico, documento: r.DOCUMENTO ?? '', valor_centavos: valor, impressao });
  });

  if (erros.length > 0) throw new ErroDeValidacao(erros.slice(0, 5));
  if (lancamentos.length === 0) throw new ErroDeValidacao([`${nome}: o extrato não tem lançamentos`]);

  const datas = lancamentos.map((l) => l.data).sort();
  return { arquivo: nome, periodo: { inicio: datas[0], fim: datas[datas.length - 1] }, lancamentos };
}

// Sugestão só pelo texto do histórico (sem olhar o banco de dados):
//   venda       Pix recebido (vira o "Pix na conta" do dia)
//   maquininha  repasse da Getnet/Stone (essas vendas já vêm dos relatórios das máquinas)
//   ignorar     rendimento e outras entradas
//   despesa     custos do banco e imposto (DARF), já com a categoria
//   escolher    saída que a pessoa precisa dizer o que é
function sugerirPeloHistorico({ historico, valor_centavos: valor }) {
  if (valor > 0) {
    if (/GETNET|STONE|^Antecipacao/i.test(historico)) return { acao: 'maquininha' };
    if (/^Pix Recebido/i.test(historico)) {
      return valor > VALOR_ALTO_PARA_VENDA
        ? { acao: 'venda', alerta: 'valor alto para uma venda: confira' }
        : { acao: 'venda' };
    }
    return { acao: 'ignorar', motivo: /^Rendimento/i.test(historico) ? 'rendimento da conta' : 'outra entrada' };
  }
  if (/^(Tarifa|Juros|Iof|Debito Emprestimo)/i.test(historico)) {
    return { acao: 'despesa', tipo: 'trabalho', categoria: CATEGORIA_BANCO, origem: 'regra' };
  }
  if (/^Pagamento Darf/i.test(historico)) {
    return { acao: 'despesa', tipo: 'trabalho', categoria: 'Taxas e impostos (MEI)', origem: 'regra' };
  }
  return { acao: 'escolher' };
}

// Forma de pagamento da despesa criada a partir de uma saída do extrato.
function formaDaSaida(historico) {
  if (/^Pix Enviado/i.test(historico)) return 'pix';
  if (/Boleto/i.test(historico)) return 'boleto';
  return 'debito';
}

module.exports = {
  lerExtratoSantander, sugerirPeloHistorico, chaveDoHistorico, descricaoDoHistorico, formaDaSaida, VALOR_ALTO_PARA_VENDA,
};
