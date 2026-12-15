// vendasRepositorio.js: todo o SQL das vendas das maquininhas (importadas dos relatórios).

function criarVendasRepositorio(db) {
  // Substitui, numa transação, as vendas de uma máquina num período: apaga o que havia
  // (só das formas que o relatório cobre) e grava as somas novas. Por isso importar o
  // mesmo relatório duas vezes dá o mesmo resultado, e uma venda estornada depois some.
  async function substituir({ maquina, formas, periodo, dias }) {
    const marcadores = formas.map(() => '?').join(', ');
    await db.batch([
      {
        sql: `DELETE FROM vendas_maquininhas
              WHERE maquina = ? AND forma IN (${marcadores}) AND data BETWEEN ? AND ?`,
        args: [maquina, ...formas, periodo.inicio, periodo.fim],
      },
      ...dias.map((d) => ({
        sql: `INSERT INTO vendas_maquininhas (data, maquina, forma, quantidade, bruto_centavos, taxa_centavos)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [d.data, maquina, d.forma, d.quantidade, d.bruto_centavos, d.taxa_centavos],
      })),
    ], 'write');
  }

  // O que já está importado de uma máquina num período (para a prévia avisar o que será trocado).
  async function somarNoPeriodo({ maquina, formas, periodo }) {
    const marcadores = formas.map(() => '?').join(', ');
    const resultado = await db.execute({
      sql: `SELECT COUNT(*) AS dias, COALESCE(SUM(bruto_centavos), 0) AS bruto_centavos
            FROM vendas_maquininhas
            WHERE maquina = ? AND forma IN (${marcadores}) AND data BETWEEN ? AND ?`,
      args: [maquina, ...formas, periodo.inicio, periodo.fim],
    });
    return resultado.rows[0];
  }

  // As linhas do mês, por dia, máquina e forma (para a tela do caixa mostrar o importado).
  async function listarDoMes(mes) {
    const resultado = await db.execute({
      sql: `SELECT data, maquina, forma, quantidade, bruto_centavos, taxa_centavos
            FROM vendas_maquininhas WHERE data LIKE ? ORDER BY data, maquina, forma`,
      args: [`${mes}-%`],
    });
    return resultado.rows;
  }

  // Totais do mês para o resumo. O voucher (vale-refeição) soma junto com o crédito.
  async function somarDoMes(mes) {
    const resultado = await db.execute({
      sql: `SELECT COALESCE(SUM(CASE WHEN forma = 'debito' THEN bruto_centavos END), 0) AS debito,
                   COALESCE(SUM(CASE WHEN forma IN ('credito', 'voucher') THEN bruto_centavos END), 0) AS credito,
                   COALESCE(SUM(CASE WHEN forma = 'pix' THEN bruto_centavos END), 0) AS pix,
                   COALESCE(SUM(taxa_centavos), 0) AS taxas,
                   MAX(data) AS ultima_data
            FROM vendas_maquininhas
            WHERE data LIKE ?`,
      args: [`${mes}-%`],
    });
    return resultado.rows[0];
  }

  return { substituir, somarNoPeriodo, listarDoMes, somarDoMes };
}

module.exports = { criarVendasRepositorio };
