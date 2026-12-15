// despesasServico.js: as REGRAS DO NEGÓCIO de despesas.
//
// O serviço não sabe nada de HTTP (req/res) nem de SQL:
// - para ler e gravar dados, chama o repositório;
// - quando algo está errado, lança um erro (ErroDeValidacao, ErroNaoEncontrado...)
//   e o tratador central do app.js decide a resposta HTTP.
//
// Uma despesa é UM pagamento, dividido em itens por categoria:
//   { valor_centavos: 45000, itens: [{ tipo: 'trabalho', categoria: 'Alimentos', valor_centavos: 30000 },
//                                    { tipo: 'pessoal', categoria: 'Mercado da casa', valor_centavos: 15000 }] }
// Sem divisão, é um item só com o valor total.

const { TIPOS, CATEGORIAS, FORMAS_PAGAMENTO } = require('../db');
const { ErroDeValidacao, ErroNaoEncontrado, ErroDeConflito } = require('../erros');
const { hoje, ehDataValida } = require('../utils/datas');
const { textoPreenchido, problemaNoTexto, ehStatusValido } = require('../utils/validacao');

const MAXIMO_ITENS = 20;

const ehValorValido = (valor) => Number.isInteger(valor) && valor > 0;

// Confere a lista de itens e devolve os problemas encontrados.
function validarItens(itens, valorTotal) {
  if (!Array.isArray(itens) || itens.length === 0) return ['itens deve ter pelo menos um item'];
  if (itens.length > MAXIMO_ITENS) return [`itens deve ter no máximo ${MAXIMO_ITENS} itens`];

  const erros = [];
  const vistos = new Set();
  itens.forEach((item, i) => {
    const n = i + 1;
    if (!TIPOS.includes(item?.tipo)) {
      erros.push(`item ${n}: tipo deve ser "trabalho" ou "pessoal"`);
    } else if (!CATEGORIAS[item.tipo].includes(item.categoria)) {
      erros.push(`item ${n}: categoria de ${item.tipo} deve ser uma destas: ${CATEGORIAS[item.tipo].join(', ')}`);
    } else if (vistos.has(`${item.tipo}|${item.categoria}`)) {
      erros.push(`item ${n}: ${item.categoria} (${item.tipo}) aparece mais de uma vez; junte os valores num item só`);
    }
    vistos.add(`${item?.tipo}|${item?.categoria}`);
    if (!ehValorValido(item?.valor_centavos)) {
      erros.push(`item ${n}: valor_centavos deve ser um número inteiro maior que zero`);
    }
  });

  // A soma dos itens precisa fechar com o total da despesa (só confere se os valores estão certos).
  if (erros.length === 0 && ehValorValido(valorTotal)) {
    const soma = itens.reduce((total, item) => total + item.valor_centavos, 0);
    if (soma !== valorTotal) {
      erros.push(`a soma dos itens (${soma}) deve ser igual ao valor_centavos da despesa (${valorTotal})`);
    }
  }
  return erros;
}

// Confere os dados de uma despesa nova e devolve a lista de problemas (vazia = tudo certo).
// É uma função "pura": não acessa banco nem HTTP, por isso é fácil de testar sozinha.
function validarDespesa(dados) {
  const erros = [];

  for (const campo of ['descricao', 'estabelecimento']) {
    const problema = problemaNoTexto(campo, dados[campo]);
    if (problema) erros.push(problema);
  }

  if (!ehValorValido(dados.valor_centavos)) {
    erros.push('valor_centavos deve ser um número inteiro maior que zero');
  }

  erros.push(...validarItens(dados.itens, dados.valor_centavos));

  if (dados.data_compra !== undefined) {
    if (!ehDataValida(dados.data_compra)) {
      erros.push('data_compra deve ser uma data válida no formato AAAA-MM-DD');
    } else if (dados.data_compra > hoje()) {
      // Datas AAAA-MM-DD podem ser comparadas como texto, porque ficam em ordem cronológica.
      erros.push('data_compra não pode ser no futuro');
    }
  }

  if (!FORMAS_PAGAMENTO.includes(dados.forma_pagamento)) {
    erros.push(`forma_pagamento deve ser uma destas: ${FORMAS_PAGAMENTO.join(', ')}`);
  }

  // O nome do cartão de crédito liga a compra à fatura certa.
  if (dados.forma_pagamento === 'credito' && !textoPreenchido(dados.cartao)) {
    erros.push('cartao é obrigatório quando a forma de pagamento é crédito');
  }

  if (dados.forma_pagamento === 'boleto' && !ehDataValida(dados.vencimento)) {
    erros.push('vencimento é obrigatório para boleto, no formato AAAA-MM-DD');
  }

  // Só vem quando a despesa nasce de uma nota fiscal importada.
  if (dados.chave_nota !== undefined && !/^\d{44}$/.test(dados.chave_nota)) {
    erros.push('chave_nota deve ter os 44 números da chave de acesso da nota');
  }

  return erros;
}

function criarDespesasServico(repositorio) {
  async function cadastrar(dados) {
    const erros = validarDespesa(dados);
    if (erros.length > 0) {
      throw new ErroDeValidacao(erros);
    }

    const data_compra = dados.data_compra || hoje();
    const ehBoleto = dados.forma_pagamento === 'boleto';

    // Regra do negócio: boleto nasce pendente; dinheiro, Pix, débito e crédito já contam como pagos
    // (a compra no crédito é cobrada depois pela FATURA, que tem o seu próprio "a pagar").
    return repositorio.inserir({
      descricao: dados.descricao.trim(),
      estabelecimento: dados.estabelecimento.trim(),
      valor_centavos: dados.valor_centavos,
      data_compra,
      forma_pagamento: dados.forma_pagamento,
      cartao: dados.forma_pagamento === 'credito' ? dados.cartao.trim() : null,
      vencimento: ehBoleto ? dados.vencimento : null,
      pago: !ehBoleto,
      data_pagamento: ehBoleto ? null : data_compra,
      itens: dados.itens.map(({ tipo, categoria, valor_centavos }) => ({ tipo, categoria, valor_centavos })),
      chave_nota: dados.chave_nota ?? null,
    });
  }

  async function listar(status) {
    if (!ehStatusValido(status)) {
      throw new ErroDeValidacao(['status deve ser "pendente" ou "paga"']);
    }
    return repositorio.listar(status);
  }

  async function buscar(id) {
    const despesa = await repositorio.buscarPorId(id);
    if (!despesa) {
      throw new ErroNaoEncontrado('Despesa não encontrada');
    }
    return despesa;
  }

  async function pagar(id, dataPagamento) {
    if (dataPagamento !== undefined && !ehDataValida(dataPagamento)) {
      throw new ErroDeValidacao(['data_pagamento deve ser uma data válida no formato AAAA-MM-DD']);
    }

    const despesa = await buscar(id); // lança 404 se não existir
    if (despesa.pago) {
      throw new ErroDeConflito('Despesa já está paga');
    }
    return repositorio.marcarComoPaga(id, dataPagamento || hoje());
  }

  async function apagar(id) {
    const apagou = await repositorio.apagar(id);
    if (!apagou) {
      throw new ErroNaoEncontrado('Despesa não encontrada');
    }
  }

  return { cadastrar, listar, buscar, pagar, apagar };
}

module.exports = { criarDespesasServico, validarDespesa };
