// backup.js: uma cópia do banco por dia, guardando só as mais recentes.
//
// Roda quando o sistema liga (npm start). Usa "VACUUM INTO", do próprio SQLite: ele grava uma cópia
// CONSISTENTE do banco num arquivo novo (diferente de copiar o arquivo com o sistema gravando no meio).
// As cópias ficam em data/backups/ (fora do Git, como todo o data/).

const fs = require('fs');
const path = require('path');

const PREFIXO = 'caixa-';

// db: o banco já aberto. pasta: onde guardar. dataHoje: AAAA-MM-DD. manter: quantas cópias guardar.
// Devolve o caminho da cópia de hoje, ou null se ela já existia.
async function fazerBackupDoDia({ db, pasta, dataHoje, manter = 7 }) {
  fs.mkdirSync(pasta, { recursive: true });
  const destino = path.join(pasta, `${PREFIXO}${dataHoje}.db`);
  if (fs.existsSync(destino)) return null; // já tem a cópia de hoje

  await db.execute({ sql: 'VACUUM INTO ?', args: [destino] });

  // Apaga as mais antigas. O nome tem a data (AAAA-MM-DD), então a ordem alfabética é a ordem das datas.
  const copias = fs.readdirSync(pasta).filter((nome) => /^caixa-\d{4}-\d{2}-\d{2}\.db$/.test(nome)).sort();
  for (const antiga of copias.slice(0, Math.max(0, copias.length - manter))) {
    fs.rmSync(path.join(pasta, antiga));
  }
  return destino;
}

module.exports = { fazerBackupDoDia };
