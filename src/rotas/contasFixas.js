// rotas/contasFixas.js: contas que se repetem todo mês e a conta de cada mês.

const express = require('express');

function criarRotasContasFixas(servico) {
  const router = express.Router();
  const id = (req) => Number(req.params.id);

  // GET /contas-fixas -> os moldes cadastrados (ativos)
  router.get('/', async (req, res) => {
    res.status(200).json(await servico.listar());
  });

  // POST /contas-fixas { nome, forma, dia_vencimento?, tipo?, categoria?, valor_centavos? } -> 201
  router.post('/', async (req, res) => {
    res.status(201).json(await servico.cadastrar(req.body ?? {}));
  });

  // DELETE /contas-fixas/:id -> 204 (para de criar a conta; o que já foi pago continua)
  router.delete('/:id', async (req, res) => {
    await servico.remover(id(req));
    res.status(204).end();
  });

  // As contas de cada mês (aparecem em /contas-a-pagar com tipo "conta_fixa").
  // PATCH /contas-fixas/mes/:id/valor { valor_centavos } -> informa o valor que chegou
  router.patch('/mes/:id/valor', async (req, res) => {
    res.status(200).json(await servico.informarValor(id(req), req.body?.valor_centavos));
  });

  // POST /contas-fixas/mes/:id/pagar { valor_centavos?, data_pagamento? } -> vira despesa ou fatura paga
  router.post('/mes/:id/pagar', async (req, res) => {
    res.status(200).json(await servico.pagar(id(req), req.body ?? {}));
  });

  // POST /contas-fixas/mes/:id/pular -> 204 (ex.: não houve a conta neste mês)
  router.post('/mes/:id/pular', async (req, res) => {
    await servico.pular(id(req));
    res.status(204).end();
  });

  return router;
}

module.exports = { criarRotasContasFixas };
