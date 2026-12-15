// resumoServico.js: o resumo financeiro do mês.
//
// Entradas (receitas) = vendas importadas das maquininhas (débito, crédito com voucher, Pix)
//                       + caixa digitado (dinheiro e Pix direto na conta).
// Saídas (despesas)   = soma dos itens das despesas pela data da compra (regime de competência),
//                       separadas em trabalho (comércio) e pessoal (casa), mais as taxas das
//                       maquininhas (despesa do comércio, calculada das vendas importadas).
// Lucro (resultado do comércio) = entradas - saídas de trabalho. Pode ser negativo: prejuízo.
// Saldo do mês                  = entradas - todas as saídas (o que sobra na conta, contando a casa).
// As faturas de cartão NÃO entram: as compras no crédito já foram contadas como despesas.

const { ErroDeValidacao } = require('../erros');
const { mesAtual, ehMesValido } = require('../utils/datas');
const { CATEGORIA_TAXAS } = require('../db');

function criarResumoServico({ despesasRepositorio, fechamentosRepositorio, vendasRepositorio }) {
  async function doMes(mes = mesAtual()) {
    if (!ehMesValido(mes)) {
      throw new ErroDeValidacao(['mes deve estar no formato AAAA-MM']);
    }

    const caixa = await fechamentosRepositorio.somarDoMes(mes);
    const maquininhas = await vendasRepositorio.somarDoMes(mes);
    const entradas = {
      debito: maquininhas.debito,
      credito: maquininhas.credito,
      pix: maquininhas.pix + caixa.pix_conta,
      dinheiro: caixa.dinheiro,
    };
    const linhas = await despesasRepositorio.somarPorCategoriaNoMes(mes);

    // { trabalho: { Alimentos: 30000, ... }, pessoal: { Moradia: 90000, ... } }, do maior para o menor.
    const saidas_por_categoria = { trabalho: {}, pessoal: {} };
    const saidas_por_tipo = { trabalho: 0, pessoal: 0 };
    for (const { tipo, categoria, total } of linhas) {
      saidas_por_categoria[tipo][categoria] = total;
      saidas_por_tipo[tipo] += total;
    }
    if (maquininhas.taxas > 0) {
      // Entra na ordem certa (do maior para o menor) entre as outras categorias do comércio.
      const comTaxas = [...Object.entries(saidas_por_categoria.trabalho), [CATEGORIA_TAXAS, maquininhas.taxas]];
      saidas_por_categoria.trabalho = Object.fromEntries(comTaxas.sort((a, b) => b[1] - a[1]));
      saidas_por_tipo.trabalho += maquininhas.taxas;
    }

    const entradas_centavos = entradas.debito + entradas.credito + entradas.pix + entradas.dinheiro;
    const saidas_centavos = saidas_por_tipo.trabalho + saidas_por_tipo.pessoal;

    return {
      mes,
      entradas_centavos,
      entradas_por_forma: {
        debito: entradas.debito, credito: entradas.credito, pix: entradas.pix, dinheiro: entradas.dinheiro,
      },
      // Último dia com vendas das maquininhas importadas (null se nada foi importado no mês):
      // a tela avisa, porque sem importar o débito e o crédito ficam zerados.
      vendas_importadas_ate: maquininhas.ultima_data,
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
