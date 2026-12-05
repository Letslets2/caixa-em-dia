// provedorOllama.js: fala com o Ollama, que roda o modelo de IA no próprio computador.
//
// Todo "provedor de IA" do sistema segue o mesmo formato (uma interface):
//   gerarJSON({ sistema, mensagem, esquema }) -> { dados, metricas }
//     (ou com "mensagens" no lugar de "mensagem": a conversa inteira, usada pelo agente)
//   estaDisponivel() -> true/false
// Assim, trocar o Ollama por outro serviço mexeria só neste arquivo,
// e os testes usam um provedor FALSO com o mesmo formato (sem precisar de IA de verdade).

const { ErroDaIA } = require('../erros');

const URL_PADRAO = 'http://127.0.0.1:11434';

function criarProvedorOllama({ url = URL_PADRAO, modelo, tempoLimiteMs = 120000 }) {
  // Chama o Ollama cancelando se passar do tempo limite (o modelo roda no processador e pode demorar).
  async function chamar(caminho, opcoes, limiteMs) {
    const controle = new AbortController();
    const temporizador = setTimeout(() => controle.abort(), limiteMs);
    try {
      return await fetch(`${url}${caminho}`, { ...opcoes, signal: controle.signal });
    } finally {
      clearTimeout(temporizador);
    }
  }

  // Pede uma resposta em JSON no formato do "esquema" (JSON Schema).
  // O Ollama usa o esquema para OBRIGAR o modelo a responder exatamente nesse formato.
  async function gerarJSON({ sistema, mensagem, mensagens = [{ role: 'user', content: mensagem }], esquema }) {
    let resposta;
    try {
      resposta = await chamar('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelo,
          stream: false,
          keep_alive: '30m', // mantém o modelo na memória: carregar do disco é a parte mais lenta
          format: esquema,
          think: false, // modelos que "pensam em voz alta" ficariam bem mais lentos; aqui não precisa
          options: { temperature: 0 }, // 0 = respostas mais previsíveis (sem "criatividade")
          messages: [{ role: 'system', content: sistema }, ...mensagens],
        }),
      }, tempoLimiteMs);
    } catch (erro) {
      throw new ErroDaIA(erro.name === 'AbortError'
        ? 'A IA demorou demais para responder. Tente de novo ou preencha os campos.'
        : 'A IA está desligada. Preencha os campos normalmente.');
    }

    if (!resposta.ok) {
      throw new ErroDaIA(`A IA não conseguiu responder (Ollama: ${resposta.status}).`);
    }

    const corpo = await resposta.json();
    let dados;
    try {
      dados = JSON.parse(corpo.message.content);
    } catch {
      throw new ErroDaIA('A IA respondeu num formato inesperado. Tente de novo.');
    }

    return {
      dados,
      metricas: {
        modelo,
        duracao_ms: Math.round((corpo.total_duration ?? 0) / 1e6), // o Ollama mede em nanossegundos
        tokens_gerados: corpo.eval_count ?? 0,
      },
    };
  }

  // A IA está ligada e o modelo está baixado? (a tela usa isso para mostrar ou esconder o botão)
  async function estaDisponivel() {
    try {
      const resposta = await chamar('/api/tags', {}, 2000);
      if (!resposta.ok) return false;
      const { models = [] } = await resposta.json();
      return models.some((m) => m.name === modelo || m.name === `${modelo}:latest`);
    } catch {
      return false;
    }
  }

  return { nome: 'ollama', modelo, gerarJSON, estaDisponivel };
}

module.exports = { criarProvedorOllama };
