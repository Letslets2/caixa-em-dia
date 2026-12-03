// rotas/resumo.js: o resumo financeiro do mês.

const express = require('express');

function criarRotasResumo(servico) {
  const router = express.Router();

  // GET /resumo?mes=AAAA-MM: entradas, saídas e lucro do mês (padrão: mês atual).
  router.get('/', async (req, res) => {
    res.status(200).json(await servico.doMes(req.query.mes));
  });

  return router;
}

module.exports = { criarRotasResumo };
