// csv.js: lê os relatórios em CSV dos bancos e das maquininhas, sem biblioteca.
//
// Cuidados com os arquivos brasileiros:
// - separador ";" (a vírgula é usada nos centavos);
// - números como "1.080,57" ou "54,000000" (ponto de milhar, vírgula decimal);
// - codificação: a Stone manda UTF-8; a Getnet manda Latin-1 (por isso os acentos
//   aparecem estranhos quando o arquivo é aberto como UTF-8).

// Bytes -> texto. Tenta UTF-8 "estrito" (falha se houver byte inválido); se falhar, é Latin-1.
function decodificar(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, ''); // tira o BOM
  } catch {
    return new TextDecoder('latin1').decode(bytes);
  }
}

// Nome de coluna comparável: sem acento, maiúsculo, sem espaço sobrando.
// Assim "STATUS DA TRANSAÇÃO" e "STATUS DA TRANSACAO" são a mesma coluna.
function normalizarColuna(nome) {
  return nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
}

// Quebra uma linha nos campos, respeitando aspas: "Loja; Centro";10,00 tem 2 campos.
function separarCampos(linha, separador) {
  const campos = [];
  let atual = '';
  let entreAspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (c === '"') {
      if (entreAspas && linha[i + 1] === '"') { atual += '"'; i++; } // "" dentro de aspas = uma aspa
      else entreAspas = !entreAspas;
    } else if (c === separador && !entreAspas) {
      campos.push(atual);
      atual = '';
    } else {
      atual += c;
    }
  }
  campos.push(atual);
  return campos.map((campo) => campo.trim());
}

// Texto do CSV -> { colunas, linhas }. Cada linha vira um objeto { COLUNA: valor }.
// A primeira linha é o cabeçalho. Linhas vazias são ignoradas.
function lerCsv(texto, separador = ';') {
  const [cabecalho, ...resto] = texto.split(/\r?\n/).filter((linha) => linha.trim() !== '');
  if (!cabecalho) return { colunas: [], linhas: [] };

  const colunas = separarCampos(cabecalho, separador).map(normalizarColuna);
  const linhas = resto.map((linha) => {
    const campos = separarCampos(linha, separador);
    return Object.fromEntries(colunas.map((coluna, i) => [coluna, campos[i] ?? '']));
  });
  return { colunas, linhas };
}

// "1.080,57" -> 108057 centavos. "-1,10" -> -110. "54,000000" -> 5400. Vazio -> 0.
// Feito com texto, sem passar por número decimal (evita erros como 0,1 + 0,2).
// Arredonda pela terceira casa (meio centavo para cima). Texto que não é número -> null.
function centavos(texto) {
  const limpo = String(texto ?? '').replace(/\s|R\$/g, '');
  if (limpo === '') return 0;
  const partes = /^(-?)([\d.]+)(?:,(\d+))?$/.exec(limpo);
  if (!partes) return null;
  const [, sinal, inteiros, decimais = ''] = partes;
  const casas = decimais.padEnd(3, '0');
  let valor = Number(inteiros.replace(/\./g, '')) * 100 + Number(casas.slice(0, 2));
  if (Number(casas[2]) >= 5) valor += 1;
  return sinal ? -valor : valor;
}

// "30/11/2026 14:48" ou "30/11/2026" -> "2026-11-30". Fora desse formato -> null.
function dataIso(texto) {
  const partes = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(texto ?? '').trim());
  return partes ? `${partes[3]}-${partes[2]}-${partes[1]}` : null;
}

module.exports = { decodificar, lerCsv, normalizarColuna, centavos, dataIso };
