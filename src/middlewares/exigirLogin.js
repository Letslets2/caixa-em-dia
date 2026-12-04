// exigirLogin.js: middleware que tranca as rotas.
// Roda ANTES das rotas protegidas: se não houver um token válido no cabeçalho
// "Authorization: Bearer <token>", a requisição para aqui com 401.

const { ErroNaoAutorizado } = require('../erros');

function criarExigirLogin(autenticacaoServico) {
  return (req, res, next) => {
    const [tipo, token] = (req.headers.authorization ?? '').split(' ');
    if (tipo !== 'Bearer' || !token) {
      throw new ErroNaoAutorizado('Faça login para continuar');
    }
    autenticacaoServico.verificarToken(token); // lança 401 se for inválido ou vencido
    next();
  };
}

module.exports = { criarExigirLogin };
