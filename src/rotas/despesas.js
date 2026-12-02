// rotas/despesas.js: a camada HTTP de despesas.
//
// As rotas só fazem três coisas: ler a requisição, chamar o serviço e devolver a resposta.
// Regras do negócio ficam no serviço; SQL fica no repositório.
// Se o serviço lançar um erro, o Express 5 o envia sozinho para o tratador central do app.js.

const express = require('express');
const { ErroDeValidacao } = require('../erros');

// O id da URL chega como texto ("7"); só aceitamos números inteiros positivos.
function lerId(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ErroDeValidacao(['id deve ser um número inteiro positivo']);
  }
  return id;
}

function criarRotasDespesas(servico) {
  const router = express.Router();

  // POST /despesas: cadastra uma despesa -> 201 Created
  router.post('/', async (req, res) => {
    const despesa = await servico.cadastrar(req.body ?? {});
    res.status(201).json(despesa);
  });

  // GET /despesas?status=pendente|paga: lista as despesas -> 200
  router.get('/', async (req, res) => {
    res.status(200).json(await servico.listar(req.query.status));
  });

  // GET /despesas/:id: mostra uma despesa -> 200
  router.get('/:id', async (req, res) => {
    res.status(200).json(await servico.buscar(lerId(req)));
  });

  // PATCH /despesas/:id/pagar: marca como paga -> 200
  router.patch('/:id/pagar', async (req, res) => {
    res.status(200).json(await servico.pagar(lerId(req), req.body?.data_pagamento));
  });

  // DELETE /despesas/:id: apaga -> 204 No Content
  router.delete('/:id', async (req, res) => {
    await servico.apagar(lerId(req));
    res.status(204).end();
  });

  return router;
}

module.exports = { criarRotasDespesas };
