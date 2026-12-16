// contasFixasServico.js: contas que se repetem todo mês (faturas, plano de saúde, condomínio...).
//
// Como funciona:
// - A pessoa cadastra o "molde" uma vez: nome, forma, dia do vencimento, categoria e valor (se for fixo).
// - Toda vez que a lista de contas a pagar abre, o sistema cria a conta do mês que ainda não existe
//   (não precisa de agendador: gerar de novo não duplica). A do mês seguinte aparece 7 dias antes.
// - Ao pagar, a conta do mês vira o registro de verdade: despesa (boleto ou débito automático)
//   ou fatura paga. Só então entra no resumo, com o valor certo e a data do pagamento.

const { FORMAS_CONTA_FIXA, TIPOS, CATEGORIAS } = require('../db');
const { ErroDeValidacao, ErroNaoEncontrado, ErroDeConflito } = require('../erros');
const { hoje, ehDataValida, diasEntre } = require('../utils/datas');
const { problemaNoTexto } = require('../utils/validacao');
const { somarMeses } = require('../../public/js/formatos');

const DIAS_DE_ANTECEDENCIA = 7;
const ESTABELECIMENTO = 'Conta fixa';

const ehValor = (v) => Number.isInteger(v) && v > 0;
const ehDia = (d) => Number.isInteger(d) && d >= 1 && d <= 31;

// Data do vencimento no mês, com o dia limitado ao último do mês (dia 30 em fevereiro = 28 ou 29).
function vencimentoNoMes(mes, dia) {
  const [ano, m] = mes.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  return `${mes}-${String(Math.min(dia, ultimoDia)).padStart(2, '0')}`;
}

// Confere o molde de uma conta fixa e devolve os problemas (vazio = tudo certo).
function validarContaFixa(dados) {
  const erros = [];
  const problema = problemaNoTexto('nome', dados.nome);
  if (problema) erros.push(problema);

  if (!FORMAS_CONTA_FIXA.includes(dados.forma)) {
    erros.push(`forma deve ser uma destas: ${FORMAS_CONTA_FIXA.join(', ')}`);
  }
  if (dados.dia_vencimento != null && !ehDia(dados.dia_vencimento)) {
    erros.push('dia_vencimento deve ser um número de 1 a 31 (ou vazio, se não tiver dia certo)');
  }
  if (dados.valor_centavos != null && !ehValor(dados.valor_centavos)) {
    erros.push('valor_centavos deve ser um número inteiro maior que zero (ou vazio, se mudar todo mês)');
  }
  // Fatura não tem categoria (as compras do cartão é que têm). As outras precisam de uma.
  if (dados.forma !== 'fatura') {
    if (!TIPOS.includes(dados.tipo) || !CATEGORIAS[dados.tipo].includes(dados.categoria)) {
      erros.push('escolha a categoria da conta (comércio ou pessoal)');
    }
  }
  return erros;
}

// Primeiro mês da conta: se o dia deste mês já passou, a conta deste mês provavelmente já foi paga.
function primeiroMes(dia, dataHoje) {
  const mes = dataHoje.slice(0, 7);
  return dia != null && dia < Number(dataHoje.slice(8, 10)) ? somarMeses(mes, 1) : mes;
}

// Quais contas do mês faltam criar até hoje: do primeiro mês da conta até o mês atual
// (se ninguém abriu o sistema num mês, a conta dele aparece como vencida, que é a verdade),
// mais a do mês seguinte quando o vencimento está a até 7 dias.
function contasParaCriar(moldes, dataHoje) {
  const mesHoje = dataHoje.slice(0, 7);
  const registros = [];
  for (const molde of moldes) {
    for (let mes = molde.inicio_mes; mes <= somarMeses(mesHoje, 1); mes = somarMeses(mes, 1)) {
      const vencimento = molde.dia_vencimento == null ? null : vencimentoNoMes(mes, molde.dia_vencimento);
      if (mes > mesHoje && (vencimento == null || diasEntre(dataHoje, vencimento) > DIAS_DE_ANTECEDENCIA)) continue;
      registros.push({ conta_fixa_id: molde.id, mes, vencimento, valor_centavos: molde.valor_centavos });
    }
  }
  return registros;
}

function criarContasFixasServico({ repositorio, despesasServico, faturasServico }) {
  async function cadastrar(dados) {
    const erros = validarContaFixa(dados);
    if (erros.length > 0) throw new ErroDeValidacao(erros);
    const ehFatura = dados.forma === 'fatura';
    return repositorio.inserir({
      nome: dados.nome.trim(),
      forma: dados.forma,
      dia_vencimento: dados.dia_vencimento ?? null,
      tipo: ehFatura ? null : dados.tipo,
      categoria: ehFatura ? null : dados.categoria,
      valor_centavos: dados.valor_centavos ?? null,
      inicio_mes: primeiroMes(dados.dia_vencimento ?? null, hoje()),
    });
  }

  async function listar() {
    return repositorio.listarAtivas();
  }

  async function remover(id) {
    if (!(await repositorio.desativar(id))) throw new ErroNaoEncontrado('Conta fixa não encontrada');
  }

  // Chamado antes de montar a lista de contas a pagar.
  async function gerar(dataHoje = hoje()) {
    await repositorio.criarDoMes(contasParaCriar(await repositorio.listarAtivas(), dataHoje));
  }

  async function buscarPendente(id) {
    const conta = await repositorio.buscarDoMes(id);
    if (!conta) throw new ErroNaoEncontrado('Conta do mês não encontrada');
    if (conta.situacao !== 'pendente') throw new ErroDeConflito('Esta conta do mês já foi paga ou pulada');
    return conta;
  }

  // Valor que muda todo mês (fatura, celular): a pessoa informa quando a conta chega.
  async function informarValor(id, valorCentavos) {
    if (!ehValor(valorCentavos)) throw new ErroDeValidacao(['valor_centavos deve ser um número inteiro maior que zero']);
    await buscarPendente(id);
    return repositorio.definirValor(id, valorCentavos);
  }

  // Fatura importada: preenche o valor da conta fixa do cartão no mês do vencimento (cria a
  // conta do mês, se ainda não existir). Se a conta do mês já foi paga, não muda nada.
  async function valorDaFatura(contaFixaId, vencimento, valorCentavos) {
    const fixa = await repositorio.buscarPorId(contaFixaId);
    if (!fixa) throw new ErroNaoEncontrado('Conta fixa não encontrada');
    if (fixa.forma !== 'fatura') throw new ErroDeValidacao(['escolha uma conta fixa do tipo fatura de cartão']);
    const mes = vencimento.slice(0, 7);
    await repositorio.criarDoMes([{ conta_fixa_id: contaFixaId, mes, vencimento, valor_centavos: null }]);
    const doMes = await repositorio.buscarDoMesDaConta(contaFixaId, mes);
    if (doMes.situacao === 'pendente') await repositorio.definirValor(doMes.id, valorCentavos);
    return { nome: fixa.nome, situacao: doMes.situacao };
  }

  async function pular(id) {
    await buscarPendente(id);
    if (!(await repositorio.trocarSituacao(id, 'pendente', 'pulada'))) {
      throw new ErroDeConflito('Esta conta do mês já foi paga ou pulada');
    }
  }

  // Paga a conta do mês: cria o registro de verdade e liga à conta do mês.
  // A data da despesa (competência) é o vencimento, se já passou; senão, o dia do pagamento.
  async function pagar(id, { valor_centavos: valorInformado, data_pagamento: dataInformada } = {}) {
    const conta = await buscarPendente(id);
    const valor = valorInformado ?? conta.valor_centavos;
    const dataHoje = hoje();
    const dataPagamento = dataInformada ?? (conta.vencimento && conta.vencimento <= dataHoje ? conta.vencimento : dataHoje);
    const erros = [];
    if (!ehValor(valor)) erros.push('informe o valor pago (valor_centavos)');
    if (!ehDataValida(dataPagamento) || dataPagamento > dataHoje) erros.push('data_pagamento deve ser uma data válida, até hoje');
    if (erros.length > 0) throw new ErroDeValidacao(erros);

    // "Reserva" a conta antes de criar o registro: um segundo clique recebe 409 em vez de pagar de novo.
    if (!(await repositorio.trocarSituacao(id, 'pendente', 'paga'))) {
      throw new ErroDeConflito('Esta conta do mês já foi paga ou pulada');
    }
    try {
      if (conta.forma === 'fatura') {
        const fatura = await faturasServico.cadastrar({
          cartao: conta.nome, valor_centavos: valor, vencimento: conta.vencimento ?? dataPagamento,
        });
        await faturasServico.pagar(fatura.id, dataPagamento);
        return await repositorio.registrarPagamento(id, { valor_centavos: valor, fatura_id: fatura.id });
      }
      const dataCompetencia = conta.vencimento && conta.vencimento <= dataHoje ? conta.vencimento : dataPagamento;
      const ehBoleto = conta.forma === 'boleto';
      const despesa = await despesasServico.cadastrar({
        descricao: conta.nome,
        estabelecimento: ESTABELECIMENTO,
        valor_centavos: valor,
        data_compra: dataCompetencia,
        forma_pagamento: ehBoleto ? 'boleto' : 'debito',
        vencimento: ehBoleto ? (conta.vencimento ?? dataPagamento) : undefined,
        itens: [{ tipo: conta.tipo, categoria: conta.categoria, valor_centavos: valor }],
      });
      if (ehBoleto) await despesasServico.pagar(despesa.id, dataPagamento);
      return await repositorio.registrarPagamento(id, { valor_centavos: valor, despesa_id: despesa.id });
    } catch (erro) {
      await repositorio.trocarSituacao(id, 'paga', 'pendente'); // desfaz a reserva
      throw erro;
    }
  }

  return { cadastrar, listar, remover, gerar, informarValor, pular, pagar, valorDaFatura };
}

module.exports = { criarContasFixasServico, validarContaFixa, contasParaCriar, vencimentoNoMes, primeiroMes };
