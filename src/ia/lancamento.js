// lancamento.js: transforma uma frase ("comprei 340 de carne no frigorífico, boleto pra dia 15")
// numa PROPOSTA de despesa ou fatura, para a pessoa conferir antes de salvar.
//
// Regra principal: a IA EXTRAI, o código CALCULA e CONFERE.
// - A IA diz "vence dia 15" e "comprou ontem"; o código calcula as datas (modelos pequenos erram contas de data).
// - A IA devolve o valor como escrito ("89,90"); o código converte para centavos.
// - Tudo o que a IA devolve é conferido: categoria inventada, data impossível ou valor estranho viram campo vazio.

const { TIPOS, CATEGORIAS, TODAS_AS_CATEGORIAS, FORMAS_PAGAMENTO } = require('../db');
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
    uso: { type: 'string', enum: [...TIPOS, ''] },
    categoria: { type: 'string', enum: [...TODAS_AS_CATEGORIAS, ''] },
    estabelecimento: { type: 'string' },
    valor: { type: 'string' },
    forma_pagamento: { type: 'string', enum: [...FORMAS_PAGAMENTO, ''] },
    cartao: { type: 'string' },
    quando_comprou: { type: 'string', enum: ['hoje', 'ontem', 'anteontem', 'data', ''] },
    data_compra: { type: 'string' },
    vencimento_dia: { type: 'string' },
    vencimento_data: { type: 'string' },
  },
  required: ['tipo', 'descricao', 'uso', 'categoria', 'estabelecimento', 'valor', 'forma_pagamento', 'cartao',
    'quando_comprou', 'data_compra', 'vencimento_dia', 'vencimento_data'],
};

// Instruções para a IA. Os nomes já usados ajudam a IA a escrever do mesmo jeito (ex.: "Cartão Atacado").
function montarPromptLancamento({ dataHoje, estabelecimentos = [], cartoes = [] }) {
  const diaDaSemana = DIAS_DA_SEMANA[new Date(`${dataHoje}T12:00:00`).getDay()];
  return `Você extrai dados de lançamentos financeiros de um pequeno bar/restaurante a partir de uma frase em português.
O sistema registra os gastos do comércio e também os gastos pessoais da família (casa).
Responda SOMENTE com o JSON pedido. Hoje é ${diaDaSemana}, ${dataHoje}.

Campos:
- tipo: "fatura" SOMENTE se a frase tiver a palavra "fatura"; senão "despesa".
  Boleto NÃO é fatura: boleto é uma despesa com forma_pagamento "boleto".
- descricao: o que foi comprado, curto (ex.: "carne", "botijão de gás"). Para fatura, "".
- uso: "trabalho" se é gasto do comércio; "pessoal" se é gasto da casa ou da família. "" se não der para saber. Para fatura, "".
- categoria: se uso = "trabalho", uma destas: ${CATEGORIAS.trabalho.join(', ')}.
  Alimentos = carne, frango, peixe, verdura, arroz, feijão, temperos. Bebidas = cerveja, refrigerante, água, suco.
  Quentinhas = embalagens/marmitas para quentinha. Descartáveis = copos, guardanapos, sacolas, palitos.
  Gás = botijão de gás do comércio. Taxas e impostos (MEI) = DAS do MEI, taxas. Banco (tarifas, juros e empréstimo) = tarifas, juros, IOF e parcela de empréstimo da conta do comércio.
  Se uso = "pessoal", uma destas: ${CATEGORIAS.pessoal.join(', ')}.
  Moradia = condomínio, aluguel da casa. Contas da casa = luz, gás, internet e celular de casa.
  Transporte e combustível = gasolina, uber, ônibus. Pets = ração, veterinário. Para fatura, "".
- estabelecimento: onde comprou (mercado, fornecedor, distribuidora). Para fatura, "".
- valor: o valor exatamente como escrito na frase (ex.: "340", "89,90", "1.250"). Não converta nem calcule.
- forma_pagamento: dinheiro, pix, debito (cartão de débito), credito (cartão de crédito) ou boleto.
  Se disse só "cartão", sem dizer débito ou crédito, use credito. Para fatura, "".
- cartao: o NOME do cartão que a frase cita (ex.: "cartão do atacado" = "Cartão Atacado"). Vale para compra no crédito
  E para fatura. Se a frase diz só "cartão", sem dizer qual, use "".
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
// texto: a frase original. Trava do código: só é fatura se a frase disser "fatura" (com o modelo real,
// "conta de luz, boleto pra dia 10" virou fatura, e a despesa se perdia).
function normalizarLancamento(dados, dataHoje, texto = '') {
  const avisos = [];
  const falaDeFatura = !texto || /fatura/i.test(texto);
  const tipo = dados?.tipo === 'fatura' && falaDeFatura ? 'fatura' : 'despesa';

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

  // Trabalho ou pessoal. Quase toda categoria existe num tipo só (Alimentos é do comércio, Moradia é
  // da casa): aí a CATEGORIA decide o tipo, porque é mais específica. Com o modelo real, a IA acertou
  // "Transporte e combustível" para gasolina, mas marcou "trabalho". O tipo dito pela IA só decide
  // quando a categoria existe nos dois (Outros) ou não veio.
  const tiposDaCategoria = TIPOS.filter((t) => CATEGORIAS[t].includes(dados?.categoria));
  const tipoDaIA = TIPOS.includes(dados?.uso) ? dados.uso : null;
  const tipoGasto = tiposDaCategoria.length === 1 ? tiposDaCategoria[0] : tipoDaIA;
  const categoria = tipoGasto && CATEGORIAS[tipoGasto].includes(dados?.categoria) ? dados.categoria : null;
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

  if (!tipoGasto) avisos.push('Diga se é do comércio ou pessoal');
  if (!categoria) avisos.push('Escolha a categoria');
  const descricao = textoOuNulo(dados?.descricao);
  if (!descricao) avisos.push('Diga o que comprou');
  const estabelecimento = textoOuNulo(dados?.estabelecimento);
  if (!estabelecimento) avisos.push('Diga onde comprou');
  if (!forma_pagamento) avisos.push('Escolha como pagou');

  const cartao = forma_pagamento === 'credito' ? nomeDoCartao(dados?.cartao) : null;
  if (forma_pagamento === 'credito' && !cartao) avisos.push('Diga qual cartão');
  if (forma_pagamento === 'boleto' && !vencimento) avisos.push('Escolha o vencimento do boleto');

  return {
    proposta: {
      tipo,
      descricao,
      estabelecimento,
      valor_centavos,
      forma_pagamento,
      cartao,
      data_compra,
      vencimento: forma_pagamento === 'boleto' ? vencimento : null,
      // A IA sugere um item só (o total numa categoria). Para dividir, a pessoa usa a tela.
      itens: [{ tipo: tipoGasto, categoria, valor_centavos }],
    },
    avisos,
  };
}

module.exports = { ESQUEMA_LANCAMENTO, montarPromptLancamento, normalizarLancamento };
