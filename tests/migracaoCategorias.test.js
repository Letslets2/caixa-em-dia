// Banco criado antes de uma categoria nova: o CHECK antigo recusaria o nome novo.
// Ao abrir, criarBanco recria as tabelas com o CHECK atualizado, sem perder os dados.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createClient } = require('@libsql/client');
const { criarBanco, CATEGORIA_BANCO } = require('../src/db');

let pasta;
beforeEach(() => { pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'caixa-')); });
// No Windows o arquivo pode continuar preso por um instante depois de fechado: a limpeza não deve falhar o teste.
afterEach(() => { try { fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }); } catch { /* fica no temporário */ } });

it('atualiza o CHECK das categorias e mantém as despesas, os itens e as contas fixas', async () => {
  const url = `file:${path.join(pasta, 'antigo.db').replace(/\\/g, '/')}`;
  const novo = await criarBanco(url);
  // Simula o banco antigo: recria despesa_itens e contas_fixas com o CHECK sem a categoria do banco.
  const antigo = (sql) => sql.replace(`'${CATEGORIA_BANCO}', `, '');
  for (const tabela of ['despesa_itens', 'contas_fixas']) {
    const { rows } = await novo.execute({ sql: "SELECT sql FROM sqlite_master WHERE name = ?", args: [tabela] });
    await novo.execute('PRAGMA foreign_keys = OFF');
    await novo.execute(`DROP TABLE ${tabela}`);
    await novo.execute(antigo(rows[0].sql));
    await novo.execute('PRAGMA foreign_keys = ON');
  }
  await novo.execute(`INSERT INTO despesas (id, descricao, estabelecimento, valor_centavos, data_compra, forma_pagamento, pago)
                      VALUES (1, 'Carne', 'Açougue Exemplo', 5000, '2026-12-01', 'pix', 1)`);
  await novo.execute("INSERT INTO despesa_itens (despesa_id, tipo, categoria, valor_centavos) VALUES (1, 'trabalho', 'Alimentos', 5000)");
  await novo.execute("INSERT INTO contas_fixas (id, nome, forma, inicio_mes) VALUES (1, 'Cartão Exemplo', 'fatura', '2026-12')");
  await novo.execute("INSERT INTO contas_fixas_mes (conta_fixa_id, mes) VALUES (1, '2026-12')");
  await expect(novo.execute(`INSERT INTO despesa_itens (despesa_id, tipo, categoria, valor_centavos)
                             VALUES (1, 'trabalho', '${CATEGORIA_BANCO}', 100)`)).rejects.toThrow(/CHECK/);
  novo.close();

  const db = await criarBanco(url);

  await db.execute(`INSERT INTO despesa_itens (despesa_id, tipo, categoria, valor_centavos)
                    VALUES (1, 'trabalho', '${CATEGORIA_BANCO}', 100)`);
  const itens = (await db.execute('SELECT categoria FROM despesa_itens ORDER BY id')).rows.map((r) => r.categoria);
  expect(itens).toEqual(['Alimentos', CATEGORIA_BANCO]);
  expect((await db.execute('SELECT COUNT(*) AS n FROM contas_fixas_mes')).rows[0].n).toBe(1);
  // A chave estrangeira continua valendo: apagar a despesa apaga os itens.
  await db.execute('DELETE FROM despesas WHERE id = 1');
  expect((await db.execute('SELECT COUNT(*) AS n FROM despesa_itens')).rows[0].n).toBe(0);
  expect((await db.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
  db.close();
});
