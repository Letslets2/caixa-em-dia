// rotas/importarFatura.js: importação da fatura do cartão em PDF (prévia e confirmação).

const express = require('express');

function criarRotasImportarFatura(servico) {
  const router = express.Router();

  // O PDF chega em base64 (uma fatura tem uns 300 KB). Limite maior só aqui, depois do login.
  router.use(express.json({ limit: '6mb' }));

  // POST /importar-fatura/previa { arquivo } -> compras com a categoria sugerida, sem gravar.
  router.post('/previa', async (req, res) => {
    res.status(200).json(await servico.previa(req.body?.arquivo));
  });

  // POST /importar-fatura { arquivo, conta_fixa_id | cartao, decisoes } -> importa.
  router.post('/', async (req, res) => {
    const { arquivo, ...dados } = req.body ?? {};
    res.status(200).json(await servico.importar(arquivo, dados));
  });

  return router;
}

module.exports = { criarRotasImportarFatura };
