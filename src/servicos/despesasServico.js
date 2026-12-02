// despesasServico.js: as REGRAS DO NEGÓCIO de despesas.
//
// O serviço não sabe nada de HTTP (req/res) nem de SQL:
// - para ler e gravar dados, chama o repositório;
// - quando algo está errado, lança um erro (ErroDeValidacao, ErroNaoEncontrado...)
//   e o tratador central do app.js decide a resposta HTTP.

const { CATEGORIAS, FORMAS_PAGAMENTO } = require('../db');
const { ErroDeValidacao, ErroNaoEncontrado, ErroDeConflito } = require('../erros');
const { hoje, ehDataValida } = require('../utils/datas');

const TAMANHO_MAXIMO_TEXTO = 200;

// Texto obrigatório: precisa ser texto, não pode ser vazio nem só espaços.
function textoPreenchido(valor) {
  return typeof valor === 'string' && valor.trim() !== '';
}

// Confere os dados de uma despesa nova e devolve a lista de problemas (vazia = tudo certo).
// É uma função "pura": não acessa banco nem HTTP, por isso é fácil de testar sozinha.
function validarDespesa(dados) {
  const erros = [];

  for (const campo of ['descricao', 'estabelecimento']) {
    if (!textoPreenchido(dados[campo])) {
      erros.push(`${campo} é obrigatório`);
    } else if (dados[campo].trim().length > TAMANHO_MAXIMO_TEXTO) {
      erros.push(`${campo} deve ter no máximo ${TAMANHO_MAXIMO_TEXTO} caracteres`);
    }
  }

  if (!CATEGORIAS.includes(dados.categoria)) {
    erros.push(`categoria deve ser uma destas: ${CATEGORIAS.join(', ')}`);
  }

  if (!Number.isInteger(dados.valor_centavos) || dados.valor_centavos <= 0) {
    erros.push('valor_centavos deve ser um número inteiro maior que zero');
  }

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

  if (dados.forma_pagamento === 'cartao' && !textoPreenchido(dados.cartao)) {
    erros.push('cartao é obrigatório quando a forma de pagamento é cartão');
  }

  if (dados.forma_pagamento === 'boleto' && !ehDataValida(dados.vencimento)) {
    erros.push('vencimento é obrigatório para boleto, no formato AAAA-MM-DD');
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

    // Regra do negócio: boleto nasce pendente; dinheiro, Pix e cartão já saem pagos.
    return repositorio.inserir({
      descricao: dados.descricao.trim(),
      categoria: dados.categoria,
      estabelecimento: dados.estabelecimento.trim(),
      valor_centavos: dados.valor_centavos,
      data_compra,
      forma_pagamento: dados.forma_pagamento,
      cartao: dados.forma_pagamento === 'cartao' ? dados.cartao.trim() : null,
      vencimento: ehBoleto ? dados.vencimento : null,
      pago: !ehBoleto,
      data_pagamento: ehBoleto ? null : data_compra,
    });
  }

  async function listar(status) {
    if (status !== undefined && status !== 'pendente' && status !== 'paga') {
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
