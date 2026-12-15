// memoriaRepositorio.js: o SQL da memória de categorias (como cada produto foi classificado).

function criarMemoriaRepositorio(db) {
  // Busca várias chaves de uma vez. Devolve um Map: chave -> { tipo, categoria }.
  async function buscar(chaves) {
    const unicas = [...new Set(chaves)];
    if (unicas.length === 0) return new Map();
    const resultado = await db.execute({
      sql: `SELECT chave, tipo, categoria FROM memoria_categorias WHERE chave IN (${unicas.map(() => '?').join(', ')})`,
      args: unicas,
    });
    return new Map(resultado.rows.map(({ chave, tipo, categoria }) => [chave, { tipo, categoria }]));
  }

  // Grava ou atualiza (a escolha mais recente vale) numa transação.
  async function lembrar(registros) {
    if (registros.length === 0) return;
    await db.batch(registros.map(({ chave, tipo, categoria }) => ({
      sql: `INSERT INTO memoria_categorias (chave, tipo, categoria) VALUES (?, ?, ?)
            ON CONFLICT(chave) DO UPDATE SET
              tipo = excluded.tipo, categoria = excluded.categoria, atualizado_em = datetime('now')`,
      args: [chave, tipo, categoria],
    })), 'write');
  }

  return { buscar, lembrar };
}

module.exports = { criarMemoriaRepositorio };
