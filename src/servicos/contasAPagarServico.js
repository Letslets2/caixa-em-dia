// contasAPagarServico.js: a lista do que falta pagar, com o que está vencido
// ou vence logo em destaque. É a parte que evita o maior prejuízo: esquecer contas.

const { hoje, diasEntre } = require('../utils/datas');

const PRAZO_EM_BREVE_EM_DIAS = 7;

// Classifica uma conta pelo número de dias até o vencimento.
// Fronteiras: vence hoje (0) é "em breve", não "vencida"; 7 dias ainda é "em breve"; 8 já é "em dia".
function classificar(diasParaVencer) {
  if (diasParaVencer < 0) return 'vencida';
  if (diasParaVencer <= PRAZO_EM_BREVE_EM_DIAS) return 'vence_em_breve';
  return 'em_dia';
}

// Monta a resposta a partir das contas pendentes e da data de hoje.
// É uma função "pura": recebe a data de hoje em vez de olhar o relógio,
// então os testes conseguem simular qualquer dia.
function montarContasAPagar(contas, dataHoje) {
  const comSituacao = contas.map((conta) => {
    const dias = diasEntre(dataHoje, conta.vencimento);
    return { ...conta, dias_para_vencer: dias, situacao: classificar(dias) };
  });

  const contar = (situacao) => comSituacao.filter((c) => c.situacao === situacao).length;

  return {
    total_centavos: comSituacao.reduce((soma, c) => soma + c.valor_centavos, 0),
    vencidas: contar('vencida'),
    vencem_em_breve: contar('vence_em_breve'),
    contas: comSituacao,
  };
}

function criarContasAPagarServico(repositorio) {
  async function listar() {
    return montarContasAPagar(await repositorio.listarPendentes(), hoje());
  }

  return { listar };
}

module.exports = { criarContasAPagarServico, montarContasAPagar, classificar };
