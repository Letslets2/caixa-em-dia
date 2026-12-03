// resumoServico.js: o resumo financeiro do mês (a pergunta "estou lucrando?").
//
// Entradas = soma dos fechamentos de caixa do mês.
// Saídas   = soma das despesas pela data da compra (regime de competência).
// Lucro    = entradas - saídas (pode ser negativo: prejuízo).
// As faturas de cartão NÃO entram: as compras já foram contadas como despesas.

const { ErroDeValidacao } = require('../erros');
const { mesAtual, ehMesValido } = require('../utils/datas');

function criarResumoServico({ despesasRepositorio, fechamentosRepositorio }) {
  async function doMes(mes = mesAtual()) {
    if (!ehMesValido(mes)) {
      throw new ErroDeValidacao(['mes deve estar no formato AAAA-MM']);
    }

    const entradas = await fechamentosRepositorio.somarDoMes(mes);
    const saidasPorCategoria = await despesasRepositorio.somarPorCategoriaNoMes(mes);

    const entradas_centavos = entradas.cartao + entradas.pix + entradas.dinheiro;
    const saidas_centavos = saidasPorCategoria.reduce((soma, linha) => soma + linha.total, 0);

    return {
      mes,
      entradas_centavos,
      entradas_por_forma: { cartao: entradas.cartao, pix: entradas.pix, dinheiro: entradas.dinheiro },
      saidas_centavos,
      saidas_por_categoria: Object.fromEntries(saidasPorCategoria.map((l) => [l.categoria, l.total])),
      lucro_centavos: entradas_centavos - saidas_centavos,
    };
  }

  return { doMes };
}

module.exports = { criarResumoServico };
