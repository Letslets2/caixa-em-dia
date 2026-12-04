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

// Mês atual no formato AAAA-MM (ex.: 2026-12).
function mesAtual() {
  return hoje().slice(0, 7);
}

// Confere se o texto é um mês no formato AAAA-MM (ex.: '2026-12'; '2026-13' não é).
function ehMesValido(texto) {
  return typeof texto === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(texto);
}

const UM_DIA_EM_MS = 24 * 60 * 60 * 1000;

// Converte 'AAAA-MM-DD' em milissegundos em UTC (meia-noite, sem fuso horário).
// Usamos UTC porque no horário local um dia pode ter 23 ou 25 horas (horário de verão),
// e aí a conta "diferença / 24h" pode errar por um dia.
function paraUTC(texto) {
  const [ano, mes, dia] = texto.split('-').map(Number);
  return Date.UTC(ano, mes - 1, dia);
}

// Quantos dias vão de uma data até outra. Negativo se "ate" for antes de "de".
// Ex.: diasEntre('2026-12-02', '2026-12-05') = 3; diasEntre('2026-12-02', '2026-11-30') = -2.
function diasEntre(de, ate) {
  return Math.round((paraUTC(ate) - paraUTC(de)) / UM_DIA_EM_MS);
}

// Soma (ou subtrai, se negativo) dias a uma data. Ex.: somarDias('2026-12-30', 3) = '2027-01-02'.
function somarDias(data, dias) {
  return new Date(paraUTC(data) + dias * UM_DIA_EM_MS).toISOString().slice(0, 10);
}

// Próxima data com o dia do mês pedido, a partir de hoje (inclusive).
// Ex.: hoje 03/12, dia 15 -> 15/12; hoje 20/12, dia 15 -> 15/01.
// Se o mês não tem esse dia (ex.: 31 em fevereiro), usa o último dia do mês.
function proximaDataComDia(dia, dataHoje) {
  const [ano, mes, diaHoje] = dataHoje.split('-').map(Number);
  const montar = (a, m) => {
    const ultimoDia = new Date(Date.UTC(a, m, 0)).getUTCDate(); // dia 0 do mês seguinte = último dia deste
    return `${a}-${String(m).padStart(2, '0')}-${String(Math.min(dia, ultimoDia)).padStart(2, '0')}`;
  };
  if (dia >= diaHoje) return montar(ano, mes);
  return mes === 12 ? montar(ano + 1, 1) : montar(ano, mes + 1);
}

module.exports = { hoje, ehDataValida, mesAtual, ehMesValido, diasEntre, somarDias, proximaDataComDia };
