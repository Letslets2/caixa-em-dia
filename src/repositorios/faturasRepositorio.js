// faturasRepositorio.js: todo o SQL das faturas dos cartões.

// O banco guarda "pago" como 0 ou 1; para o resto do sistema, devolvemos true/false.
function paraObjeto(linha) {
  return linha ? { ...linha, pago: linha.pago === 1 } : null;
}

function criarFaturasRepositorio(db) {
  async function buscarPorId(id) {
    const resultado = await db.execute({ sql: 'SELECT * FROM faturas WHERE id = ?', args: [id] });
    return paraObjeto(resultado.rows[0]);
  }

  async function inserir(fatura) {
    const resultado = await db.execute({
      sql: 'INSERT INTO faturas (cartao, valor_centavos, vencimento) VALUES (?, ?, ?)',
      args: [fatura.cartao, fatura.valor_centavos, fatura.vencimento],
    });
    return buscarPorId(Number(resultado.lastInsertRowid));
  }

  // status: 'pendente', 'paga' ou undefined (todas). Ordena pelo vencimento.
  async function listar(status) {
    let sql = 'SELECT * FROM faturas';
    const args = [];

    if (status === 'pendente' || status === 'paga') {
      sql += ' WHERE pago = ?';
      args.push(status === 'paga' ? 1 : 0);
    }

    sql += ' ORDER BY vencimento, id';
    const resultado = await db.execute({ sql, args });
    return resultado.rows.map(paraObjeto);
  }

  async function marcarComoPaga(id, dataPagamento) {
    await db.execute({
      sql: 'UPDATE faturas SET pago = 1, data_pagamento = ? WHERE id = ?',
      args: [dataPagamento, id],
    });
    return buscarPorId(id);
  }

  // Devolve true se apagou, false se não existia.
  async function apagar(id) {
    const resultado = await db.execute({ sql: 'DELETE FROM faturas WHERE id = ?', args: [id] });
    return resultado.rowsAffected > 0;
  }

  return { buscarPorId, inserir, listar, marcarComoPaga, apagar };
}

module.exports = { criarFaturasRepositorio };
