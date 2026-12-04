// erros.js: tipos de erro do sistema.
//
// Cada erro "sabe" o seu status HTTP. O serviço só lança o erro certo
// (ex.: throw new ErroNaoEncontrado(...)) e o tratador central do app.js
// transforma isso na resposta HTTP. Assim o serviço não precisa conhecer HTTP.

class ErroDaAplicacao extends Error {
  constructor(mensagem, status) {
    super(mensagem);
    this.status = status;
  }
}

// 400: os dados enviados estão errados. Traz a lista de problemas encontrados.
class ErroDeValidacao extends ErroDaAplicacao {
  constructor(detalhes) {
    super('Dados inválidos', 400);
    this.detalhes = detalhes;
  }
}

// 401: falta login, a senha está errada ou o token é inválido/vencido.
// (403 seria "sei quem você é, mas você não tem permissão"; aqui só existe um usuário.)
class ErroNaoAutorizado extends ErroDaAplicacao {
  constructor(mensagem) {
    super(mensagem, 401);
  }
}

// 404: o que foi pedido não existe.
class ErroNaoEncontrado extends ErroDaAplicacao {
  constructor(mensagem) {
    super(mensagem, 404);
  }
}

// 409: o pedido conflita com o estado atual (ex.: pagar algo já pago).
class ErroDeConflito extends ErroDaAplicacao {
  constructor(mensagem) {
    super(mensagem, 409);
  }
}

// 503: a IA (Ollama) está desligada, demorou demais ou respondeu algo inválido.
// O resto do sistema continua funcionando normalmente sem ela.
class ErroDaIA extends ErroDaAplicacao {
  constructor(mensagem) {
    super(mensagem, 503);
  }
}

module.exports = {
  ErroDaAplicacao, ErroDeValidacao, ErroNaoAutorizado, ErroNaoEncontrado, ErroDeConflito, ErroDaIA,
};
