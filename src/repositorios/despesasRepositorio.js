// despesasRepositorio.js: a ÚNICA parte do sistema que fala com o banco sobre despesas.
//
// Todo o SQL de despesas fica aqui. Se um dia o banco mudar (ex.: SQLite -> MySQL),
// só este arquivo precisa mudar; o serviço e as rotas continuam iguais.
//
// Os "?" são parâmetros: o valor nunca é colado direto no SQL (evita SQL injection).
//
// Uma despesa vem sempre com a lista dos seus itens: [{ tipo, categoria, valor_centavos }].

// O banco guarda "pago" como 0 ou 1; para o resto do sistema, devolvemos true/false.
function paraObjeto(linha, itens = []) {
  return linha ? { ...linha, pago: linha.pago === 1, itens } : null;
}

function criarDespesasRepositorio(db) {
  // Busca os itens de várias despesas de uma vez e agrupa por despesa: { 3: [...], 4: [...] }.
  async function itensPorDespesa(ids) {
    if (ids.length === 0) return {};
    const resultado = await db.execute({
      sql: `SELECT despesa_id, tipo, categoria, valor_centavos
            FROM despesa_itens
            WHERE despesa_id IN (${ids.map(() => '?').join(', ')})
            ORDER BY id`,
      args: ids,
    });
    const grupos = {};
    for (const { despesa_id, ...item } of resultado.rows) {
      (grupos[despesa_id] ??= []).push(item);
    }
    return grupos;
  }

  async function comItens(linhas) {
    const grupos = await itensPorDespesa(linhas.map((l) => l.id));
    return linhas.map((linha) => paraObjeto(linha, grupos[linha.id] ?? []));
  }

  // A despesa criada a partir de uma nota fiscal (pela chave de acesso), ou null.
  async function buscarPorChaveNota(chave) {
    const resultado = await db.execute({ sql: 'SELECT id FROM despesas WHERE chave_nota = ?', args: [chave] });
    return resultado.rows[0] ? buscarPorId(resultado.rows[0].id) : null;
  }

  async function buscarPorId(id) {
    const resultado = await db.execute({ sql: 'SELECT * FROM despesas WHERE id = ?', args: [id] });
    const [despesa] = await comItens(resultado.rows);
    return despesa ?? null;
  }

  // Grava a despesa e os itens numa TRANSAÇÃO (batch): ou grava tudo, ou nada.
  // Se um item for recusado pelo banco, a despesa também não fica salva pela metade.
  // O modo "write" trava o banco para escrita durante o batch, então o MAX(id) é a despesa
  // que acabou de ser inserida.
  async function inserir(despesa) {
    const [resultado] = await db.batch([
      {
        sql: `INSERT INTO despesas
                (descricao, estabelecimento, valor_centavos, data_compra,
                 forma_pagamento, cartao, vencimento, pago, data_pagamento, chave_nota)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          despesa.descricao, despesa.estabelecimento, despesa.valor_centavos, despesa.data_compra,
          despesa.forma_pagamento, despesa.cartao, despesa.vencimento, despesa.pago ? 1 : 0, despesa.data_pagamento,
          despesa.chave_nota ?? null,
        ],
      },
      ...despesa.itens.map((item) => ({
        sql: `INSERT INTO despesa_itens (despesa_id, tipo, categoria, valor_centavos)
              VALUES ((SELECT MAX(id) FROM despesas), ?, ?, ?)`,
        args: [item.tipo, item.categoria, item.valor_centavos],
      })),
    ], 'write');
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
    return comItens(resultado.rows);
  }

  async function marcarComoPaga(id, dataPagamento) {
    await db.execute({
      sql: 'UPDATE despesas SET pago = 1, data_pagamento = ? WHERE id = ?',
      args: [dataPagamento, id],
    });
    return buscarPorId(id);
  }

  // Devolve true se apagou, false se não existia. Os itens saem junto (ON DELETE CASCADE).
  async function apagar(id) {
    const resultado = await db.execute({ sql: 'DELETE FROM despesas WHERE id = ?', args: [id] });
    return resultado.rowsAffected > 0;
  }

  // Soma os ITENS do mês por tipo e categoria, pela DATA DA COMPRA (regime de competência):
  // a compra no crédito ou no boleto conta no mês em que foi feita, mesmo que seja paga depois.
  async function somarPorCategoriaNoMes(mes) {
    const resultado = await db.execute({
      sql: `SELECT i.tipo, i.categoria, SUM(i.valor_centavos) AS total
            FROM despesa_itens i
            JOIN despesas d ON d.id = i.despesa_id
            WHERE d.data_compra LIKE ?
            GROUP BY i.tipo, i.categoria
            ORDER BY total DESC`,
      args: [`${mes}-%`],
    });
    return resultado.rows;
  }

  // Itens de despesa de um mês, com filtros opcionais (usada pela ferramenta do agente de IA).
  // Cada linha é um item com os dados da despesa (data, descrição, lugar).
  // O lugar é procurado por pedaço do nome, sem diferenciar maiúsculas ("atacado" acha "Atacado Exemplo").
  async function buscarItensNoMes({ mes, tipo, categoria, estabelecimento }) {
    let sql = `SELECT d.id AS despesa_id, d.data_compra, d.descricao, d.estabelecimento,
                      i.tipo, i.categoria, i.valor_centavos
               FROM despesa_itens i
               JOIN despesas d ON d.id = i.despesa_id
               WHERE d.data_compra LIKE ?`;
    const args = [`${mes}-%`];
    if (tipo) {
      sql += ' AND i.tipo = ?';
      args.push(tipo);
    }
    if (categoria) {
      sql += ' AND i.categoria = ?';
      args.push(categoria);
    }
    if (estabelecimento) {
      sql += ' AND LOWER(d.estabelecimento) LIKE ?';
      args.push(`%${estabelecimento.toLowerCase()}%`);
    }
    sql += ' ORDER BY d.data_compra DESC, d.id DESC, i.id';
    const resultado = await db.execute({ sql, args });
    return resultado.rows;
  }

  return { buscarPorId, buscarPorChaveNota, inserir, listar, marcarComoPaga, apagar, somarPorCategoriaNoMes, buscarItensNoMes };
}

module.exports = { criarDespesasRepositorio };
