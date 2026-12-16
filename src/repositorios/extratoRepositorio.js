// extratoRepositorio.js: o SQL da importação do extrato do banco (lançamentos já importados,
// memória de cada histórico e o "Pix na conta" de cada dia no caixa).

const marcadores = (lista) => lista.map(() => '?').join(', ');

function criarExtratoRepositorio(db) {
  // Quais destas impressões já foram importadas (Set).
  async function buscarImportados(impressoes) {
    if (impressoes.length === 0) return new Set();
    const { rows } = await db.execute({
      sql: `SELECT impressao FROM extrato_lancamentos WHERE impressao IN (${marcadores(impressoes)})`,
      args: impressoes,
    });
    return new Set(rows.map((r) => r.impressao));
  }

  async function buscarMemoria(chaves) {
    if (chaves.length === 0) return new Map();
    const { rows } = await db.execute({
      sql: `SELECT chave, acao, tipo, categoria, conta_fixa_id FROM extrato_memoria WHERE chave IN (${marcadores(chaves)})`,
      args: chaves,
    });
    return new Map(rows.map((r) => [r.chave, { ...r }]));
  }

  // Contas fixas do mês ainda pendentes, com o "molde" de cada uma (para a memória achar a do mês).
  async function contasFixasPendentes() {
    const { rows } = await db.execute(`
      SELECT m.id, m.conta_fixa_id,
             COALESCE(m.vencimento, date(m.mes || '-01', '+1 month', '-1 day')) AS vencimento
      FROM contas_fixas_mes m WHERE m.situacao = 'pendente'`);
    return rows.map((r) => ({ ...r }));
  }

  // Grava tudo de uma vez (transação): lançamentos, memória nova e memória esquecida.
  async function registrar({ lancamentos, lembrar, esquecer }) {
    const comandos = [
      ...lancamentos.map((l) => ({
        sql: `INSERT INTO extrato_lancamentos (impressao, data, historico, valor_centavos, resultado, despesa_id)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [l.impressao, l.data, l.historico, l.valor_centavos, l.resultado, l.despesa_id ?? null],
      })),
      ...lembrar.map((m) => ({
        sql: `INSERT INTO extrato_memoria (chave, acao, tipo, categoria, conta_fixa_id) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(chave) DO UPDATE SET acao = excluded.acao, tipo = excluded.tipo,
                categoria = excluded.categoria, conta_fixa_id = excluded.conta_fixa_id, atualizado_em = datetime('now')`,
        args: [m.chave, m.acao, m.tipo ?? null, m.categoria ?? null, m.conta_fixa_id ?? null],
      })),
      ...esquecer.map((chave) => ({ sql: 'DELETE FROM extrato_memoria WHERE chave = ?', args: [chave] })),
    ];
    if (comandos.length > 0) await db.batch(comandos, 'write');
  }

  // Soma dos Pix recebidos (vendas) já importados, por dia: Map data -> centavos.
  async function somarVendas(datas) {
    if (datas.length === 0) return new Map();
    const { rows } = await db.execute({
      sql: `SELECT data, SUM(valor_centavos) AS total FROM extrato_lancamentos
            WHERE resultado = 'venda' AND data IN (${marcadores(datas)}) GROUP BY data`,
      args: datas,
    });
    return new Map(rows.map((r) => [r.data, Number(r.total)]));
  }

  // O "Pix na conta" que está hoje no caixa de cada dia: Map data -> centavos.
  async function pixNoCaixa(datas) {
    if (datas.length === 0) return new Map();
    const { rows } = await db.execute({
      sql: `SELECT data, pix_conta_centavos FROM fechamentos WHERE data IN (${marcadores(datas)})`,
      args: datas,
    });
    return new Map(rows.map((r) => [r.data, r.pix_conta_centavos]));
  }

  // Troca o "Pix na conta" do dia pelo total do extrato. O dinheiro digitado fica como está
  // (dia sem caixa ainda: cria com dinheiro zero, para ser preenchido depois).
  async function salvarPixDoDia(dias) {
    if (dias.length === 0) return;
    await db.batch(dias.map(({ data, pix_conta_centavos: pix }) => ({
      sql: `INSERT INTO fechamentos (data, dinheiro_centavos, pix_conta_centavos) VALUES (?, 0, ?)
            ON CONFLICT(data) DO UPDATE SET pix_conta_centavos = excluded.pix_conta_centavos, atualizado_em = datetime('now')`,
      args: [data, pix],
    })), 'write');
  }

  return { buscarImportados, buscarMemoria, contasFixasPendentes, registrar, somarVendas, pixNoCaixa, salvarPixDoDia };
}

module.exports = { criarExtratoRepositorio };
