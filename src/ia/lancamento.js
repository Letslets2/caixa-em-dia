// lancamento.js: transforma uma frase ("comprei 340 de carne no frigorífico, boleto pra dia 15")
// numa PROPOSTA de despesa ou fatura, para a pessoa conferir antes de salvar.
//
// Regra principal: a IA EXTRAI, o código CALCULA e CONFERE.
// - A IA diz "vence dia 15" e "comprou ontem"; o código calcula as datas (modelos pequenos erram contas de data).
// - A IA devolve o valor como escrito ("89,90"); o código converte para centavos.
// - Tudo o que a IA devolve é conferido: categoria inventada, data impossível ou valor estranho viram campo vazio.

const { CATEGORIAS, FORMAS_PAGAMENTO } = require('../db');
const { ehDataValida, somarDias, proximaDataComDia } = require('../utils/datas');
const { reaisParaCentavos } = require('../../public/js/formatos');

const TAMANHO_MAXIMO_TEXTO = 200;
const DIAS_DA_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

// Formato OBRIGATÓRIO da resposta da IA (JSON Schema). "" significa "não foi dito".
const ESQUEMA_LANCAMENTO = {
  type: 'object',
  properties: {
    tipo: { type: 'string', enum: ['despesa', 'fatura'] },
    descricao: { type: 'string' },
    categoria: { type: 'string', enum: [...CATEGORIAS, ''] },
    estabelecimento: { type: 'string' },
    valor: { type: 'string' },
    forma_pagamento: { type: 'string', enum: [...FORMAS_PAGAMENTO, ''] },
    cartao: { type: 'string' },
    quando_comprou: { type: 'string', enum: ['hoje', 'ontem', 'anteontem', 'data', ''] },
    data_compra: { type: 'string' },
    vencimento_dia: { type: 'string' },
    vencimento_data: { type: 'string' },
  },
  required: ['tipo', 'descricao', 'categoria', 'estabelecimento', 'valor', 'forma_pagamento', 'cartao',
    'quando_comprou', 'data_compra', 'vencimento_dia', 'vencimento_data'],
};

// Instruções para a IA. Os nomes já usados ajudam a IA a escrever do mesmo jeito (ex.: "Cartão Atacado").
function montarPromptLancamento({ dataHoje, estabelecimentos = [], cartoes = [] }) {
  const diaDaSemana = DIAS_DA_SEMANA[new Date(`${dataHoje}T12:00:00`).getDay()];
  return `Você extrai dados de lançamentos financeiros de um pequeno bar/restaurante a partir de uma frase em português.
Responda SOMENTE com o JSON pedido. Hoje é ${diaDaSemana}, ${dataHoje}.

Campos:
- tipo: "fatura" se a frase fala da fatura de um cartão; senão "despesa".
- descricao: o que foi comprado, curto (ex.: "carne", "botijão de gás"). Para fatura, "".
- categoria: uma destas: ${CATEGORIAS.join(', ')}.
  Alimentos = carne, frango, peixe, verdura, arroz, feijão, temperos. Bebidas = cerveja, refrigerante, água, suco.
  Quentinhas = embalagens/marmitas para quentinha. Descartáveis = copos, guardanapos, sacolas, palitos.
  Gás = botijão de gás. Para fatura, "".
- estabelecimento: onde comprou (mercado, fornecedor, distribuidora). Para fatura, "".
- valor: o valor exatamente como escrito na frase (ex.: "340", "89,90", "1.250"). Não converta nem calcule.
- forma_pagamento: dinheiro, pix, cartao ou boleto. Para fatura, "".
- cartao: nome do cartão, se a compra foi no cartão ou se é fatura.
- quando_comprou: "hoje", "ontem", "anteontem", "data" (se disse uma data da compra) ou "" (não disse).
- data_compra: se quando_comprou = "data", a data no formato AAAA-MM-DD; senão "".
- vencimento_dia: se disse só o dia do vencimento (ex.: "pra dia 15"), o número do dia ("15"); senão "".
- vencimento_data: se disse a data completa do vencimento, no formato AAAA-MM-DD; senão "".

Regras: NÃO invente. Se algo não foi dito, use "". Não faça contas.
${estabelecimentos.length ? `Estabelecimentos já usados (use o mesmo nome se for um deles): ${estabelecimentos.join(', ')}.` : ''}
${cartoes.length ? `Cartões já usados (use o mesmo nome se for um deles): ${cartoes.join(', ')}.` : ''}`;
}

// Texto da IA -> texto limpo ou null (vazio, não é texto ou grande demais).
function textoOuNulo(valor) {
  if (typeof valor !== 'string') return null;
  const limpo = valor.trim();
  return limpo && limpo.length <= TAMANHO_MAXIMO_TEXTO ? limpo : null;
}

// "no cartão" não diz QUAL cartão: a IA às vezes copia a palavra genérica como se fosse o nome.
// (Erro encontrado pela avaliação com o modelo real: npm run avaliar-ia.)
const CARTOES_GENERICOS = ['cartão', 'cartao', 'cartão de crédito', 'cartao de credito', 'crédito', 'credito', 'débito', 'debito'];

function nomeDoCartao(valor) {
  const nome = textoOuNulo(valor);
  return nome && !CARTOES_GENERICOS.includes(nome.toLowerCase()) ? nome : null;
}

// Confere e completa a resposta da IA. Função PURA (não chama a IA nem o banco): fácil de testar.
// Devolve { proposta, avisos }: os avisos dizem o que a pessoa precisa conferir ou completar.
function normalizarLancamento(dados, dataHoje) {
  const avisos = [];
  const tipo = dados?.tipo === 'fatura' ? 'fatura' : 'despesa';

  const centavos = reaisParaCentavos(String(dados?.valor ?? ''));
  const valor_centavos = centavos > 0 ? centavos : null;
  if (!valor_centavos) avisos.push('Informe o valor');

  // Vencimento: data completa (se válida) ou "dia N" -> próxima data com esse dia (calculada aqui, não pela IA).
  let vencimento = null;
  const dia = Number(dados?.vencimento_dia);
  if (ehDataValida(dados?.vencimento_data)) {
    vencimento = dados.vencimento_data;
  } else if (Number.isInteger(dia) && dia >= 1 && dia <= 31) {
    vencimento = proximaDataComDia(dia, dataHoje);
  }

  if (tipo === 'fatura') {
    const cartao = nomeDoCartao(dados?.cartao);
    if (!cartao) avisos.push('Diga qual cartão');
    if (!vencimento) avisos.push('Escolha o vencimento');
    return { proposta: { tipo, cartao, valor_centavos, vencimento }, avisos };
  }

  const categoria = CATEGORIAS.includes(dados?.categoria) ? dados.categoria : null;
  const forma_pagamento = FORMAS_PAGAMENTO.includes(dados?.forma_pagamento) ? dados.forma_pagamento : null;

  // Data da compra: palavras relativas são calculadas aqui; sem informação, é hoje.
  const relativas = { hoje: 0, ontem: -1, anteontem: -2 };
  let data_compra = dataHoje;
  if (Object.hasOwn(relativas, dados?.quando_comprou ?? '')) {
    data_compra = somarDias(dataHoje, relativas[dados.quando_comprou]);
  } else if (dados?.quando_comprou === 'data') {
    if (ehDataValida(dados.data_compra) && dados.data_compra <= dataHoje) {
      data_compra = dados.data_compra;
    } else {
      avisos.push('Confira a data da compra');
    }
  }

  if (!categoria) avisos.push('Escolha a categoria');
  const descricao = textoOuNulo(dados?.descricao);
  if (!descricao) avisos.push('Diga o que comprou');
  const estabelecimento = textoOuNulo(dados?.estabelecimento);
  if (!estabelecimento) avisos.push('Diga onde comprou');
  if (!forma_pagamento) avisos.push('Escolha como pagou');

  const cartao = forma_pagamento === 'cartao' ? nomeDoCartao(dados?.cartao) : null;
  if (forma_pagamento === 'cartao' && !cartao) avisos.push('Diga qual cartão');
  if (forma_pagamento === 'boleto' && !vencimento) avisos.push('Escolha o vencimento do boleto');

  return {
    proposta: {
      tipo,
      descricao,
      categoria,
      estabelecimento,
      valor_centavos,
      forma_pagamento,
      cartao,
      data_compra,
      vencimento: forma_pagamento === 'boleto' ? vencimento : null,
    },
    avisos,
  };
}

module.exports = { ESQUEMA_LANCAMENTO, montarPromptLancamento, normalizarLancamento };
