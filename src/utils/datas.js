// datas.js: funções de data. O sistema guarda datas como texto AAAA-MM-DD (padrão ISO).

// Data de hoje no formato AAAA-MM-DD, no fuso do computador.
function hoje() {
  const d = new Date();
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

// Confere se o texto está no formato AAAA-MM-DD e se é uma data que existe.
// Ex.: '2026-12-01' é válida; '2026-02-30' e '01/12/2026' não são.
function ehDataValida(texto) {
  if (typeof texto !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) {
    return false;
  }
  const [ano, mes, dia] = texto.split('-').map(Number);
  const data = new Date(ano, mes - 1, dia);
  // Se o dia não existe (ex.: 30 de fevereiro), o JavaScript "pula" para o mês seguinte.
  // Por isso conferimos se ano, mês e dia continuam os mesmos.
  return data.getFullYear() === ano && data.getMonth() === mes - 1 && data.getDate() === dia;
}

module.exports = { hoje, ehDataValida };
