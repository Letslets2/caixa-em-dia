// fechamentosRepositorio.js: todo o SQL do caixa do dia (as receitas DIGITADAS: dinheiro e
// Pix direto na conta). Débito, crédito e o Pix das máquinas ficam em vendas_maquininhas.

// Acrescenta o total digitado, que é calculado (não fica guardado no banco).
function paraObjeto(linha) {
  if (!linha) return null;
  return { ...linha, total_centavos: linha.dinheiro_centavos + linha.pix_conta_centavos };
}

function criarFechamentosRepositorio(db) {
  async function buscarPorData(data) {
    const resultado = await db.execute({ sql: 'SELECT * FROM fechamentos WHERE data = ?', args: [data] });
    return paraObjeto(resultado.rows[0]);
  }

  // "Upsert": cria o caixa do dia ou, se já existir, atualiza os valores.
  // ON CONFLICT(data) acontece quando a chave primária (a data) já existe.
  async function salvar(fechamento) {
    await db.execute({
      sql: `INSERT INTO fechamentos (data, dinheiro_centavos, pix_conta_centavos)
            VALUES (?, ?, ?)
            ON CONFLICT(data) DO UPDATE SET
              dinheiro_centavos  = excluded.dinheiro_centavos,
              pix_conta_centavos = excluded.pix_conta_centavos,
              atualizado_em      = datetime('now')`,
      args: [fechamento.data, fechamento.dinheiro_centavos, fechamento.pix_conta_centavos],
    });
    return buscarPorData(fechamento.data);
  }

  // mes no formato AAAA-MM. "LIKE '2026-12-%'" pega todos os dias de dezembro de 2026
  // (funciona porque as datas estão no formato ISO).
  async function listarDoMes(mes) {
    const resultado = await db.execute({
      sql: 'SELECT * FROM fechamentos WHERE data LIKE ? ORDER BY data',
      args: [`${mes}-%`],
    });
    return resultado.rows.map(paraObjeto);
  }

  // Soma do mês. COALESCE troca NULL por 0: num mês sem caixa, SUM devolve NULL.
  async function somarDoMes(mes) {
    const resultado = await db.execute({
      sql: `SELECT COALESCE(SUM(dinheiro_centavos), 0)  AS dinheiro,
                   COALESCE(SUM(pix_conta_centavos), 0) AS pix_conta
            FROM fechamentos
            WHERE data LIKE ?`,
      args: [`${mes}-%`],
    });
    return resultado.rows[0];
  }

  return { buscarPorData, salvar, listarDoMes, somarDoMes };
}

module.exports = { criarFechamentosRepositorio };
