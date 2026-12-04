// provedorFalso.js: provedor de IA FALSO para os testes.
// Tem o mesmo formato do provedor do Ollama, mas devolve respostas prontas.
// Assim os testes (e o CI no GitHub) não dependem de um modelo de IA de verdade.

function criarProvedorFalso({ resposta = {}, erro = null, disponivel = true } = {}) {
  const chamadas = [];
  return {
    nome: 'falso',
    modelo: 'modelo-falso',
    chamadas, // os testes conferem o que foi enviado para a "IA"
    async gerarJSON(pedido) {
      chamadas.push(pedido);
      if (erro) throw erro;
      return { dados: resposta, metricas: { modelo: 'modelo-falso', duracao_ms: 1, tokens_gerados: 1 } };
    },
    async estaDisponivel() {
      return disponivel;
    },
  };
}

module.exports = { criarProvedorFalso };
