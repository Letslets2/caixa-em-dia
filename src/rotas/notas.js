// rotas/notas.js: a camada HTTP da importação da nota fiscal do mercado.

const express = require('express');

function criarRotasNotas(servico) {
  const router = express.Router();

  // A página da nota chega em base64 (uns 550 KB). Limite maior só aqui, e só depois do login.
  router.use(express.json({ limit: '5mb' }));

  // POST /notas/previa: lê a nota e sugere as categorias, sem gravar nada.
  router.post('/previa', async (req, res) => {
    res.status(200).json(await servico.previa(req.body?.arquivo));
  });

  // POST /notas: grava a nota como uma despesa dividida por categoria.
  router.post('/', async (req, res) => {
    res.status(201).json(await servico.salvar(req.body ?? {}));
  });

  return router;
}

module.exports = { criarRotasNotas };
