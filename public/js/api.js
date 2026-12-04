// api.js: fala com a API do Caixa em Dia, sempre mandando o token de login.

(function (raiz) {
  const CHAVE_TOKEN = 'caixa-em-dia:token';

  // Erro com a mensagem da API e a lista de problemas (quando é erro de validação).
  class ErroDaApi extends Error {
    constructor(status, corpo) {
      super(corpo?.erro || 'Não foi possível falar com o sistema');
      this.status = status;
      this.detalhes = corpo?.detalhes || [];
    }
  }

  const Api = {
    // Chamado quando o login vence ou o token é recusado (a tela volta para o login).
    aoPerderLogin: () => {},

    estaLogado() {
      return Boolean(localStorage.getItem(CHAVE_TOKEN));
    },

    sair() {
      localStorage.removeItem(CHAVE_TOKEN);
    },

    async entrar(senha) {
      const { corpo } = await this.chamar('POST', '/login', { senha });
      localStorage.setItem(CHAVE_TOKEN, corpo.token);
    },

    // Faz a requisição e devolve { status, corpo }. Lança ErroDaApi se a resposta for de erro.
    async chamar(metodo, rota, dados) {
      const cabecalhos = {};
      const token = localStorage.getItem(CHAVE_TOKEN);
      if (token) cabecalhos.Authorization = `Bearer ${token}`;
      if (dados !== undefined) cabecalhos['Content-Type'] = 'application/json';

      let resposta;
      try {
        resposta = await fetch(rota, {
          method: metodo,
          headers: cabecalhos,
          body: dados === undefined ? undefined : JSON.stringify(dados),
        });
      } catch {
        throw new ErroDaApi(0, { erro: 'Sem conexão com o sistema. Confira a internet e tente de novo.' });
      }

      const corpo = resposta.status === 204 ? null : await resposta.json().catch(() => null);

      if (resposta.status === 401 && rota !== '/login') {
        this.sair();
        this.aoPerderLogin();
      }
      if (!resposta.ok) {
        throw new ErroDaApi(resposta.status, corpo);
      }
      return { status: resposta.status, corpo };
    },
  };

  raiz.Api = Api;
})(this);
