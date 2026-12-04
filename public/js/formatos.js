// formatos.js: conversões entre o que a pessoa vê na tela e o que a API usa.
//   Tela: "R$ 340,50" e "03/12/2026"   <->   API: 34050 (centavos) e "2026-12-03" (ISO)
//
// Este arquivo roda no NAVEGADOR (vira window.Formatos) e também no Node (nos testes do Jest).

(function (raiz) {
  // Converte o valor digitado em reais para centavos inteiros, TRABALHANDO COM O TEXTO.
  // Não usamos "340.50 * 100": com ponto flutuante isso pode dar 34049.99999...
  // Aceita: "340", "340,5", "340,50", "1.234,56", "R$ 12,00" e também "340.50"
  // (alguns teclados de celular só têm ponto). Devolve null se não for um valor válido.
  function reaisParaCentavos(texto) {
    if (typeof texto !== 'string') return null;
    let t = texto.trim().replace(/^R\$/i, '').replace(/\s/g, '');

    // Sem vírgula e com UM ponto seguido de 1 ou 2 dígitos no final: o ponto é o decimal.
    // ("340.50" -> "340,50"; já "1.234" continua sendo mil duzentos e trinta e quatro.)
    if (!t.includes(',') && /^\d+\.\d{1,2}$/.test(t)) {
      t = t.replace('.', ',');
    }

    // Parte inteira: só dígitos ("1234") ou com pontos de milhar bem formados ("1.234").
    // Parte decimal (opcional): vírgula e 1 ou 2 dígitos.
    const formato = /^(\d+|\d{1,3}(\.\d{3})+)(,(\d{1,2}))?$/;
    const partes = t.match(formato);
    if (!partes) return null;

    const reais = Number(partes[1].replace(/\./g, ''));
    const centavos = Number((partes[4] ?? '').padEnd(2, '0'));
    const total = reais * 100 + centavos;
    return Number.isSafeInteger(total) ? total : null;
  }

  // 123456 -> "1.234,56" (sem o "R$"). Só com inteiros, sem ponto flutuante.
  function formatarNumero(centavos) {
    const reais = String(Math.floor(centavos / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${reais},${String(centavos % 100).padStart(2, '0')}`;
  }

  // 34050 -> "R$ 340,50"; 123456 -> "R$ 1.234,56"; -2000 -> "-R$ 20,00".
  function centavosParaReais(centavos) {
    const sinal = centavos < 0 ? '-' : '';
    return `${sinal}R$ ${formatarNumero(Math.abs(centavos))}`;
  }

  // 123456 -> "1.234,56": para preencher um campo de valor (ex.: corrigir o caixa do dia).
  function centavosParaCampo(centavos) {
    return formatarNumero(centavos);
  }

  // "2026-12-03" -> "03/12/2026"
  function dataParaBr(iso) {
    const [ano, mes, dia] = iso.split('-');
    return `${dia}/${mes}/${ano}`;
  }

  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
    'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  // "2026-12" -> "dezembro de 2026"
  function mesParaBr(mesIso) {
    const [ano, mes] = mesIso.split('-');
    return `${MESES[Number(mes) - 1]} de ${ano}`;
  }

  // Data de hoje no fuso do aparelho, no formato ISO (AAAA-MM-DD).
  function hojeIso(agora = new Date()) {
    const mes = String(agora.getMonth() + 1).padStart(2, '0');
    const dia = String(agora.getDate()).padStart(2, '0');
    return `${agora.getFullYear()}-${mes}-${dia}`;
  }

  // Dias até o vencimento -> texto para a pessoa.
  // Fronteiras: -1 = "venceu ontem", 0 = "vence hoje", 1 = "vence amanhã".
  function textoPrazo(dias) {
    if (dias < -1) return `venceu há ${-dias} dias`;
    if (dias === -1) return 'venceu ontem';
    if (dias === 0) return 'vence hoje';
    if (dias === 1) return 'vence amanhã';
    return `vence em ${dias} dias`;
  }

  // Soma meses a um mês AAAA-MM. Ex.: somarMeses('2026-12', 1) = '2027-01'.
  function somarMeses(mesIso, quantidade) {
    const [ano, mes] = mesIso.split('-').map(Number);
    const total = ano * 12 + (mes - 1) + quantidade; // conta em "meses desde o ano zero"
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
  }

  const Formatos = {
    reaisParaCentavos, centavosParaReais, centavosParaCampo, dataParaBr, mesParaBr, hojeIso,
    textoPrazo, somarMeses,
  };

  // No Node (Jest) exporta como módulo; no navegador fica disponível como window.Formatos.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Formatos;
  } else {
    raiz.Formatos = Formatos;
  }
})(this);
