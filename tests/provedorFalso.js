// provedorFalso.js: provedor de IA FALSO para os testes.
// Tem o mesmo formato do provedor do Ollama, mas devolve respostas prontas.
// Assim os testes (e o CI no GitHub) não dependem de um modelo de IA de verdade.

// respostas: lista de respostas, uma por chamada, em ordem (para simular os passos do agente).
function criarProvedorFalso({ resposta = {}, respostas = null, erro = null, disponivel = true } = {}) {
  const chamadas = [];
  return {
    nome: 'falso',
    modelo: 'modelo-falso',
    chamadas, // os testes conferem o que foi enviado para a "IA"
    async gerarJSON(pedido) {
      chamadas.push(pedido);
      if (erro) throw erro;
      const dados = respostas ? respostas[chamadas.length - 1] ?? respostas.at(-1) : resposta;
      // Copia a conversa: o agente continua mexendo na mesma lista depois desta chamada.
      if (pedido.mensagens) chamadas[chamadas.length - 1] = { ...pedido, mensagens: [...pedido.mensagens] };
      return { dados, metricas: { modelo: 'modelo-falso', duracao_ms: 1, tokens_gerados: 1 } };
    },
    async estaDisponivel() {
      return disponivel;
    },
  };
}

module.exports = { criarProvedorFalso };
