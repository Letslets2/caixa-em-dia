// fechamentosRepositorio.js: todo o SQL dos fechamentos de caixa (as receitas do dia).

// Acrescenta o total, que é calculado (não fica guardado no banco).
function paraObjeto(linha) {
  if (!linha) return null;
  return {
    ...linha,
    total_centavos: linha.debito_centavos + linha.credito_centavos + linha.pix_centavos + linha.dinheiro_centavos,
  };
}

function criarFechamentosRepositorio(db) {
  async function buscarPorData(data) {
    const resultado = await db.execute({ sql: 'SELECT * FROM fechamentos WHERE data = ?', args: [data] });
    return paraObjeto(resultado.rows[0]);
  }

  // "Upsert": cria o fechamento do dia ou, se já existir, atualiza os valores.
  // ON CONFLICT(data) acontece quando a chave primária (a data) já existe.
  async function salvar(fechamento) {
    await db.execute({
      sql: `INSERT INTO fechamentos (data, debito_centavos, credito_centavos, pix_centavos, dinheiro_centavos)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(data) DO UPDATE SET
              debito_centavos   = excluded.debito_centavos,
              credito_centavos  = excluded.credito_centavos,
              pix_centavos      = excluded.pix_centavos,
              dinheiro_centavos = excluded.dinheiro_centavos,
              atualizado_em     = datetime('now')`,
      args: [
        fechamento.data, fechamento.debito_centavos, fechamento.credito_centavos,
        fechamento.pix_centavos, fechamento.dinheiro_centavos,
      ],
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

  // Soma as entradas do mês por forma de recebimento.
  // COALESCE troca NULL por 0: num mês sem fechamentos, SUM devolve NULL.
  async function somarDoMes(mes) {
    const resultado = await db.execute({
      sql: `SELECT COALESCE(SUM(debito_centavos), 0)   AS debito,
                   COALESCE(SUM(credito_centavos), 0)  AS credito,
                   COALESCE(SUM(pix_centavos), 0)      AS pix,
                   COALESCE(SUM(dinheiro_centavos), 0) AS dinheiro
            FROM fechamentos
            WHERE data LIKE ?`,
      args: [`${mes}-%`],
    });
    return resultado.rows[0];
  }

  return { buscarPorData, salvar, listarDoMes, somarDoMes };
}

module.exports = { criarFechamentosRepositorio };
