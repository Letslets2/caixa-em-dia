// rotas/despesas.js: as rotas REST de despesas.
//
// Neste bloco a lógica fica direto nas rotas, para o fluxo ficar visível num lugar só.
// No bloco 3, vamos separar em camadas (rota -> serviço -> repositório) e adicionar validação.

const express = require('express');

// Data de hoje no formato AAAA-MM-DD, no fuso do computador.
function hoje() {
  const d = new Date();
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

// O banco guarda "pago" como 0 ou 1; para quem usa a API, devolvemos true/false.
function formatar(linha) {
  return { ...linha, pago: linha.pago === 1 };
}

// Recebe o banco por parâmetro (injeção de dependência): o servidor passa o banco real
// e os testes passam um banco em memória.
function criarRotasDespesas(db) {
  const router = express.Router();

  async function buscarPorId(id) {
    const resultado = await db.execute({ sql: 'SELECT * FROM despesas WHERE id = ?', args: [id] });
    return resultado.rows[0];
  }

  // POST /despesas: cadastra uma despesa.
  router.post('/', async (req, res) => {
    const { descricao, categoria, estabelecimento, valor_centavos, forma_pagamento, cartao, vencimento } = req.body;
    const data_compra = req.body.data_compra || hoje();

    // Regra do negócio: boleto nasce pendente; dinheiro, Pix e cartão já saem pagos.
    const pago = forma_pagamento === 'boleto' ? 0 : 1;
    const data_pagamento = pago ? data_compra : null;

    // Os "?" são parâmetros: o valor nunca é colado direto no SQL (evita SQL injection).
    const resultado = await db.execute({
      sql: `INSERT INTO despesas
              (descricao, categoria, estabelecimento, valor_centavos, data_compra,
               forma_pagamento, cartao, vencimento, pago, data_pagamento)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [descricao, categoria, estabelecimento, valor_centavos, data_compra,
        forma_pagamento, cartao ?? null, vencimento ?? null, pago, data_pagamento],
    });

    const criada = await buscarPorId(Number(resultado.lastInsertRowid));
    res.status(201).json(formatar(criada));
  });

  // GET /despesas: lista as despesas. Filtro opcional: ?status=pendente ou ?status=paga
  router.get('/', async (req, res) => {
    let sql = 'SELECT * FROM despesas';
    const args = [];

    if (req.query.status === 'pendente') {
      sql += ' WHERE pago = ?';
      args.push(0);
    } else if (req.query.status === 'paga') {
      sql += ' WHERE pago = ?';
      args.push(1);
    }

    sql += ' ORDER BY data_compra DESC, id DESC';
    const resultado = await db.execute({ sql, args });
    res.status(200).json(resultado.rows.map(formatar));
  });

  // GET /despesas/:id: mostra uma despesa.
  router.get('/:id', async (req, res) => {
    const despesa = await buscarPorId(req.params.id);
    if (!despesa) {
      return res.status(404).json({ erro: 'Despesa não encontrada' });
    }
    res.status(200).json(formatar(despesa));
  });

  // PATCH /despesas/:id/pagar: marca um boleto como pago.
  router.patch('/:id/pagar', async (req, res) => {
    const despesa = await buscarPorId(req.params.id);
    if (!despesa) {
      return res.status(404).json({ erro: 'Despesa não encontrada' });
    }
    if (despesa.pago === 1) {
      // 409 Conflict: o pedido conflita com o estado atual (já está paga).
      return res.status(409).json({ erro: 'Despesa já está paga' });
    }

    const data_pagamento = req.body?.data_pagamento || hoje();
    await db.execute({
      sql: 'UPDATE despesas SET pago = 1, data_pagamento = ? WHERE id = ?',
      args: [data_pagamento, req.params.id],
    });

    res.status(200).json(formatar(await buscarPorId(req.params.id)));
  });

  // DELETE /despesas/:id: apaga uma despesa.
  router.delete('/:id', async (req, res) => {
    const resultado = await db.execute({ sql: 'DELETE FROM despesas WHERE id = ?', args: [req.params.id] });
    if (resultado.rowsAffected === 0) {
      return res.status(404).json({ erro: 'Despesa não encontrada' });
    }
    // 204 No Content: deu certo e não há nada para devolver.
    res.status(204).end();
  });

  return router;
}

module.exports = { criarRotasDespesas, hoje };
