// rotas/faturas.js: a camada HTTP das faturas dos cartões.

const express = require('express');
const { lerId } = require('./lerId');

function criarRotasFaturas(servico) {
  const router = express.Router();

  // POST /faturas: cadastra uma fatura (nasce pendente) -> 201 Created
  router.post('/', async (req, res) => {
    res.status(201).json(await servico.cadastrar(req.body ?? {}));
  });

  // GET /faturas?status=pendente|paga: lista as faturas -> 200
  router.get('/', async (req, res) => {
    res.status(200).json(await servico.listar(req.query.status));
  });

  // GET /faturas/:id: mostra uma fatura -> 200
  router.get('/:id', async (req, res) => {
    res.status(200).json(await servico.buscar(lerId(req)));
  });

  // PATCH /faturas/:id/pagar: marca como paga -> 200
  router.patch('/:id/pagar', async (req, res) => {
    res.status(200).json(await servico.pagar(lerId(req), req.body?.data_pagamento));
  });

  // DELETE /faturas/:id: apaga -> 204 No Content
  router.delete('/:id', async (req, res) => {
    await servico.apagar(lerId(req));
    res.status(204).end();
  });

  return router;
}

module.exports = { criarRotasFaturas };
