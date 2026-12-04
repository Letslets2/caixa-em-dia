// autenticacaoServico.js: confere a senha e cria/verifica o token de acesso.
//
// - A senha NUNCA fica guardada: só o hash bcrypt dela (vem da configuração, arquivo .env).
//   O bcrypt é lento de propósito e usa um "salt" aleatório, então descobrir a senha
//   a partir do hash fica inviável.
// - Depois do login, a API entrega um token JWT assinado com um segredo que só o servidor
//   conhece. Se alguém alterar o token, a assinatura não confere e ele é recusado.

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { ErroNaoAutorizado } = require('../erros');

const TAMANHO_MINIMO_SEGREDO = 32;

function criarAutenticacaoServico({ senhaHash, segredo, validade = '30d' }) {
  // Falha cedo: sem configuração, o sistema NÃO pode funcionar (ficaria aberto sem senha).
  if (typeof senhaHash !== 'string' || !senhaHash.startsWith('$2')) {
    throw new Error('Configuração ausente: SENHA_HASH deve ser um hash bcrypt (rode "npm run gerar-hash").');
  }
  if (typeof segredo !== 'string' || segredo.length < TAMANHO_MINIMO_SEGREDO) {
    throw new Error(`Configuração ausente: JWT_SEGREDO deve ter pelo menos ${TAMANHO_MINIMO_SEGREDO} caracteres.`);
  }

  // Confere a senha e devolve um token novo. A mensagem de erro é sempre a mesma,
  // para não dar pistas a quem está tentando adivinhar.
  async function entrar(senha) {
    const senhaConfere = typeof senha === 'string' && await bcrypt.compare(senha, senhaHash);
    if (!senhaConfere) {
      throw new ErroNaoAutorizado('Senha incorreta');
    }
    const token = jwt.sign({ sub: 'comercio' }, segredo, { algorithm: 'HS256', expiresIn: validade });
    return { token };
  }

  // Confere a assinatura e a validade do token. Fixar o algoritmo impede que alguém
  // mande um token "sem assinatura" (alg: none) ou com outro algoritmo.
  function verificarToken(token) {
    try {
      return jwt.verify(token, segredo, { algorithms: ['HS256'] });
    } catch (erro) {
      const mensagem = erro.name === 'TokenExpiredError'
        ? 'Login expirado, entre de novo'
        : 'Token inválido';
      throw new ErroNaoAutorizado(mensagem);
    }
  }

  return { entrar, verificarToken };
}

module.exports = { criarAutenticacaoServico };
