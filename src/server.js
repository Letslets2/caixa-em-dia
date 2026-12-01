// server.js: LIGA o servidor numa porta.
// É o arquivo executado com "npm start" ou "npm run dev".

const app = require('./app');

// Usa a porta definida no ambiente (útil no deploy) ou 3000 no seu computador.
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Caixa em Dia rodando em http://localhost:${PORT}`);
});
