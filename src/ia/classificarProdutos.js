// classificarProdutos.js: a IA sugere trabalho/pessoal e a categoria dos produtos da nota
// que a memória e as regras do NCM não souberam classificar.
//
// Mesma regra do resto do sistema: a IA só SUGERE, o código confere (categoria inventada ou
// do tipo errado é descartada) e a pessoa revisa antes de salvar.

const { TIPOS, CATEGORIAS, TODAS_AS_CATEGORIAS } = require('../db');

const MAXIMO_PRODUTOS = 40;

const ESQUEMA_CLASSIFICACAO = {
  type: 'object',
  properties: {
    produtos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          numero: { type: 'integer' },
          uso: { type: 'string', enum: TIPOS },
          categoria: { type: 'string', enum: TODAS_AS_CATEGORIAS },
        },
        required: ['numero', 'uso', 'categoria'],
      },
    },
  },
  required: ['produtos'],
};

const PROMPT_CLASSIFICACAO = `Você classifica produtos de uma nota fiscal de supermercado comprados por um pequeno bar/restaurante.
As descrições vêm abreviadas, como no cupom (ex.: "LV ROUPA OMO 3L" = sabão de lavar roupa, "MAC ESPAG" = macarrão espaguete).
Para cada produto, responda o número, o uso e a categoria:
- uso "trabalho": vai ser usado no comércio (é o mais comum). Categorias: ${CATEGORIAS.trabalho.join(', ')}.
  Alimentos = ingredientes e comida. Bebidas = refrigerante, cerveja, água, suco. Descartáveis = copos, guardanapos,
  papel toalha, sacolas. Quentinhas = embalagens de marmita. Limpeza = produtos de limpeza do comércio.
- uso "pessoal": claramente da casa da família (higiene pessoal, lavar roupa, coisas de casa).
  Categorias: ${CATEGORIAS.pessoal.join(', ')}.
  Todo produto de supermercado para a casa (sabonete, xampu, sabão de roupa) = "Mercado da casa".
  Moradia é só condomínio e aluguel: nunca é produto de supermercado.
Responda SOMENTE com o JSON pedido, com todos os produtos recebidos.`;

// Confere a resposta da IA. Devolve só as sugestões válidas: [{ numero, tipo, categoria }].
// A categoria decide o tipo quando só existe num deles (como no lançamento por frase).
function normalizarClassificacao(dados, numerosPedidos) {
  const pedidos = new Set(numerosPedidos);
  const vistos = new Set();
  const sugestoes = [];
  for (const produto of Array.isArray(dados?.produtos) ? dados.produtos : []) {
    const numero = produto?.numero;
    if (!pedidos.has(numero) || vistos.has(numero)) continue;
    const tiposDaCategoria = TIPOS.filter((t) => CATEGORIAS[t].includes(produto.categoria));
    const tipo = tiposDaCategoria.length === 1 ? tiposDaCategoria[0] : produto.uso;
    if (!TIPOS.includes(tipo) || !CATEGORIAS[tipo].includes(produto.categoria)) continue;
    vistos.add(numero);
    sugestoes.push({ numero, tipo, categoria: produto.categoria });
  }
  return sugestoes;
}

module.exports = { ESQUEMA_CLASSIFICACAO, PROMPT_CLASSIFICACAO, normalizarClassificacao, MAXIMO_PRODUTOS };
