// iaServico.js: as funções de IA do sistema.
// A IA só SUGERE: nada aqui salva no banco. Quem salva é a pessoa, depois de conferir na tela.

const { ErroDeValidacao, ErroDaIA } = require('../erros');
const { hoje, mesAtual } = require('../utils/datas');
const { ESQUEMA_LANCAMENTO, montarPromptLancamento, normalizarLancamento } = require('../ia/lancamento');
const { ESQUEMA_RESUMO, PROMPT_RESUMO, temDados, montarFatos, conferirTexto, textoPadrao } = require('../ia/resumoMes');
const { somarMeses } = require('../../public/js/formatos');
const { executarAgente } = require('../ia/agente');
const {
  ESQUEMA_CLASSIFICACAO, PROMPT_CLASSIFICACAO, normalizarClassificacao, MAXIMO_PRODUTOS,
} = require('../ia/classificarProdutos');
const { criarFerramentas } = require('../ia/ferramentas');

const TAMANHO_MAXIMO_FRASE = 500;
const LIMITE_SUGESTOES = 30;
const TAMANHO_MAXIMO_PERGUNTA = 300;

// provedor: o provedor de IA (Ollama de verdade, ou um falso nos testes). Pode não existir.
function criarIAServico({
  provedor, despesasRepositorio, faturasRepositorio, resumoServico, contasAPagarServico, registrosRepositorio,
}) {
  const ferramentas = criarFerramentas({ resumoServico, contasAPagarServico, despesasRepositorio });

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

    return { ...normalizarLancamento(dados, dataHoje, texto), metricas };
  }

  // Produtos da nota fiscal que a memória e o NCM não classificaram: [{ numero, descricao }].
  // Devolve só sugestões conferidas; a pessoa revisa na tela antes de salvar.
  async function classificarProdutos(produtos) {
    if (!Array.isArray(produtos) || produtos.length === 0) {
      throw new ErroDeValidacao(['produtos deve ter pelo menos um produto']);
    }
    if (produtos.length > MAXIMO_PRODUTOS) {
      throw new ErroDeValidacao([`envie no máximo ${MAXIMO_PRODUTOS} produtos de cada vez`]);
    }
    const lista = produtos.map((p) => ({ numero: p?.numero, descricao: String(p?.descricao ?? '').slice(0, 120) }));
    if (lista.some((p) => !Number.isInteger(p.numero) || !p.descricao.trim())) {
      throw new ErroDeValidacao(['cada produto precisa de numero (inteiro) e descricao']);
    }
    exigirProvedor();

    const { dados, metricas } = await provedor.gerarJSON({
      sistema: PROMPT_CLASSIFICACAO,
      mensagem: JSON.stringify(lista),
      esquema: ESQUEMA_CLASSIFICACAO,
    });
    if (process.env.NODE_ENV !== 'test') console.info(`[ia] classificar ${lista.length} produtos: ${metricas.modelo}, ${metricas.duracao_ms} ms`);
    return { sugestoes: normalizarClassificacao(dados, lista.map((p) => p.numero)), metricas };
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

  // Agente: responde perguntas livres usando as ferramentas (só de leitura).
  // TODA pergunta fica registrada (ferramentas usadas, tempo, aprovada ou não), inclusive as que deram erro.
  async function perguntar(pergunta) {
    if (typeof pergunta !== 'string' || !pergunta.trim()) {
      throw new ErroDeValidacao(['pergunta é obrigatória']);
    }
    if (pergunta.length > TAMANHO_MAXIMO_PERGUNTA) {
      throw new ErroDeValidacao([`pergunta deve ter no máximo ${TAMANHO_MAXIMO_PERGUNTA} caracteres`]);
    }
    exigirProvedor();

    const inicio = Date.now();
    let resultado;
    try {
      resultado = await executarAgente({ provedor, ferramentas, pergunta: pergunta.trim(), dataHoje: hoje() });
    } catch (erro) {
      await registrosRepositorio.inserir({
        pergunta: pergunta.trim(), passos: [], situacao: 'erro', motivo: erro.message,
        modelo: provedor.modelo, duracao_ms: Date.now() - inicio, tokens: 0,
      });
      throw erro;
    }

    const { resposta, situacao, motivo, passos, metricas } = resultado;
    await registrosRepositorio.inserir({
      pergunta: pergunta.trim(), passos, resposta, situacao, motivo,
      modelo: metricas.modelo, duracao_ms: metricas.duracao_ms, tokens: metricas.tokens_gerados,
    });
    if (process.env.NODE_ENV !== 'test') {
      const usadas = passos.map((p) => p.ferramenta).join(', ') || 'nenhuma';
      console.info(`[ia] agente: ${situacao}${motivo ? ` (${motivo})` : ''}, ferramentas: ${usadas}, ${metricas.duracao_ms} ms`);
    }

    return {
      resposta,
      aprovada: situacao === 'aprovada',
      situacao,
      ferramentas_usadas: passos.map((p) => p.ferramenta),
      metricas,
    };
  }

  async function registros(limite) {
    const numero = limite === undefined ? 20 : Number(limite);
    if (!Number.isInteger(numero) || numero < 1) throw new ErroDeValidacao(['limite deve ser um número inteiro positivo']);
    return registrosRepositorio.listarRecentes(numero);
  }

  return { status, interpretarLancamento, classificarProdutos, explicarMes, perguntar, registros };
}

module.exports = { criarIAServico };
