// rotas/login.js: troca a senha por um token de acesso.

const express = require('express');
const { rateLimit } = require('express-rate-limit');

const QUINZE_MINUTOS = 15 * 60 * 1000;

function criarRotasLogin(autenticacaoServico) {
  const router = express.Router();

  // Limite de tentativas: no máximo 5 senhas ERRADAS a cada 15 minutos por endereço (IP).
  // Dificulta quem tenta adivinhar a senha testando várias. Logins certos não contam.
  // Passou do limite: 429 (Too Many Requests).
  const limitarTentativas = rateLimit({
    windowMs: QUINZE_MINUTOS,
    limit: 5,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { erro: 'Muitas tentativas de login. Espere 15 minutos e tente de novo.' },
  });

  // POST /login { "senha": "..." } -> 200 { token }
  router.post('/', limitarTentativas, async (req, res) => {
    res.status(200).json(await autenticacaoServico.entrar(req.body?.senha));
  });

  return router;
}

module.exports = { criarRotasLogin };
