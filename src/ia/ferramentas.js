// ferramentas.js: as funções do sistema que o agente de IA pode usar para responder perguntas.
//
// Regras:
// - Todas são SÓ DE LEITURA: o agente não tem como salvar, pagar ou apagar nada.
// - Os parâmetros que a IA escolheu são CONFERIDOS aqui (mês válido, categoria existente...).
// - Os valores voltam já formatados em R$, calculados pelo sistema. A IA só copia;
//   e cada valor entra na lista de "permitidos", usada para conferir a resposta final.

const { TODAS_AS_CATEGORIAS } = require('../db');
const { ErroDeValidacao } = require('../erros');
const { mesAtual, ehMesValido } = require('../utils/datas');
const { centavosParaReais, dataParaBr, mesParaBr } = require('../../public/js/formatos');

const LIMITE_ITENS = 10; // listas curtas: a IA lê mais rápido e erra menos
const TAMANHO_MAXIMO_NOME = 100;

// Descrição das ferramentas para o prompt da IA.
const DESCRICAO_FERRAMENTAS = `- resumo_do_mes (usa: mes): quanto entrou, quanto saiu com o comércio, lucro ou prejuízo do comércio, gastos pessoais (da casa), saldo do mês e as saídas por categoria (inclusive as taxas das maquininhas).
- contas_a_pagar (não usa parâmetros): boletos e faturas que ainda não foram pagos, com vencimento e situação.
- buscar_despesas (usa: mes; opcionais: categoria, estabelecimento): total, quantidade, totais por lugar e por categoria, e a lista das despesas do mês que batem com o filtro. Para comparar lugares ou categorias, use sem filtro e veja os totais.`;

const NOMES_FERRAMENTAS = ['resumo_do_mes', 'contas_a_pagar', 'buscar_despesas'];

// Formata em R$ e guarda o número como "permitido" na resposta.
function criarFormatador() {
  const permitidos = new Set();
  const reais = (centavos) => {
    const texto = centavosParaReais(Math.abs(centavos));
    permitidos.add(texto.replace('R$ ', ''));
    return texto;
  };
  return { reais, permitidos };
}

function lerMes(mes) {
  if (mes === undefined || mes === null || mes === '') return mesAtual();
  if (!ehMesValido(mes)) throw new ErroDeValidacao([`mes inválido: "${mes}" (use AAAA-MM)`]);
  return mes;
}

function lerCategoria(categoria) {
  if (!categoria) return null;
  if (!TODAS_AS_CATEGORIAS.includes(categoria)) {
    throw new ErroDeValidacao([`categoria inválida: "${categoria}" (use: ${TODAS_AS_CATEGORIAS.join(', ')})`]);
  }
  return categoria;
}

function lerNome(nome) {
  if (typeof nome !== 'string' || !nome.trim()) return null;
  return nome.trim().slice(0, TAMANHO_MAXIMO_NOME);
}

// Soma as despesas por um campo, do maior para o menor total: { "Atacado Exemplo": "R$ 963,00", ... }
function somarPor(despesas, campo, reais) {
  const totais = new Map();
  for (const d of despesas) totais.set(d[campo], (totais.get(d[campo]) ?? 0) + d.valor_centavos);
  return Object.fromEntries([...totais].sort((a, b) => b[1] - a[1]).slice(0, LIMITE_ITENS).map(([nome, total]) => [nome, reais(total)]));
}

function criarFerramentas({ resumoServico, contasAPagarServico, despesasRepositorio }) {
  async function resumo_do_mes({ mes }) {
    const resumo = await resumoServico.doMes(lerMes(mes));
    const { reais, permitidos } = criarFormatador();
    const porCategoria = (tipo) => Object.fromEntries(
      Object.entries(resumo.saidas_por_categoria[tipo]).map(([categoria, total]) => [categoria, reais(total)]),
    );
    const dados = {
      mes: mesParaBr(resumo.mes),
      mes_em_andamento: resumo.mes >= mesAtual(),
      entrou: reais(resumo.entradas_centavos),
      saiu_com_o_comercio: reais(resumo.saidas_por_tipo.trabalho),
      resultado_do_comercio: resumo.lucro_centavos < 0 ? 'prejuízo' : 'lucro',
      valor_do_resultado: reais(resumo.lucro_centavos),
      gastos_pessoais: reais(resumo.saidas_por_tipo.pessoal),
      saldo_do_mes: resumo.saldo_centavos < 0 ? `negativo em ${reais(resumo.saldo_centavos)}` : reais(resumo.saldo_centavos),
      saidas_do_comercio_por_categoria: porCategoria('trabalho'),
      gastos_pessoais_por_categoria: porCategoria('pessoal'),
    };
    return { dados, permitidos };
  }

  async function contas_a_pagar() {
    const { total_centavos, vencidas, vencem_em_breve, contas } = await contasAPagarServico.listar();
    const { reais, permitidos } = criarFormatador();
    const situacoes = { vencida: 'VENCIDA', vence_em_breve: 'vence em até 7 dias', em_dia: 'em dia' };
    const dados = {
      total_a_pagar: reais(total_centavos),
      quantidade: contas.length,
      vencidas,
      vencem_em_ate_7_dias: vencem_em_breve,
      // Cada conta vem como uma frase pronta, com valor e vencimento: nos testes com o modelo real,
      // com campos separados a IA listava as contas sem dizer o valor; frase pronta ela copia inteira.
      contas: contas.slice(0, LIMITE_ITENS).map((conta) => (
        `${conta.descricao}: ${conta.valor_centavos == null ? 'valor ainda não informado' : reais(conta.valor_centavos)}, `
        + `${conta.sem_data ? `até ${dataParaBr(conta.vencimento)} (sem dia certo)` : `vencimento ${dataParaBr(conta.vencimento)}`}`
        + ` (${situacoes[conta.situacao]})`
      )),
    };
    return { dados, permitidos };
  }

  // Trabalha com os ITENS das despesas: uma nota dividida entre Alimentos e Bebidas conta
  // a parte de cada categoria no lugar certo.
  async function buscar_despesas({ mes, categoria, estabelecimento }) {
    const filtro = { mes: lerMes(mes), categoria: lerCategoria(categoria), estabelecimento: lerNome(estabelecimento) };
    const despesas = await despesasRepositorio.buscarItensNoMes(filtro);
    const { reais, permitidos } = criarFormatador();
    const dados = {
      mes_em_andamento: filtro.mes >= mesAtual(),
      filtro: {
        mes: mesParaBr(filtro.mes),
        ...(filtro.categoria && { categoria: filtro.categoria }),
        ...(filtro.estabelecimento && { estabelecimento: filtro.estabelecimento }),
      },
      total: reais(despesas.reduce((soma, d) => soma + d.valor_centavos, 0)),
      quantidade: new Set(despesas.map((d) => d.despesa_id)).size,
      // Totais já somados pelo código: para comparar ("onde comprei mais?") a IA não precisa fazer conta.
      total_por_lugar: somarPor(despesas, 'estabelecimento', reais),
      total_por_categoria: somarPor(despesas, 'categoria', reais),
      despesas: despesas.slice(0, LIMITE_ITENS).map((d) => ({
        data: dataParaBr(d.data_compra),
        descricao: d.descricao,
        onde: d.estabelecimento,
        categoria: d.categoria,
        tipo: d.tipo,
        valor: reais(d.valor_centavos),
      })),
    };
    if (despesas.length > LIMITE_ITENS) dados.observacao = `mostrando as ${LIMITE_ITENS} mais recentes`;
    return { dados, permitidos };
  }

  return { resumo_do_mes, contas_a_pagar, buscar_despesas };
}

module.exports = { criarFerramentas, DESCRICAO_FERRAMENTAS, NOMES_FERRAMENTAS };
