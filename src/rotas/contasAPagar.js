// rotas/contasAPagar.js: lista de boletos e faturas que ainda faltam pagar.

const express = require('express');

function criarRotasContasAPagar(servico) {
  const router = express.Router();

  // GET /contas-a-pagar -> 200, ordenado pelo vencimento
  router.get('/', async (req, res) => {
    res.status(200).json(await servico.listar());
  });

  return router;
}

module.exports = { criarRotasContasAPagar };
