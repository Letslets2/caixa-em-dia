// contasFixasRepositorio.js: todo o SQL das contas fixas e das contas de cada mês.

function criarContasFixasRepositorio(db) {
  async function buscarPorId(id) {
    const resultado = await db.execute({ sql: 'SELECT * FROM contas_fixas WHERE id = ? AND ativa = 1', args: [id] });
    return resultado.rows[0] ?? null;
  }

  async function inserir(conta) {
    const resultado = await db.execute({
      sql: `INSERT INTO contas_fixas (nome, forma, dia_vencimento, tipo, categoria, valor_centavos, inicio_mes)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [conta.nome, conta.forma, conta.dia_vencimento, conta.tipo, conta.categoria, conta.valor_centavos, conta.inicio_mes],
    });
    return buscarPorId(Number(resultado.lastInsertRowid));
  }

  // Ordem: pelo dia do vencimento (as sem dia certo no fim) e depois pelo nome.
  async function listarAtivas() {
    const resultado = await db.execute(`
      SELECT * FROM contas_fixas WHERE ativa = 1
      ORDER BY dia_vencimento IS NULL, dia_vencimento, nome`);
    return resultado.rows;
  }

  // "Remover" desativa (o histórico do que já foi pago continua) e apaga só o que estava pendente.
  async function desativar(id) {
    const [resultado] = await db.batch([
      { sql: 'UPDATE contas_fixas SET ativa = 0 WHERE id = ? AND ativa = 1', args: [id] },
      { sql: "DELETE FROM contas_fixas_mes WHERE conta_fixa_id = ? AND situacao = 'pendente'", args: [id] },
    ], 'write');
    return resultado.rowsAffected > 0;
  }

  // Cria as contas do mês que ainda não existem. INSERT OR IGNORE + UNIQUE (conta, mês):
  // chamar de novo (a cada vez que a lista de contas abre) não duplica nada.
  async function criarDoMes(registros) {
    if (registros.length === 0) return;
    await db.batch(registros.map((r) => ({
      sql: `INSERT OR IGNORE INTO contas_fixas_mes (conta_fixa_id, mes, vencimento, valor_centavos)
            VALUES (?, ?, ?, ?)`,
      args: [r.conta_fixa_id, r.mes, r.vencimento, r.valor_centavos],
    })), 'write');
  }

  // A conta do mês junto com os dados do molde (nome, forma, categoria).
  async function buscarDoMes(id) {
    const resultado = await db.execute({
      sql: `SELECT m.*, f.nome, f.forma, f.tipo, f.categoria
            FROM contas_fixas_mes m JOIN contas_fixas f ON f.id = m.conta_fixa_id
            WHERE m.id = ?`,
      args: [id],
    });
    return resultado.rows[0] ?? null;
  }

  // A conta de um mês de uma conta fixa (ou null).
  async function buscarDoMesDaConta(contaFixaId, mes) {
    const resultado = await db.execute({
      sql: 'SELECT * FROM contas_fixas_mes WHERE conta_fixa_id = ? AND mes = ?', args: [contaFixaId, mes],
    });
    return resultado.rows[0] ? { ...resultado.rows[0] } : null;
  }

  async function definirValor(id, valorCentavos) {
    await db.execute({
      sql: "UPDATE contas_fixas_mes SET valor_centavos = ? WHERE id = ? AND situacao = 'pendente'",
      args: [valorCentavos, id],
    });
    return buscarDoMes(id);
  }

  // Troca a situação SÓ se ainda estiver pendente. Devolve false se outra ação chegou antes
  // (ex.: dois cliques em "Paguei"): é isso que impede pagar a mesma conta duas vezes.
  async function trocarSituacao(id, de, para) {
    const resultado = await db.execute({
      sql: 'UPDATE contas_fixas_mes SET situacao = ? WHERE id = ? AND situacao = ?',
      args: [para, id, de],
    });
    return resultado.rowsAffected > 0;
  }

  async function registrarPagamento(id, { valor_centavos, despesa_id = null, fatura_id = null }) {
    await db.execute({
      sql: 'UPDATE contas_fixas_mes SET valor_centavos = ?, despesa_id = ?, fatura_id = ? WHERE id = ?',
      args: [valor_centavos, despesa_id, fatura_id, id],
    });
    return buscarDoMes(id);
  }

  return {
    buscarPorId, inserir, listarAtivas, desativar, criarDoMes, buscarDoMes, buscarDoMesDaConta, definirValor, trocarSituacao,
    registrarPagamento,
  };
}

module.exports = { criarContasFixasRepositorio };
