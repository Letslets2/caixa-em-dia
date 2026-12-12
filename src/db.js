// db.js: conecta ao banco de dados e cria as tabelas.
//
// Usamos o libSQL (@libsql/client), compatível com SQLite:
// - no computador, o banco é um arquivo (ex.: file:data/caixa.db)
// - nos testes, o banco fica só na memória (:memory:) e some no fim
// - no deploy, a mesma biblioteca pode apontar para um banco na nuvem

const { createClient } = require('@libsql/client');

// Cada gasto é do comércio (trabalho) ou da casa (pessoal), e cada tipo tem as suas categorias.
// "Outros" existe nos dois: a categoria só faz sentido junto com o tipo.
const TIPOS = ['trabalho', 'pessoal'];
const CATEGORIAS = {
  trabalho: ['Alimentos', 'Bebidas', 'Quentinhas', 'Descartáveis', 'Gás', 'Limpeza', 'Internet',
    'Taxas e impostos (MEI)', 'Outros'],
  pessoal: ['Moradia', 'Contas da casa', 'Mercado da casa', 'Farmácia e saúde', 'Transporte e combustível',
    'Lazer', 'Pets', 'Outros'],
};
// Todos os nomes, sem repetir (para listas em que o tipo não importa, como o filtro da IA).
const TODAS_AS_CATEGORIAS = [...new Set([...CATEGORIAS.trabalho, ...CATEGORIAS.pessoal])];

// debito: sai da conta na hora. credito: entra na fatura do cartão. boleto: fica a pagar.
const FORMAS_PAGAMENTO = ['dinheiro', 'pix', 'debito', 'credito', 'boleto'];

// Monta a lista para o CHECK do SQL: 'Alimentos', 'Bebidas', ...
// (Os valores são fixos, escritos aqui no código: nunca vêm do usuário.)
const listaSql = (valores) => valores.map((v) => `'${v}'`).join(', ');

async function criarBanco(url) {
  const db = createClient({ url });

  // Chaves estrangeiras: o banco não deixa um item existir sem a sua despesa.
  // (O libSQL já liga por padrão; deixamos explícito para não depender disso.)
  await db.execute('PRAGMA foreign_keys = ON');

  // Datas ficam como texto no formato AAAA-MM-DD (ex.: 2026-12-01).
  // Valores ficam em centavos inteiros (R$ 340,50 = 34050).
  // Os CHECKs são uma última barreira: mesmo que a API deixe passar algo errado,
  // o banco recusa.

  // Faturas dos cartões de crédito. Não entram no resultado: cada compra no crédito já é
  // lançada como despesa no dia em que foi feita (regime de competência).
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

  // Despesa = UM pagamento (a nota do mercado, o boleto, o Pix). O total é a soma dos itens.
  // fatura_id: a fatura em que a compra no crédito foi conferida (usado na conferência de faturas).
  await db.execute(`
    CREATE TABLE IF NOT EXISTS despesas (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      descricao        TEXT    NOT NULL,
      estabelecimento  TEXT    NOT NULL,
      valor_centavos   INTEGER NOT NULL CHECK (valor_centavos > 0),
      data_compra      TEXT    NOT NULL,
      forma_pagamento  TEXT    NOT NULL CHECK (forma_pagamento IN (${listaSql(FORMAS_PAGAMENTO)})),
      cartao           TEXT,
      vencimento       TEXT,
      pago             INTEGER NOT NULL DEFAULT 0 CHECK (pago IN (0, 1)),
      data_pagamento   TEXT,
      fatura_id        INTEGER REFERENCES faturas(id) ON DELETE SET NULL,
      criado_em        TEXT    NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // Itens da despesa: quanto foi de cada categoria (ex.: a nota do mercado teve R$ 300 de
  // Alimentos e R$ 100 de Bebidas). Uma despesa sem divisão tem um item só, com o total.
  // ON DELETE CASCADE: ao apagar a despesa, os itens dela saem junto.
  // O CHECK garante que a categoria pertence ao tipo (Alimentos só existe em trabalho).
  await db.execute(`
    CREATE TABLE IF NOT EXISTS despesa_itens (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      despesa_id      INTEGER NOT NULL REFERENCES despesas(id) ON DELETE CASCADE,
      tipo            TEXT    NOT NULL CHECK (tipo IN (${listaSql(TIPOS)})),
      categoria       TEXT    NOT NULL,
      valor_centavos  INTEGER NOT NULL CHECK (valor_centavos > 0),
      CHECK (
        (tipo = 'trabalho' AND categoria IN (${listaSql(CATEGORIAS.trabalho)}))
        OR (tipo = 'pessoal' AND categoria IN (${listaSql(CATEGORIAS.pessoal)}))
      )
    )
  `);
  await db.execute('CREATE INDEX IF NOT EXISTS idx_itens_despesa ON despesa_itens (despesa_id)');

  // Receitas do dia (fechamento do caixa): uma linha por dia. A data é a chave primária, então
  // o próprio banco impede dois fechamentos no mesmo dia. O total NÃO é guardado: é calculado
  // (débito + crédito + Pix + dinheiro) para nunca ficar diferente da soma.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS fechamentos (
      data               TEXT    PRIMARY KEY,
      debito_centavos    INTEGER NOT NULL CHECK (debito_centavos >= 0),
      credito_centavos   INTEGER NOT NULL CHECK (credito_centavos >= 0),
      pix_centavos       INTEGER NOT NULL CHECK (pix_centavos >= 0),
      dinheiro_centavos  INTEGER NOT NULL CHECK (dinheiro_centavos >= 0),
      atualizado_em      TEXT    NOT NULL DEFAULT (datetime('now'))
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

module.exports = { criarBanco, TIPOS, CATEGORIAS, TODAS_AS_CATEGORIAS, FORMAS_PAGAMENTO };
