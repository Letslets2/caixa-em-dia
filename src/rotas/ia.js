// rotas/ia.js: funções de IA. Exigem login, como o resto da API.

const express = require('express');

function criarRotasIA(servico) {
  const router = express.Router();

  // GET /ia/status -> { disponivel, modelo } (a tela esconde os botões de IA se estiver desligada)
  router.get('/status', async (req, res) => {
    res.status(200).json(await servico.status());
  });

  // POST /ia/interpretar { texto } -> { proposta, avisos, metricas }
  // NÃO salva nada: devolve uma proposta para a pessoa conferir no formulário.
  router.post('/interpretar', async (req, res) => {
    res.status(200).json(await servico.interpretarLancamento(req.body?.texto));
  });

  return router;
}

module.exports = { criarRotasIA };
