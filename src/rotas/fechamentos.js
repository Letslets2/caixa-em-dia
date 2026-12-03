// rotas/fechamentos.js: a camada HTTP do fechamento de caixa.

const express = require('express');

function criarRotasFechamentos(servico) {
  const router = express.Router();

  // PUT /fechamentos/:data: registra ou corrige o caixa do dia.
  // PUT é idempotente: enviar o mesmo pedido duas vezes deixa o dia com os mesmos valores,
  // sem criar um segundo fechamento. Responde 201 se criou e 200 se atualizou.
  router.put('/:data', async (req, res) => {
    const { fechamento, criado } = await servico.salvar(req.params.data, req.body ?? {});
    res.status(criado ? 201 : 200).json(fechamento);
  });

  // GET /fechamentos?mes=AAAA-MM: lista os fechamentos do mês (padrão: mês atual).
  router.get('/', async (req, res) => {
    res.status(200).json(await servico.listarDoMes(req.query.mes));
  });

  return router;
}

module.exports = { criarRotasFechamentos };
