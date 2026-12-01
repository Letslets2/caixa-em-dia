// app.js: DEFINE o que a API faz (as rotas).
// Não liga o servidor; isso fica no server.js. Assim os testes usam o app sem abrir uma porta.
//
// criarApp recebe o banco de fora (injeção de dependência):
// o server.js passa o banco real e os testes passam um banco em memória.

const express = require('express');
const { criarRotasDespesas } = require('./rotas/despesas');

function criarApp({ db }) {
  const app = express();

  // Permite que a API entenda requisições com corpo em JSON (ex.: ao cadastrar uma despesa).
  app.use(express.json());

  // Rota de saúde: responde se a API está no ar.
  // Sistemas de monitoramento chamam essa rota de tempos em tempos.
  app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // Todas as rotas que começam com /despesas ficam no arquivo rotas/despesas.js.
  app.use('/despesas', criarRotasDespesas(db));

  // Qualquer rota que não foi definida acima cai aqui: 404 (não encontrado).
  app.use((req, res) => {
    res.status(404).json({ erro: 'Rota não encontrada' });
  });

  return app;
}

module.exports = { criarApp };
