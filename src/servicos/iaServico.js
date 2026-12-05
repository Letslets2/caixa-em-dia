// iaServico.js: as funções de IA do sistema.
// A IA só SUGERE: nada aqui salva no banco. Quem salva é a pessoa, depois de conferir na tela.

const { ErroDeValidacao, ErroDaIA } = require('../erros');
const { hoje, mesAtual } = require('../utils/datas');
const { ESQUEMA_LANCAMENTO, montarPromptLancamento, normalizarLancamento } = require('../ia/lancamento');
const { ESQUEMA_RESUMO, PROMPT_RESUMO, temDados, montarFatos, conferirTexto, textoPadrao } = require('../ia/resumoMes');
const { somarMeses } = require('../../public/js/formatos');

const TAMANHO_MAXIMO_FRASE = 500;
const LIMITE_SUGESTOES = 30;

// provedor: o provedor de IA (Ollama de verdade, ou um falso nos testes). Pode não existir.
function criarIAServico({ provedor, despesasRepositorio, faturasRepositorio, resumoServico }) {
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

  // "Explicar o mês": o código calcula os fatos, a IA escreve e o código confere o texto.
  // Sempre responde: se a IA estiver desligada ou errar um número, usa o texto padrão.
  async function explicarMes(mes) {
    const resumo = await resumoServico.doMes(mes); // valida o mês (400 se inválido)
    const emAndamento = resumo.mes >= mesAtual();
    const anterior = emAndamento ? null : await resumoServico.doMes(somarMeses(resumo.mes, -1));
    const { fatos, permitidos } = montarFatos(resumo, anterior, { emAndamento });
    const padrao = (motivo) => ({ mes: resumo.mes, texto: textoPadrao(fatos, resumo), fonte: 'padrao', motivo });

    if (!temDados(resumo)) return padrao('mes_sem_lancamentos');
    if (!provedor) return padrao('ia_indisponivel');

    let resultado;
    try {
      resultado = await provedor.gerarJSON({ sistema: PROMPT_RESUMO, mensagem: JSON.stringify(fatos), esquema: ESQUEMA_RESUMO });
    } catch (erro) {
      if (erro instanceof ErroDaIA) return padrao('ia_indisponivel');
      throw erro;
    }

    const { dados, metricas } = resultado;
    const problema = conferirTexto(dados?.texto, fatos, permitidos);
    if (process.env.NODE_ENV !== 'test') {
      console.info(`[ia] explicar mês: ${metricas.modelo}, ${metricas.duracao_ms} ms, ${problema ? `RECUSADO (${problema})` : 'aprovado'}`);
    }
    if (problema) return { ...padrao('texto_recusado'), metricas };

    return { mes: resumo.mes, texto: dados.texto.trim(), fonte: 'ia', metricas };
  }

  return { status, interpretarLancamento, explicarMes };
}

module.exports = { criarIAServico };
