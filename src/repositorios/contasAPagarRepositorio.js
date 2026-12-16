// contasAPagarRepositorio.js: junta tudo que ainda falta pagar (boletos, faturas e contas fixas do mês).

function criarContasAPagarRepositorio(db) {
  // UNION ALL junta o resultado de duas consultas numa lista só.
  // As duas precisam devolver as MESMAS colunas, na mesma ordem: por isso cada uma
  // monta "tipo" e "descricao" do seu jeito. O ORDER BY no final vale para a lista toda.
  // (UNION sem ALL também remove linhas repetidas; aqui não há repetição, então ALL é mais simples.)
  async function listarPendentes() {
    const resultado = await db.execute(`
      SELECT 'boleto' AS tipo, id,
             descricao || ' (' || estabelecimento || ')' AS descricao,
             valor_centavos, vencimento, NULL AS forma, 0 AS sem_data
      FROM despesas
      WHERE forma_pagamento = 'boleto' AND pago = 0

      UNION ALL

      SELECT 'fatura' AS tipo, id,
             'Fatura ' || cartao AS descricao,
             valor_centavos, vencimento, NULL AS forma, 0 AS sem_data
      FROM faturas
      WHERE pago = 0

      UNION ALL

      -- Contas fixas do mês ainda pendentes. O valor pode ser NULL (a informar).
      -- Sem dia certo: vale até o último dia do mês (date(..., '+1 month', '-1 day')).
      SELECT 'conta_fixa' AS tipo, m.id,
             CASE f.forma WHEN 'fatura' THEN 'Fatura ' || f.nome ELSE f.nome END AS descricao,
             m.valor_centavos,
             COALESCE(m.vencimento, date(m.mes || '-01', '+1 month', '-1 day')) AS vencimento,
             f.forma, m.vencimento IS NULL AS sem_data
      FROM contas_fixas_mes m JOIN contas_fixas f ON f.id = m.conta_fixa_id
      WHERE m.situacao = 'pendente'

      ORDER BY vencimento, tipo, id
    `);
    return resultado.rows;
  }

  return { listarPendentes };
}

module.exports = { criarContasAPagarRepositorio };
