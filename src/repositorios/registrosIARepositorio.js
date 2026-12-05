// registrosIARepositorio.js: guarda e lista os registros do agente de IA.
// Os passos (ferramentas chamadas) vão como JSON num campo de texto.

const LIMITE_MAXIMO = 100;

function paraObjeto(linha) {
  return { ...linha, passos: JSON.parse(linha.passos) };
}

function criarRegistrosIARepositorio(db) {
  async function inserir(registro) {
    await db.execute({
      sql: `INSERT INTO registros_ia (pergunta, passos, resposta, situacao, motivo, modelo, duracao_ms, tokens)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        registro.pergunta, JSON.stringify(registro.passos), registro.resposta ?? null, registro.situacao,
        registro.motivo ?? null, registro.modelo ?? null, registro.duracao_ms, registro.tokens,
      ],
    });
  }

  // Os mais recentes primeiro.
  async function listarRecentes(limite = 20) {
    const resultado = await db.execute({
      sql: 'SELECT * FROM registros_ia ORDER BY id DESC LIMIT ?',
      args: [Math.min(Math.max(1, limite), LIMITE_MAXIMO)],
    });
    return resultado.rows.map(paraObjeto);
  }

  return { inserir, listarRecentes };
}

module.exports = { criarRegistrosIARepositorio };
