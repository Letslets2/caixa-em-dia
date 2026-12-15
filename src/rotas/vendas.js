// rotas/vendas.js: a camada HTTP da importação das vendas das maquininhas.

const express = require('express');

function criarRotasVendas(servico) {
  const router = express.Router();

  // Os arquivos chegam em JSON, com o conteúdo em base64. Só estas rotas aceitam corpo grande
  // (até 15 MB: 10 arquivos de até 2 MB, mais o aumento do base64), e só DEPOIS do login:
  // ninguém sem token consegue mandar um corpo grande para o servidor ler.
  router.use(express.json({ limit: '15mb' }));

  // POST /vendas-maquininhas/previa: mostra o que seria importado, sem gravar nada.
  router.post('/previa', async (req, res) => {
    res.status(200).json(await servico.previa(req.body?.arquivos));
  });

  // POST /vendas-maquininhas: importa. Substitui o que já havia no período de cada relatório.
  router.post('/', async (req, res) => {
    res.status(200).json(await servico.importar(req.body?.arquivos));
  });

  // GET /vendas-maquininhas?mes=AAAA-MM: as vendas importadas do mês, por dia, máquina e forma.
  router.get('/', async (req, res) => {
    res.status(200).json(await servico.listarDoMes(req.query.mes));
  });

  return router;
}

module.exports = { criarRotasVendas };
