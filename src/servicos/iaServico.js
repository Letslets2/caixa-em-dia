// iaServico.js: as funções de IA do sistema.
// A IA só SUGERE: nada aqui salva no banco. Quem salva é a pessoa, depois de conferir na tela.

const { ErroDeValidacao, ErroDaIA } = require('../erros');
const { hoje } = require('../utils/datas');
const { ESQUEMA_LANCAMENTO, montarPromptLancamento, normalizarLancamento } = require('../ia/lancamento');

const TAMANHO_MAXIMO_FRASE = 500;
const LIMITE_SUGESTOES = 30;

// provedor: o provedor de IA (Ollama de verdade, ou um falso nos testes). Pode não existir.
function criarIAServico({ provedor, despesasRepositorio, faturasRepositorio }) {
  function exigirProvedor() {
    if (!provedor) throw new ErroDaIA('A IA não está configurada neste servidor.');
  }

  async function status() {
    if (!provedor) return { disponivel: false };
    return { disponivel: await provedor.estaDisponivel(), modelo: provedor.modelo };
  }

  // Nomes já usados, para a IA escrever igual (ex.: "Cartão Atacado" e não "cartão do atacado").
  async function nomesConhecidos() {
    const [despesas, faturas] = await Promise.all([despesasRepositorio.listar(), faturasRepositorio.listar()]);
    const unicos = (lista) => [...new Set(lista.filter(Boolean))].slice(0, LIMITE_SUGESTOES);
    return {
      estabelecimentos: unicos(despesas.map((d) => d.estabelecimento)),
      cartoes: unicos([...despesas, ...faturas].map((d) => d.cartao)),
    };
  }

  async function interpretarLancamento(texto) {
    if (typeof texto !== 'string' || !texto.trim()) {
      throw new ErroDeValidacao(['texto é obrigatório']);
    }
    if (texto.length > TAMANHO_MAXIMO_FRASE) {
      throw new ErroDeValidacao([`texto deve ter no máximo ${TAMANHO_MAXIMO_FRASE} caracteres`]);
    }
    exigirProvedor();

    const dataHoje = hoje();
    const { dados, metricas } = await provedor.gerarJSON({
      sistema: montarPromptLancamento({ dataHoje, ...(await nomesConhecidos()) }),
      mensagem: texto.trim(),
      esquema: ESQUEMA_LANCAMENTO,
    });

    // Log simples para acompanhar a IA (tempo e tamanho da resposta). Sem o texto: pode ter dados do negócio.
    if (process.env.NODE_ENV !== 'test') console.info(`[ia] interpretar: ${metricas.modelo}, ${metricas.duracao_ms} ms, ${metricas.tokens_gerados} tokens`);

    return { ...normalizarLancamento(dados, dataHoje), metricas };
  }

  return { status, interpretarLancamento };
}

module.exports = { criarIAServico };
