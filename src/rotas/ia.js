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

  // POST /ia/classificar-produtos { produtos: [{ numero, descricao }] } -> { sugestoes, metricas }
  // Para os produtos da nota fiscal sem sugestão. Não salva nada.
  router.post('/classificar-produtos', async (req, res) => {
    res.status(200).json(await servico.classificarProdutos(req.body?.produtos));
  });

  // GET /ia/resumo?mes=AAAA-MM -> { mes, texto, fonte: 'ia' | 'padrao', motivo?, metricas? }
  // Os números são calculados pelo sistema; a IA só escreve o texto, que é conferido.
  router.get('/resumo', async (req, res) => {
    res.status(200).json(await servico.explicarMes(req.query.mes));
  });

  // POST /ia/perguntar { pergunta } -> { resposta, aprovada, situacao, ferramentas_usadas, metricas }
  // O agente consulta o sistema com ferramentas SÓ DE LEITURA e a resposta é conferida.
  router.post('/perguntar', async (req, res) => {
    res.status(200).json(await servico.perguntar(req.body?.pergunta));
  });

  // GET /ia/registros?limite=20 -> o que o agente fez em cada pergunta (mais recentes primeiro)
  router.get('/registros', async (req, res) => {
    res.status(200).json(await servico.registros(req.query.limite));
  });

  return router;
}

module.exports = { criarRotasIA };
