// notasServico.js: importação da nota fiscal do mercado (a página da Fazenda salva em HTML).
//
// Como na importação das vendas, são duas etapas e o servidor não guarda nada entre elas:
//   1. prévia:  lê a nota, sugere a categoria de cada produto e mostra a divisão;
//   2. salvar:  lê a MESMA nota de novo, aplica as categorias escolhidas pela pessoa, soma
//               por categoria e grava UMA despesa (com a chave da nota). A memória aprende.
// Os valores sempre saem do arquivo (o código calcula): a tela só manda as escolhas.

const { TIPOS, CATEGORIAS } = require('../db');
const { ErroDeValidacao, ErroDeConflito } = require('../erros');
const { lerNotaFiscal } = require('../importacao/notaFiscal');
const { classificarItens, chaveDaMemoria } = require('../importacao/classificarItens');
const { lerArquivoEnviado } = require('../utils/arquivos');

const TAMANHO_MAXIMO = 3 * 1024 * 1024; // a página da nota tem uns 400 KB

function lerArquivo(arquivo) {
  const lido = lerArquivoEnviado(arquivo, 1, TAMANHO_MAXIMO);
  if (lido.erro) throw new ErroDeValidacao([lido.erro]);
  return lerNotaFiscal(lido.nome, lido.bytes);
}

// classificacao: [{ numero, tipo, categoria }], uma por produto da nota.
function aplicarClassificacao(itens, classificacao) {
  if (!Array.isArray(classificacao)) throw new ErroDeValidacao(['classificacao deve ser uma lista']);
  const escolhas = new Map(classificacao.map((c) => [c?.numero, c]));
  const erros = [];
  const classificados = itens.map((item) => {
    const { tipo, categoria } = escolhas.get(item.numero) ?? {};
    if (!TIPOS.includes(tipo) || !CATEGORIAS[tipo].includes(categoria)) {
      erros.push(`produto ${item.numero} (${item.descricao}): escolha a categoria`);
    }
    return { ...item, tipo, categoria };
  });
  if (erros.length) throw new ErroDeValidacao(erros);
  return classificados;
}

// Soma os produtos por tipo e categoria (os itens da despesa), do maior para o menor.
function somarPorCategoria(itens) {
  const somas = new Map();
  for (const { tipo, categoria, valor_centavos } of itens) {
    const chave = `${tipo}|${categoria}`;
    somas.set(chave, (somas.get(chave) ?? 0) + valor_centavos);
  }
  return [...somas]
    .map(([chave, valor_centavos]) => {
      const [tipo, categoria] = chave.split('|');
      return { tipo, categoria, valor_centavos };
    })
    .sort((a, b) => b.valor_centavos - a.valor_centavos);
}

function criarNotasServico({ despesasServico, despesasRepositorio, memoriaRepositorio }) {
  async function previa(arquivo) {
    const nota = lerArquivo(arquivo);
    const memoria = await memoriaRepositorio.buscar(nota.itens.map(chaveDaMemoria));
    const existente = await despesasRepositorio.buscarPorChaveNota(nota.chave);
    return {
      ...nota,
      itens: classificarItens(nota.itens, memoria),
      ja_importada: existente ? { despesa_id: existente.id, data_compra: existente.data_compra } : null,
    };
  }

  // dados: { arquivo, classificacao, forma_pagamento, cartao, vencimento, estabelecimento? }
  async function salvar(dados = {}) {
    const nota = lerArquivo(dados.arquivo);
    if (await despesasRepositorio.buscarPorChaveNota(nota.chave)) {
      throw new ErroDeConflito('Esta nota já foi importada');
    }
    const itens = aplicarClassificacao(nota.itens, dados.classificacao);

    let despesa;
    try {
      despesa = await despesasServico.cadastrar({
        descricao: `Nota fiscal ${nota.numero} (${itens.length} produtos)`,
        estabelecimento: typeof dados.estabelecimento === 'string' && dados.estabelecimento.trim()
          ? dados.estabelecimento : nota.estabelecimento,
        valor_centavos: nota.total_centavos,
        data_compra: nota.data_compra,
        forma_pagamento: dados.forma_pagamento,
        cartao: dados.cartao,
        vencimento: dados.vencimento,
        itens: somarPorCategoria(itens),
        chave_nota: nota.chave,
      });
    } catch (erro) {
      // Duas importações ao mesmo tempo: o índice único do banco segura a segunda.
      if (/UNIQUE/i.test(erro.message)) throw new ErroDeConflito('Esta nota já foi importada');
      throw erro;
    }

    // A memória aprende as escolhas (inclusive as que a pessoa corrigiu) para a próxima nota.
    await memoriaRepositorio.lembrar(itens.map((item) => ({
      chave: chaveDaMemoria(item), tipo: item.tipo, categoria: item.categoria,
    })));
    return despesa;
  }

  return { previa, salvar };
}

module.exports = { criarNotasServico, somarPorCategoria };
