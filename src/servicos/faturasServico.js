// faturasServico.js: regras das faturas dos cartões.
// A fatura é só um lembrete de pagamento: nasce pendente e NÃO entra no lucro do mês.

const { ErroDeValidacao, ErroNaoEncontrado, ErroDeConflito } = require('../erros');
const { hoje, ehDataValida } = require('../utils/datas');
const { problemaNoTexto, ehStatusValido } = require('../utils/validacao');

// Confere os dados de uma fatura nova e devolve a lista de problemas (vazia = tudo certo).
// O vencimento pode estar no passado: dá para cadastrar uma fatura que já atrasou.
function validarFatura(dados) {
  const erros = [];

  const problema = problemaNoTexto('cartao', dados.cartao);
  if (problema) erros.push(problema);

  if (!Number.isInteger(dados.valor_centavos) || dados.valor_centavos <= 0) {
    erros.push('valor_centavos deve ser um número inteiro maior que zero');
  }

  if (!ehDataValida(dados.vencimento)) {
    erros.push('vencimento deve ser uma data válida no formato AAAA-MM-DD');
  }

  return erros;
}

function criarFaturasServico(repositorio) {
  async function cadastrar(dados) {
    const erros = validarFatura(dados);
    if (erros.length > 0) {
      throw new ErroDeValidacao(erros);
    }
    return repositorio.inserir({
      cartao: dados.cartao.trim(),
      valor_centavos: dados.valor_centavos,
      vencimento: dados.vencimento,
    });
  }

  async function listar(status) {
    if (!ehStatusValido(status)) {
      throw new ErroDeValidacao(['status deve ser "pendente" ou "paga"']);
    }
    return repositorio.listar(status);
  }

  async function buscar(id) {
    const fatura = await repositorio.buscarPorId(id);
    if (!fatura) {
      throw new ErroNaoEncontrado('Fatura não encontrada');
    }
    return fatura;
  }

  async function pagar(id, dataPagamento) {
    if (dataPagamento !== undefined && !ehDataValida(dataPagamento)) {
      throw new ErroDeValidacao(['data_pagamento deve ser uma data válida no formato AAAA-MM-DD']);
    }

    const fatura = await buscar(id); // lança 404 se não existir
    if (fatura.pago) {
      throw new ErroDeConflito('Fatura já está paga');
    }
    return repositorio.marcarComoPaga(id, dataPagamento || hoje());
  }

  async function apagar(id) {
    const apagou = await repositorio.apagar(id);
    if (!apagou) {
      throw new ErroNaoEncontrado('Fatura não encontrada');
    }
  }

  return { cadastrar, listar, buscar, pagar, apagar };
}

module.exports = { criarFaturasServico, validarFatura };
