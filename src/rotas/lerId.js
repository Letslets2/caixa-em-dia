// lerId.js: lê o :id da URL. Usado pelas rotas de despesas e de faturas.

const { ErroDeValidacao } = require('../erros');

// O id da URL chega como texto ("7"); só aceitamos números inteiros positivos.
function lerId(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ErroDeValidacao(['id deve ser um número inteiro positivo']);
  }
  return id;
}

module.exports = { lerId };
