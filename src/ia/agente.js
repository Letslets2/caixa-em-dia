// agente.js: o agente que responde perguntas sobre as finanças ("quanto gastei com bebida em novembro?").
//
// Como funciona (um laço de "decidir -> executar -> olhar o resultado"):
// 1. A IA lê a pergunta e responde, num formato fixo (JSON Schema), qual FERRAMENTA quer usar.
// 2. O código confere os parâmetros, executa a ferramenta e devolve o resultado para a IA.
// 3. A IA usa outra ferramenta ou escreve a resposta final.
//
// Por que JSON Schema e não o "tool calling" nativo do Ollama? Testado com o qwen3:4b:
// com ferramentas nativas, o modelo "pensa em voz alta" mesmo com think: false
// (quase 5 minutos numa pergunta). Com o formato fixo, cada passo leva segundos.
//
// Proteções: limite de passos, parâmetros conferidos pelas ferramentas (todas só de leitura)
// e conferência da resposta: todo valor em R$ precisa ter vindo de uma ferramenta.

const { TODAS_AS_CATEGORIAS } = require('../db');
const { ErroDeValidacao } = require('../erros');
const { mesParaBr, somarMeses } = require('../../public/js/formatos');
const { DESCRICAO_FERRAMENTAS, NOMES_FERRAMENTAS } = require('./ferramentas');

const MAXIMO_FERRAMENTAS = 3; // consultas por pergunta (evita laço infinito e espera longa)
const TAMANHO_MAXIMO_RESPOSTA = 600;
const DIAS_DA_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const RESPOSTA_RECUSADA = 'Não consegui conferir essa resposta com os números do sistema. Tente perguntar de outro jeito.';
const AVISO_MES_EM_ANDAMENTO = '(Números até hoje: o mês ainda não acabou.)';
const RESPOSTA_LIMITE = 'Não consegui responder em poucos passos. Tente uma pergunta mais direta, '
  + 'como "quanto gastei com bebidas em novembro?".';

// Formato de CADA passo da IA. Campos "planos" (sem objetos dentro): modelos pequenos erram menos.
const ESQUEMA_PASSO = {
  type: 'object',
  properties: {
    acao: { type: 'string', enum: ['usar_ferramenta', 'responder'] },
    ferramenta: { type: 'string', enum: [...NOMES_FERRAMENTAS, ''] },
    mes: { type: 'string' },
    categoria: { type: 'string', enum: [...TODAS_AS_CATEGORIAS, ''] },
    estabelecimento: { type: 'string' },
    resposta: { type: 'string' },
  },
  required: ['acao', 'ferramenta', 'mes', 'categoria', 'estabelecimento', 'resposta'],
};

function montarPromptAgente(dataHoje) {
  const diaDaSemana = DIAS_DA_SEMANA[new Date(`${dataHoje}T12:00:00`).getDay()];
  const mes = dataHoje.slice(0, 7);
  const mesPassado = somarMeses(mes, -1);
  return `Você é o assistente financeiro de um pequeno bar/restaurante e responde perguntas sobre as finanças usando as ferramentas do sistema.
O sistema registra os gastos do comércio (trabalho) e também os gastos pessoais da família (casa), pagos com o dinheiro do comércio.
Hoje é ${diaDaSemana}, ${dataHoje}. Este mês: ${mes} (${mesParaBr(mes)}). Mês passado: ${mesPassado} (${mesParaBr(mesPassado)}).

Ferramentas:
${DESCRICAO_FERRAMENTAS}

Categorias do comércio: Alimentos (carne, frango, verdura, arroz), Bebidas (cerveja, refrigerante, água), Quentinhas (embalagens de quentinha),
Descartáveis (copos, guardanapos, sacolas), Gás (botijão), Limpeza, Internet, Taxas e impostos (MEI), Banco (tarifas, juros e empréstimo), Outros.
Taxas das maquininhas (Stone, Getnet): também é despesa do comércio, mas só aparece no resumo_do_mes, nas saídas por categoria.
Categorias pessoais: Moradia (condomínio), Contas da casa (luz, gás, internet, celular), Mercado da casa, Farmácia e saúde,
Transporte e combustível (gasolina), Lazer, Pets, Outros.

A cada passo, responda o JSON:
- Para buscar dados: acao "usar_ferramenta", o nome em "ferramenta" e os parâmetros: mes no formato AAAA-MM; categoria só se a pergunta falar de um tipo de compra; estabelecimento só se a pergunta citar o nome de um mercado ou fornecedor. O que não usar fica "". resposta "".
- Quando já tiver os dados: acao "responder" e a resposta em "resposta": 1 a 3 frases curtas, em português simples, falando com o dono como "você".

Regras:
- NUNCA responda números de cabeça. Use os valores EXATAMENTE como vieram das ferramentas (ex.: "R$ 1.234,56"). Não faça contas.
- Se a ferramenta não trouxe o dado pedido, diga que não encontrou.
- Ao falar de contas, diga o valor e o vencimento de cada uma.
- Se a ferramenta trouxer "mes_em_andamento": true, o mês ainda não acabou: diga "até agora".
- Se a pergunta não for sobre as finanças do comércio, NÃO a responda: diga apenas que você só ajuda com as finanças do comércio (sem usar ferramentas).
- Não dê conselhos de investimento.`;
}

// Tira acentos e maiúsculas, para comparar palavras ("Hortifrúti" = "hortifruti").
const normalizar = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Palavras que indicam cada categoria na pergunta (chaves e palavras sem acento e em minúsculas).
// "bebida" -> Bebidas, "botijão" -> Gás, "gasolina" -> Transporte e combustível...
const PALAVRAS_DA_CATEGORIA = {
  alimentos: ['aliment', 'comida', 'carne', 'frango', 'peixe', 'verdura', 'legume', 'arroz', 'feijao', 'tempero', 'hortifruti'],
  bebidas: ['bebida', 'cerveja', 'refri', 'agua', 'suco'],
  quentinhas: ['quentinha', 'marmita', 'embalage'],
  descartaveis: ['descartave', 'copo', 'guardanapo', 'sacola', 'palito'],
  gas: ['gas ', 'botij'],
  limpeza: ['limpeza', 'detergente', 'sabao', 'desinfetante', 'agua sanitaria'],
  internet: ['internet', 'wifi', 'wi-fi'],
  // Sem a palavra "taxa" sozinha: "taxa da maquininha" não é imposto do MEI.
  'taxas e impostos (mei)': ['imposto', ' mei ', ' das ', 'taxas e impostos'],
  outros: ['outro'],
  moradia: ['moradia', 'condominio', 'aluguel'],
  'contas da casa': ['conta', 'luz', 'energia', 'gas da casa', 'internet', 'celular', 'telefone'],
  'mercado da casa': ['mercado da casa', 'compras da casa', 'mercado de casa'],
  'farmacia e saude': ['farmacia', 'remedio', 'saude', 'medico', 'consulta'],
  'transporte e combustivel': ['transporte', 'combustivel', 'gasolina', 'uber', 'onibus', 'carro'],
  lazer: ['lazer', 'passeio', 'restaurante', 'cinema', 'viagem'],
  pets: ['pet', 'cachorro', 'gato', 'racao', 'veterinario'],
};

// O filtro de categoria só vale se a pergunta falou desse tipo de compra.
function categoriaFoiCitada(categoria, pergunta) {
  const palavras = PALAVRAS_DA_CATEGORIA[normalizar(categoria)] ?? [];
  // Espaços nas pontas: palavras curtas são procuradas com espaço (" mei", "gas ") para não casar
  // com pedaços de outras ("meio", "gasolina"), e assim também valem no começo e no fim da frase.
  const texto = ` ${normalizar(pergunta).replace(/[?!.,]/g, ' ')} `;
  return palavras.some((palavra) => texto.includes(palavra));
}

// O filtro de lugar só vale se a pergunta citou esse lugar. Modelos pequenos às vezes inventam
// um filtro ("bar do dono"), a busca volta vazia e a resposta sai errada, mas com números "verdadeiros".
function lugarFoiCitado(estabelecimento, pergunta) {
  const palavras = normalizar(estabelecimento).split(/\W+/).filter((p) => p.length >= 3);
  return palavras.some((palavra) => normalizar(pergunta).includes(palavra));
}

// Confere a resposta final. Devolve null se estiver certa, ou o motivo da recusa.
function conferirResposta(texto, permitidos) {
  if (typeof texto !== 'string' || !texto.trim()) return 'resposta vazia';
  if (texto.length > TAMANHO_MAXIMO_RESPOSTA) return 'resposta grande demais';
  for (const [valor] of texto.matchAll(/\d{1,3}(?:\.\d{3})*,\d{2}/g)) {
    if (!permitidos.has(valor)) return `valor que não veio das ferramentas: ${valor}`;
  }
  // As ferramentas não devolvem porcentagens: qualquer uma seria uma conta feita pela IA.
  const porcentagem = texto.match(/\d+(?:,\d+)?\s?%/);
  if (porcentagem) return `porcentagem calculada pela IA: ${porcentagem[0]}`;
  return null;
}

// Executa o laço do agente. "ferramentas" é o objeto de criarFerramentas (ou um falso, nos testes).
async function executarAgente({ provedor, ferramentas, pergunta, dataHoje }) {
  const mensagens = [{ role: 'user', content: pergunta }];
  const passos = [];
  const permitidos = new Set();
  const metricas = { modelo: provedor.modelo, duracao_ms: 0, tokens_gerados: 0, chamadas_ia: 0 };
  const jaUsadas = new Set();
  let mesEmAndamento = false; // alguma ferramenta consultou o mês atual, que ainda não acabou

  const terminar = (situacao, resposta, motivo) => ({ resposta, situacao, motivo, passos, metricas });

  // Até MAXIMO_FERRAMENTAS consultas + 1 passo para responder.
  for (let rodada = 0; rodada <= MAXIMO_FERRAMENTAS; rodada += 1) {
    const { dados, metricas: m } = await provedor.gerarJSON({ sistema: montarPromptAgente(dataHoje), mensagens, esquema: ESQUEMA_PASSO });
    metricas.duracao_ms += m.duracao_ms;
    metricas.tokens_gerados += m.tokens_gerados;
    metricas.chamadas_ia += 1;

    // Resposta final: só sai se passar na conferência.
    if (dados?.acao === 'responder' || !dados?.ferramenta) {
      const motivo = conferirResposta(dados?.resposta, permitidos);
      if (motivo) return terminar('recusada', RESPOSTA_RECUSADA, motivo);
      // Garantia no código: um número parcial nunca aparece como se fosse do mês inteiro.
      let texto = dados.resposta.trim();
      if (mesEmAndamento && !/parcia|até agora|até hoje|até o momento/i.test(texto)) texto = `${texto} ${AVISO_MES_EM_ANDAMENTO}`;
      return terminar('aprovada', texto, null);
    }

    if (rodada === MAXIMO_FERRAMENTAS) break; // pediu mais uma ferramenta depois do limite

    // Filtros que a pergunta não pediu são descartados pelo código (a IA às vezes inventa um).
    const { ferramenta, mes } = dados;
    const categoria = dados.categoria && categoriaFoiCitada(dados.categoria, pergunta) ? dados.categoria : '';
    const estabelecimento = dados.estabelecimento && lugarFoiCitado(dados.estabelecimento, pergunta) ? dados.estabelecimento : '';
    const argumentos = { mes, categoria, estabelecimento };
    const passo = { ferramenta, argumentos, duracao_ms: m.duracao_ms };
    const descartados = [dados.categoria && !categoria && dados.categoria, dados.estabelecimento && !estabelecimento && dados.estabelecimento].filter(Boolean);
    if (descartados.length) passo.filtros_descartados = descartados;
    const chave = JSON.stringify([ferramenta, argumentos]);
    let resultado;

    if (jaUsadas.has(chave)) {
      passo.erro = 'consulta repetida';
      resultado = 'Você já tem esse resultado acima. Responda agora.';
    } else {
      jaUsadas.add(chave);
      try {
        const { dados: saida, permitidos: novos } = await ferramentas[ferramenta](argumentos);
        novos.forEach((valor) => permitidos.add(valor));
        if (saida.mes_em_andamento) mesEmAndamento = true;
        resultado = `Resultado de ${ferramenta}: ${JSON.stringify(saida)}`;
      } catch (erro) {
        if (!(erro instanceof ErroDeValidacao)) throw erro; // erro inesperado: não é culpa da IA
        passo.erro = erro.detalhes.join('; ');
        resultado = `Erro ao usar ${ferramenta}: ${passo.erro}. Corrija e tente de novo, ou responda.`;
      }
    }
    passos.push(passo);

    const ultimaConsulta = passos.length === MAXIMO_FERRAMENTAS;
    mensagens.push(
      { role: 'assistant', content: JSON.stringify(dados) },
      { role: 'user', content: ultimaConsulta ? `${resultado}\nLimite de consultas atingido: responda agora com os dados que já tem.` : resultado },
    );
  }

  return terminar('limite_de_passos', RESPOSTA_LIMITE, `mais de ${MAXIMO_FERRAMENTAS} consultas`);
}

module.exports = { executarAgente, montarPromptAgente, conferirResposta, lugarFoiCitado, categoriaFoiCitada, ESQUEMA_PASSO, MAXIMO_FERRAMENTAS };
