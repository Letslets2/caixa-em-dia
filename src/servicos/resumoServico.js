// resumoServico.js: o resumo financeiro do mês.
//
// Entradas (receitas) = soma dos fechamentos de caixa do mês (débito + crédito + Pix + dinheiro).
// Saídas (despesas)   = soma dos itens das despesas pela data da compra (regime de competência),
//                       separadas em trabalho (comércio) e pessoal (casa).
// Lucro (resultado do comércio) = entradas - saídas de trabalho. Pode ser negativo: prejuízo.
// Saldo do mês                  = entradas - todas as saídas (o que sobra na conta, contando a casa).
// As faturas de cartão NÃO entram: as compras no crédito já foram contadas como despesas.

const { ErroDeValidacao } = require('../erros');
const { mesAtual, ehMesValido } = require('../utils/datas');

function criarResumoServico({ despesasRepositorio, fechamentosRepositorio }) {
  async function doMes(mes = mesAtual()) {
    if (!ehMesValido(mes)) {
      throw new ErroDeValidacao(['mes deve estar no formato AAAA-MM']);
    }

    const entradas = await fechamentosRepositorio.somarDoMes(mes);
    const linhas = await despesasRepositorio.somarPorCategoriaNoMes(mes);

    // { trabalho: { Alimentos: 30000, ... }, pessoal: { Moradia: 90000, ... } }, do maior para o menor.
    const saidas_por_categoria = { trabalho: {}, pessoal: {} };
    const saidas_por_tipo = { trabalho: 0, pessoal: 0 };
    for (const { tipo, categoria, total } of linhas) {
      saidas_por_categoria[tipo][categoria] = total;
      saidas_por_tipo[tipo] += total;
    }

    const entradas_centavos = entradas.debito + entradas.credito + entradas.pix + entradas.dinheiro;
    const saidas_centavos = saidas_por_tipo.trabalho + saidas_por_tipo.pessoal;

    return {
      mes,
      entradas_centavos,
      entradas_por_forma: {
        debito: entradas.debito, credito: entradas.credito, pix: entradas.pix, dinheiro: entradas.dinheiro,
      },
      saidas_centavos,
      saidas_por_tipo,
      saidas_por_categoria,
      lucro_centavos: entradas_centavos - saidas_por_tipo.trabalho,
      saldo_centavos: entradas_centavos - saidas_centavos,
    };
  }

  return { doMes };
}

module.exports = { criarResumoServico };
