// db.js: conecta ao banco de dados e cria as tabelas.
//
// Usamos o libSQL (@libsql/client), compatível com SQLite:
// - no computador, o banco é um arquivo (ex.: file:data/caixa.db)
// - nos testes, o banco fica só na memória (:memory:) e some no fim
// - no deploy, a mesma biblioteca pode apontar para um banco na nuvem

const { createClient } = require('@libsql/client');

const CATEGORIAS = ['Alimentos', 'Bebidas', 'Quentinhas', 'Descartáveis', 'Gás', 'Outros'];
const FORMAS_PAGAMENTO = ['dinheiro', 'pix', 'cartao', 'boleto'];

// Monta a lista para o CHECK do SQL: 'Alimentos', 'Bebidas', ...
const listaSql = (valores) => valores.map((v) => `'${v}'`).join(', ');

async function criarBanco(url) {
  const db = createClient({ url });

  // Datas ficam como texto no formato AAAA-MM-DD (ex.: 2026-12-01).
  // Valores ficam em centavos inteiros (R$ 340,50 = 34050).
  // Os CHECKs são uma última barreira: mesmo que a API deixe passar algo errado,
  // o banco recusa.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS despesas (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      descricao        TEXT    NOT NULL,
      categoria        TEXT    NOT NULL CHECK (categoria IN (${listaSql(CATEGORIAS)})),
      estabelecimento  TEXT    NOT NULL,
      valor_centavos   INTEGER NOT NULL CHECK (valor_centavos > 0),
      data_compra      TEXT    NOT NULL,
      forma_pagamento  TEXT    NOT NULL CHECK (forma_pagamento IN (${listaSql(FORMAS_PAGAMENTO)})),
      cartao           TEXT,
      vencimento       TEXT,
      pago             INTEGER NOT NULL DEFAULT 0 CHECK (pago IN (0, 1)),
      data_pagamento   TEXT,
      criado_em        TEXT    NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // Fechamento do caixa: um por dia. A data é a chave primária, então o próprio banco
  // impede dois fechamentos no mesmo dia. O total NÃO é guardado: é calculado
  // (cartão + Pix + dinheiro) para nunca ficar diferente da soma.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS fechamentos (
      data               TEXT    PRIMARY KEY,
      cartao_centavos    INTEGER NOT NULL CHECK (cartao_centavos >= 0),
      pix_centavos       INTEGER NOT NULL CHECK (pix_centavos >= 0),
      dinheiro_centavos  INTEGER NOT NULL CHECK (dinheiro_centavos >= 0),
      atualizado_em      TEXT    NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // Faturas dos cartões: só LEMBRETE de pagamento. Não entram no lucro, porque cada compra
  // no cartão já foi lançada como despesa no dia em que foi feita (regime de competência).
  await db.execute(`
    CREATE TABLE IF NOT EXISTS faturas (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      cartao          TEXT    NOT NULL,
      valor_centavos  INTEGER NOT NULL CHECK (valor_centavos > 0),
      vencimento      TEXT    NOT NULL,
      pago            INTEGER NOT NULL DEFAULT 0 CHECK (pago IN (0, 1)),
      data_pagamento  TEXT,
      criado_em       TEXT    NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // Registros da IA (observabilidade): cada pergunta ao agente, as ferramentas que ele usou,
  // o tempo e se a resposta foi aprovada. Ficam só no banco local (nunca no repositório).
  await db.execute(`
    CREATE TABLE IF NOT EXISTS registros_ia (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      criado_em   TEXT    NOT NULL DEFAULT (datetime('now')),
      pergunta    TEXT    NOT NULL,
      passos      TEXT    NOT NULL,
      resposta    TEXT,
      situacao    TEXT    NOT NULL CHECK (situacao IN ('aprovada', 'recusada', 'limite_de_passos', 'erro')),
      motivo      TEXT,
      modelo      TEXT,
      duracao_ms  INTEGER NOT NULL,
      tokens      INTEGER NOT NULL
    )
  `);

  return db;
}

module.exports = { criarBanco, CATEGORIAS, FORMAS_PAGAMENTO };
