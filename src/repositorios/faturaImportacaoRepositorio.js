// faturaImportacaoRepositorio.js: o SQL da importação das faturas de cartão.

const marcadores = (lista) => lista.map(() => '?').join(', ');

function criarFaturaImportacaoRepositorio(db) {
  async function buscarImportadas(impressoes) {
    if (impressoes.length === 0) return new Set();
    const { rows } = await db.execute({
      sql: `SELECT impressao FROM fatura_compras WHERE impressao IN (${marcadores(impressoes)})`, args: impressoes,
    });
    return new Set(rows.map((r) => r.impressao));
  }

  async function registrar(compras) {
    if (compras.length === 0) return;
    await db.batch(compras.map((c) => ({
      sql: `INSERT INTO fatura_compras (impressao, vencimento, data, descricao, valor_centavos, despesa_id)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [c.impressao, c.vencimento, c.data, c.descricao, c.valor_centavos, c.despesa_id ?? null],
    })), 'write');
  }

  // Contas fixas do tipo fatura (para escolher de qual cartão é a fatura).
  async function listarCartoes() {
    const { rows } = await db.execute(
      "SELECT id, nome, dia_vencimento FROM contas_fixas WHERE ativa = 1 AND forma = 'fatura' ORDER BY nome",
    );
    return rows.map((r) => ({ ...r }));
  }

  // Fatura avulsa (sem conta fixa) já cadastrada para o mesmo cartão e vencimento.
  async function buscarFatura(cartao, vencimento) {
    const { rows } = await db.execute({
      sql: 'SELECT id, pago FROM faturas WHERE cartao = ? AND vencimento = ? ORDER BY id LIMIT 1', args: [cartao, vencimento],
    });
    return rows[0] ? { ...rows[0] } : null;
  }

  return { buscarImportadas, registrar, listarCartoes, buscarFatura };
}

module.exports = { criarFaturaImportacaoRepositorio };
