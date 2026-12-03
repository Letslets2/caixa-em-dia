// contasAPagarRepositorio.js: junta tudo que ainda falta pagar (boletos e faturas).

function criarContasAPagarRepositorio(db) {
  // UNION ALL junta o resultado de duas consultas numa lista só.
  // As duas precisam devolver as MESMAS colunas, na mesma ordem: por isso cada uma
  // monta "tipo" e "descricao" do seu jeito. O ORDER BY no final vale para a lista toda.
  // (UNION sem ALL também remove linhas repetidas; aqui não há repetição, então ALL é mais simples.)
  async function listarPendentes() {
    const resultado = await db.execute(`
      SELECT 'boleto' AS tipo, id,
             descricao || ' (' || estabelecimento || ')' AS descricao,
             valor_centavos, vencimento
      FROM despesas
      WHERE forma_pagamento = 'boleto' AND pago = 0

      UNION ALL

      SELECT 'fatura' AS tipo, id,
             'Fatura ' || cartao AS descricao,
             valor_centavos, vencimento
      FROM faturas
      WHERE pago = 0

      ORDER BY vencimento, tipo, id
    `);
    return resultado.rows;
  }

  return { listarPendentes };
}

module.exports = { criarContasAPagarRepositorio };
