// server.js: lê a configuração, cria o banco real e LIGA o servidor numa porta.
// É o arquivo executado com "npm start" ou "npm run dev".

const fs = require('fs');
const { criarBanco } = require('./db');
const { criarApp } = require('./app');
const { criarProvedorOllama } = require('./ia/provedorOllama');
const { fazerBackupDoDia, pastaDoBackup } = require('./utils/backup');
const { hoje } = require('./utils/datas');

// Lê o arquivo .env (se existir) para as variáveis de ambiente.
// No deploy, as variáveis costumam ser definidas direto no serviço de hospedagem, sem .env.
try {
  process.loadEnvFile();
} catch (erro) {
  if (erro.code !== 'ENOENT') throw erro;
}

// Usa a porta definida no ambiente (útil no deploy) ou 3000 no seu computador.
const PORT = process.env.PORT || 3000;

// Banco local: arquivo data/caixa.db (a pasta data/ está no .gitignore e nunca vai para o GitHub).
const DATABASE_URL = process.env.DATABASE_URL || 'file:data/caixa.db';

// IA local (Ollama). Se o Ollama estiver desligado, só as funções de IA ficam indisponíveis.
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const OLLAMA_MODELO = process.env.OLLAMA_MODELO || 'qwen3:4b';

async function iniciar() {
  fs.mkdirSync('data', { recursive: true });
  const db = await criarBanco(DATABASE_URL);

  // Backup diário do banco local (o modo demonstração desliga, porque os dados dele são fictícios).
  if (DATABASE_URL.startsWith('file:') && process.env.BACKUP !== 'desligado') {
    // Se a pasta do backup não estiver disponível, avisa e sobe o sistema assim mesmo.
    try {
      const copia = await fazerBackupDoDia({ db, pasta: pastaDoBackup(), dataHoje: hoje() });
      if (copia) console.log(`Backup do dia salvo em ${copia}`);
    } catch (erro) {
      console.warn(`ATENÇÃO: não foi possível fazer o backup do dia em ${pastaDoBackup()}: ${erro.message}`);
    }
  }

  const app = criarApp({
    db,
    autenticacao: { senhaHash: process.env.SENHA_HASH, segredo: process.env.JWT_SEGREDO },
    ia: criarProvedorOllama({ url: OLLAMA_URL, modelo: OLLAMA_MODELO }),
  });

  app.listen(PORT, () => {
    console.log(`Caixa em Dia rodando em http://localhost:${PORT}`);
  });
}

// Falha cedo: sem senha configurada, o servidor NÃO sobe (em vez de ficar aberto).
iniciar().catch((erro) => {
  console.error(`Não foi possível iniciar: ${erro.message}`);
  process.exit(1);
});
