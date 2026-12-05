// despesasRepositorio.js: a ÚNICA parte do sistema que fala com o banco.
//
// Todo o SQL de despesas fica aqui. Se um dia o banco mudar (ex.: SQLite -> MySQL),
// só este arquivo precisa mudar; o serviço e as rotas continuam iguais.
//
// Os "?" são parâmetros: o valor nunca é colado direto no SQL (evita SQL injection).

// O banco guarda "pago" como 0 ou 1; para o resto do sistema, devolvemos true/false.
function paraObjeto(linha) {
  return linha ? { ...linha, pago: linha.pago === 1 } : null;
}

function criarDespesasRepositorio(db) {
  async function buscarPorId(id) {
    const resultado = await db.execute({ sql: 'SELECT * FROM despesas WHERE id = ?', args: [id] });
    return paraObjeto(resultado.rows[0]);
  }

  async function inserir(despesa) {
    const resultado = await db.execute({
      sql: `INSERT INTO despesas
              (descricao, categoria, estabelecimento, valor_centavos, data_compra,
               forma_pagamento, cartao, vencimento, pago, data_pagamento)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        despesa.descricao, despesa.categoria, despesa.estabelecimento, despesa.valor_centavos,
        despesa.data_compra, despesa.forma_pagamento, despesa.cartao, despesa.vencimento,
        despesa.pago ? 1 : 0, despesa.data_pagamento,
      ],
    });
    return buscarPorId(Number(resultado.lastInsertRowid));
  }

  // status: 'pendente', 'paga' ou undefined (todas).
  async function listar(status) {
    let sql = 'SELECT * FROM despesas';
    const args = [];

    if (status === 'pendente' || status === 'paga') {
      sql += ' WHERE pago = ?';
      args.push(status === 'paga' ? 1 : 0);
    }

    sql += ' ORDER BY data_compra DESC, id DESC';
    const resultado = await db.execute({ sql, args });
    return resultado.rows.map(paraObjeto);
  }

  async function marcarComoPaga(id, dataPagamento) {
    await db.execute({
      sql: 'UPDATE despesas SET pago = 1, data_pagamento = ? WHERE id = ?',
      args: [dataPagamento, id],
    });
    return buscarPorId(id);
  }

  // Devolve true se apagou, false se não existia.
  async function apagar(id) {
    const resultado = await db.execute({ sql: 'DELETE FROM despesas WHERE id = ?', args: [id] });
    return resultado.rowsAffected > 0;
  }

  // Soma as despesas do mês por categoria, pela DATA DA COMPRA (regime de competência):
  // a compra no cartão conta no mês em que foi feita, mesmo que a fatura seja paga depois.
  async function somarPorCategoriaNoMes(mes) {
    const resultado = await db.execute({
      sql: `SELECT categoria, SUM(valor_centavos) AS total
            FROM despesas
            WHERE data_compra LIKE ?
            GROUP BY categoria
            ORDER BY total DESC`,
      args: [`${mes}-%`],
    });
    return resultado.rows;
  }

  // Despesas de um mês, com filtros opcionais (usada pela ferramenta do agente de IA).
  // O lugar é procurado por pedaço do nome, sem diferenciar maiúsculas ("atacado" acha "Atacado Exemplo").
  async function buscarNoMes({ mes, categoria, estabelecimento }) {
    let sql = 'SELECT * FROM despesas WHERE data_compra LIKE ?';
    const args = [`${mes}-%`];
    if (categoria) {
      sql += ' AND categoria = ?';
      args.push(categoria);
    }
    if (estabelecimento) {
      sql += ' AND LOWER(estabelecimento) LIKE ?';
      args.push(`%${estabelecimento.toLowerCase()}%`);
    }
    sql += ' ORDER BY data_compra DESC, id DESC';
    const resultado = await db.execute({ sql, args });
    return resultado.rows.map(paraObjeto);
  }

  return { buscarPorId, inserir, listar, marcarComoPaga, apagar, somarPorCategoriaNoMes, buscarNoMes };
}

module.exports = { criarDespesasRepositorio };
