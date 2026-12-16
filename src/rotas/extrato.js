// rotas/extrato.js: importação do extrato da conta do banco (prévia e confirmação).

const express = require('express');

function criarRotasExtrato(servico) {
  const router = express.Router();

  // O extrato chega em base64 (um mês tem uns 30 KB). Limite maior só aqui, depois do login.
  router.use(express.json({ limit: '5mb' }));

  // POST /extrato/previa { arquivo } -> o que cada lançamento seria, sem gravar nada.
  router.post('/previa', async (req, res) => {
    res.status(200).json(await servico.previa(req.body?.arquivo));
  });

  // POST /extrato { arquivo, decisoes: [{ indice, acao, ... }] } -> importa.
  router.post('/', async (req, res) => {
    res.status(200).json(await servico.importar(req.body?.arquivo, req.body?.decisoes));
  });

  return router;
}

module.exports = { criarRotasExtrato };
