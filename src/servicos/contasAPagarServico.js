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
// Débito automático não "vence" para quem usa: o banco debita sozinho. Depois da data, a conta
// fica "em dia" até ser confirmada (pelo extrato ou à mão), em vez de aparecer como vencida.
function montarContasAPagar(contas, dataHoje) {
  const comSituacao = contas.map((conta) => {
    const dias = diasEntre(dataHoje, conta.vencimento);
    const situacao = conta.forma === 'debito_automatico' && dias < 0 ? 'em_dia' : classificar(dias);
    return { ...conta, sem_data: Boolean(conta.sem_data), dias_para_vencer: dias, situacao };
  });

  const contar = (situacao) => comSituacao.filter((c) => c.situacao === situacao).length;

  return {
    total_centavos: comSituacao.reduce((soma, c) => soma + (c.valor_centavos ?? 0), 0),
    sem_valor: comSituacao.filter((c) => c.valor_centavos == null).length, // contas com valor a informar
    vencidas: contar('vencida'),
    vencem_em_breve: contar('vence_em_breve'),
    contas: comSituacao,
  };
}

// gerarContasFixas: cria as contas fixas do mês que faltam antes de listar (opcional).
function criarContasAPagarServico(repositorio, gerarContasFixas = async () => {}) {
  async function listar() {
    const dataHoje = hoje();
    await gerarContasFixas(dataHoje);
    return montarContasAPagar(await repositorio.listarPendentes(), dataHoje);
  }

  return { listar };
}

module.exports = { criarContasAPagarServico, montarContasAPagar, classificar };
