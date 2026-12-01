// app.js: DEFINE o que a API faz (as rotas).
// Não liga o servidor; isso fica no server.js. Assim os testes usam o app sem abrir uma porta.

const express = require('express');

const app = express();

// Permite que a API entenda requisições com corpo em JSON (ex.: ao cadastrar uma despesa).
app.use(express.json());

// Rota de saúde: responde se a API está no ar.
// Sistemas de monitoramento chamam essa rota de tempos em tempos.
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Qualquer rota que não foi definida acima cai aqui: 404 (não encontrado).
app.use((req, res) => {
  res.status(404).json({ erro: 'Rota não encontrada' });
});

module.exports = app;
