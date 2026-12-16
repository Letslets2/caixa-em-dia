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

// Maquininhas de cartão e as formas que vêm nos relatórios de vendas delas.
const MAQUINAS = ['stone', 'getnet'];
const FORMAS_MAQUININHA = ['debito', 'credito', 'pix', 'voucher'];
// As taxas das maquininhas são despesa do comércio, mas não são lançadas à mão: o resumo
// calcula a partir das vendas importadas. Por isso esta categoria não está em CATEGORIAS.
const CATEGORIA_TAXAS = 'Taxas das maquininhas';

// Contas fixas (todo mês): fatura de cartão, conta que a pessoa paga (boleto/Pix) ou débito automático.
const FORMAS_CONTA_FIXA = ['fatura', 'boleto', 'debito_automatico'];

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
  // chave_nota: a chave de acesso da nota fiscal importada (44 dígitos), para não importar duas vezes.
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
      chave_nota       TEXT,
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

  // Bancos criados antes da importação de notas não têm a coluna: acrescenta (sem perder dados).
  const colunasDespesas = (await db.execute('PRAGMA table_info(despesas)')).rows.map((c) => c.name);
  if (!colunasDespesas.includes('chave_nota')) {
    await db.execute('ALTER TABLE despesas ADD COLUMN chave_nota TEXT');
  }
  // UNIQUE: o próprio banco impede a mesma nota duas vezes (despesas sem nota ficam com NULL,
  // e o SQLite permite vários NULL num índice único).
  await db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_despesas_chave_nota ON despesas (chave_nota)');

  // Memória de categorias: como cada produto foi classificado da última vez.
  // chave: "ean:7890000000017" (código de barras) ou "desc:CEBOLA NAC KG" (sem código).
  await db.execute(`
    CREATE TABLE IF NOT EXISTS memoria_categorias (
      chave          TEXT PRIMARY KEY,
      tipo           TEXT NOT NULL CHECK (tipo IN (${listaSql(TIPOS)})),
      categoria      TEXT NOT NULL,
      atualizado_em  TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (
        (tipo = 'trabalho' AND categoria IN (${listaSql(CATEGORIAS.trabalho)}))
        OR (tipo = 'pessoal' AND categoria IN (${listaSql(CATEGORIAS.pessoal)}))
      )
    )
  `);

  // Receitas DIGITADAS do dia: o dinheiro em espécie e o Pix que cai direto na conta (sem
  // maquininha). Uma linha por dia: a data é a chave primária, então o banco impede dois
  // caixas no mesmo dia. Débito, crédito e o Pix das máquinas vêm de vendas_maquininhas.
  const colunasAntigas = (await db.execute('PRAGMA table_info(fechamentos)')).rows.map((c) => c.name);
  if (colunasAntigas.includes('debito_centavos')) {
    // Banco criado antes da importação das maquininhas. Melhor parar com uma mensagem clara
    // do que somar receitas no formato errado.
    throw new Error('O banco está no formato antigo do caixa (antes da importação das maquininhas). '
      + 'Faça uma cópia do arquivo do banco e apague-o para o sistema criar um novo.');
  }
  await db.execute(`
    CREATE TABLE IF NOT EXISTS fechamentos (
      data                TEXT    PRIMARY KEY,
      dinheiro_centavos   INTEGER NOT NULL CHECK (dinheiro_centavos >= 0),
      pix_conta_centavos  INTEGER NOT NULL CHECK (pix_conta_centavos >= 0),
      atualizado_em       TEXT    NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // Vendas das maquininhas, importadas dos relatórios (CSV) da Stone e da Getnet, já somadas
  // por dia, máquina e forma. A chave (data, maquina, forma) faz a importação SUBSTITUIR os
  // valores do dia: importar o mesmo relatório duas vezes não duplica a receita.
  // O voucher (vale-refeição) fica separado aqui, mas soma junto com o crédito no resumo.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS vendas_maquininhas (
      data            TEXT    NOT NULL,
      maquina         TEXT    NOT NULL CHECK (maquina IN (${listaSql(MAQUINAS)})),
      forma           TEXT    NOT NULL CHECK (forma IN (${listaSql(FORMAS_MAQUININHA)})),
      quantidade      INTEGER NOT NULL CHECK (quantidade > 0),
      bruto_centavos  INTEGER NOT NULL CHECK (bruto_centavos > 0),
      taxa_centavos   INTEGER NOT NULL CHECK (taxa_centavos >= 0),
      importado_em    TEXT    NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (data, maquina, forma)
    )
  `);

  // Contas fixas: o "molde" de cada conta que se repete todo mês (plano de saúde, faturas...).
  // dia_vencimento NULL = conta sem dia certo (ex.: celular). valor_centavos NULL = valor muda todo mês.
  // inicio_mes: primeiro mês em que o sistema cria a conta (AAAA-MM). Fatura não tem categoria:
  // ela é só o lembrete de pagamento; as compras do cartão é que são despesas.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS contas_fixas (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      nome            TEXT    NOT NULL,
      forma           TEXT    NOT NULL CHECK (forma IN (${listaSql(FORMAS_CONTA_FIXA)})),
      dia_vencimento  INTEGER CHECK (dia_vencimento BETWEEN 1 AND 31),
      tipo            TEXT    CHECK (tipo IN (${listaSql(TIPOS)})),
      categoria       TEXT,
      valor_centavos  INTEGER CHECK (valor_centavos > 0),
      inicio_mes      TEXT    NOT NULL,
      ativa           INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0, 1)),
      criado_em       TEXT    NOT NULL DEFAULT (datetime('now')),
      CHECK (
        (forma = 'fatura' AND tipo IS NULL AND categoria IS NULL)
        OR (tipo = 'trabalho' AND categoria IN (${listaSql(CATEGORIAS.trabalho)}))
        OR (tipo = 'pessoal' AND categoria IN (${listaSql(CATEGORIAS.pessoal)}))
      )
    )
  `);

  // A conta fixa de cada mês. UNIQUE (conta, mês): gerar de novo não duplica.
  // situacao: pendente (aparece em Contas a pagar), paga (virou despesa ou fatura paga) ou pulada.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS contas_fixas_mes (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      conta_fixa_id   INTEGER NOT NULL REFERENCES contas_fixas(id) ON DELETE CASCADE,
      mes             TEXT    NOT NULL,
      vencimento      TEXT,
      valor_centavos  INTEGER CHECK (valor_centavos > 0),
      situacao        TEXT    NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'paga', 'pulada')),
      despesa_id      INTEGER REFERENCES despesas(id) ON DELETE SET NULL,
      fatura_id       INTEGER REFERENCES faturas(id) ON DELETE SET NULL,
      UNIQUE (conta_fixa_id, mes)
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

module.exports = {
  FORMAS_CONTA_FIXA,
  criarBanco, TIPOS, CATEGORIAS, TODAS_AS_CATEGORIAS, FORMAS_PAGAMENTO, MAQUINAS, FORMAS_MAQUININHA, CATEGORIA_TAXAS,
};
