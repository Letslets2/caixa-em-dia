// server.js: cria o banco real e LIGA o servidor numa porta.
// É o arquivo executado com "npm start" ou "npm run dev".

const fs = require('fs');
const { criarBanco } = require('./db');
const { criarApp } = require('./app');

// Usa a porta definida no ambiente (útil no deploy) ou 3000 no seu computador.
const PORT = process.env.PORT || 3000;

// Banco local: arquivo data/caixa.db (a pasta data/ está no .gitignore e nunca vai para o GitHub).
const DATABASE_URL = process.env.DATABASE_URL || 'file:data/caixa.db';

async function iniciar() {
  fs.mkdirSync('data', { recursive: true });
  const db = await criarBanco(DATABASE_URL);
  const app = criarApp({ db });

  app.listen(PORT, () => {
    console.log(`Caixa em Dia rodando em http://localhost:${PORT}`);
  });
}

iniciar();
