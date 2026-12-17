// extratoServico.js: importação do extrato da conta do banco (Santander).
//
// Como a importação das maquininhas, são duas etapas e o servidor não guarda nada entre elas:
//   1. prévia:   lê o extrato e sugere o que cada lançamento é;
//   2. importar: lê o mesmo arquivo de novo, aplica as decisões da pessoa e grava.
//
// O que cada lançamento vira:
//   Pix recebido        -> venda: soma no "Pix na conta" do caixa do dia
//   repasse da Getnet   -> nada (essas vendas já vêm dos relatórios das maquininhas)
//   saída que bate com uma conta a pagar -> a conta é marcada como paga
//   outras saídas       -> despesa paga, com a categoria escolhida (ou ignorada)
// Cada lançamento importado fica registrado: importar de novo não duplica nada.

const { ErroDeValidacao } = require('../erros');
const { TIPOS, CATEGORIAS } = require('../db');
const { diasEntre } = require('../utils/datas');
const { lerArquivoEnviado } = require('../utils/arquivos');
const {
  lerExtratoSantander, sugerirPeloHistorico, chaveDoHistorico, descricaoDoHistorico, formaDaSaida,
} = require('../importacao/extratoSantander');

const TAMANHO_MAXIMO = 2 * 1024 * 1024;
const ESTABELECIMENTO = 'Conta Santander';
const DIAS_PARA_ACHAR_A_CONTA = 15; // pagamento até 15 dias antes ou depois do vencimento
const TIPOS_DE_CONTA = ['boleto', 'fatura', 'conta_fixa'];
const ACOES_ENTRADA = ['venda', 'nao_e_venda', 'maquininha', 'ignorar'];
const ACOES_SAIDA = ['pagar_conta', 'despesa', 'ignorar'];

const ehCategoriaValida = (tipo, categoria) => TIPOS.includes(tipo) && CATEGORIAS[tipo].includes(categoria);
const contaDe = (c) => ({ tipo: c.tipo, id: c.id, descricao: c.descricao, valor_centavos: c.valor_centavos, vencimento: c.vencimento });
// Um pagamento só pode quitar uma conta que vence perto dele: assim o pagamento de novembro
// não "paga" a conta de dezembro do mesmo cartão. Conta sem dia certo (vencimento vazio) vale sempre.
const contaPerto = (conta, data) => !conta.vencimento || Math.abs(diasEntre(conta.vencimento, data)) <= DIAS_PARA_ACHAR_A_CONTA;
const dataBr = (iso) => iso.split('-').reverse().join('/');

function criarExtratoServico({ repositorio, contasAPagarServico, despesasServico, faturasServico, contasFixasServico }) {
  function lerArquivo(arquivo) {
    const lido = lerArquivoEnviado(arquivo, 1, TAMANHO_MAXIMO);
    if (lido.erro) throw new ErroDeValidacao([lido.erro]);
    return lerExtratoSantander(lido.nome, lido.bytes);
  }

  // Sugestão de uma saída: memória > conta com o mesmo valor > regra do histórico.
  function sugerirSaida(lancamento, lembrado, contas, fixasPendentes, usadas) {
    const valor = -lancamento.valor_centavos;
    if (lembrado?.acao === 'conta_fixa') {
      // A conta do mês dessa conta fixa mais próxima da data do pagamento.
      const candidatas = fixasPendentes
        .filter((m) => m.conta_fixa_id === lembrado.conta_fixa_id && !usadas.has(`conta_fixa:${m.id}`) && contaPerto(m, lancamento.data))
        .sort((a, b) => Math.abs(diasEntre(lancamento.data, a.vencimento)) - Math.abs(diasEntre(lancamento.data, b.vencimento)));
      const conta = candidatas.length ? contas.find((c) => c.tipo === 'conta_fixa' && c.id === candidatas[0].id) : null;
      if (conta) return { acao: 'pagar_conta', conta: contaDe(conta), origem: 'memoria' };
      return { acao: 'ignorar', origem: 'memoria', alerta: 'a conta fixa deste pagamento não está pendente (já foi paga?)' };
    }
    if (lembrado?.acao === 'despesa') {
      return { acao: 'despesa', tipo: lembrado.tipo, categoria: lembrado.categoria, origem: 'memoria' };
    }
    if (lembrado?.acao === 'ignorar') return { acao: 'ignorar', origem: 'memoria' };

    const mesmoValor = contas.find((c) => c.valor_centavos === valor && !usadas.has(`${c.tipo}:${c.id}`)
      && c.vencimento && contaPerto(c, lancamento.data));
    if (mesmoValor) return { acao: 'pagar_conta', conta: contaDe(mesmoValor), origem: 'valor' };

    return sugerirPeloHistorico(lancamento);
  }

  function sugerirEntrada(lancamento, lembrado) {
    const sugestao = sugerirPeloHistorico(lancamento);
    if (sugestao.acao === 'venda' && lembrado?.acao === 'nao_e_venda') return { acao: 'nao_e_venda', origem: 'memoria' };
    if (sugestao.acao !== 'maquininha' && lembrado?.acao === 'ignorar') return { acao: 'ignorar', origem: 'memoria' };
    return sugestao;
  }

  // Lê o extrato e monta a sugestão de cada lançamento ainda não importado.
  async function montar(arquivo) {
    const extrato = lerArquivo(arquivo);
    const importados = await repositorio.buscarImportados(extrato.lancamentos.map((l) => l.impressao));
    const chaves = [...new Set(extrato.lancamentos.map((l) => chaveDoHistorico(l.historico)))];
    const [memoria, { contas }, fixasPendentes] = await Promise.all([
      repositorio.buscarMemoria(chaves), contasAPagarServico.listar(), repositorio.contasFixasPendentes(),
    ]);

    const usadas = new Set(); // cada conta a pagar só é sugerida para um lançamento
    const lancamentos = extrato.lancamentos.map((l) => {
      const chave = chaveDoHistorico(l.historico);
      if (importados.has(l.impressao)) return { ...l, chave, situacao: 'ja_importado' };
      const sugestao = l.valor_centavos > 0
        ? sugerirEntrada(l, memoria.get(chave))
        : sugerirSaida(l, memoria.get(chave), contas, fixasPendentes, usadas);
      if (sugestao.conta) usadas.add(`${sugestao.conta.tipo}:${sugestao.conta.id}`);
      return { ...l, chave, situacao: 'novo', sugestao };
    });
    return { extrato, lancamentos, contas, fixasPendentes, memoria };
  }

  // Pix na conta de cada dia: o que está no caixa agora e como fica depois de importar.
  async function pixPorDia(lancamentos, acaoDe) {
    const novasVendas = new Map();
    for (const l of lancamentos) {
      if (l.situacao !== 'novo' || l.valor_centavos <= 0 || !/^Pix Recebido/i.test(l.historico)) continue;
      const soma = novasVendas.get(l.data) ?? 0;
      novasVendas.set(l.data, soma + (acaoDe(l) === 'venda' ? l.valor_centavos : 0));
    }
    const datas = [...novasVendas.keys()].sort();
    const [jaImportadas, noCaixa] = await Promise.all([repositorio.somarVendas(datas), repositorio.pixNoCaixa(datas)]);
    return datas.map((data) => ({
      data,
      antes_centavos: noCaixa.get(data) ?? 0,
      depois_centavos: (jaImportadas.get(data) ?? 0) + novasVendas.get(data),
    }));
  }

  function resumir(extrato, lancamentos, acaoDe) {
    const novos = lancamentos.filter((l) => l.situacao === 'novo');
    const vendas = novos.filter((l) => acaoDe(l) === 'venda');
    return {
      arquivo: extrato.arquivo,
      periodo: extrato.periodo,
      lancamentos: lancamentos.length,
      ja_importados: lancamentos.length - novos.length,
      maquininha: novos.filter((l) => acaoDe(l) === 'maquininha').length,
      vendas: { quantidade: vendas.length, total_centavos: vendas.reduce((s, l) => s + l.valor_centavos, 0) },
    };
  }

  async function previa(arquivo) {
    const { extrato, lancamentos, contas } = await montar(arquivo);
    const acaoDe = (l) => l.sugestao?.acao;
    return {
      ...resumir(extrato, lancamentos, acaoDe),
      pix_por_dia: await pixPorDia(lancamentos, acaoDe),
      // A tela não precisa dos já importados nem da chave interna.
      // Cada saída leva só as contas que ela pode pagar (as que vencem perto da data dela).
      itens: lancamentos.filter((l) => l.situacao === 'novo').map(({ indice, data, historico, valor_centavos: v, sugestao }) => ({
        indice, data, historico, valor_centavos: v, sugestao,
        ...(v < 0 && { contas: contas.filter((c) => contaPerto(c, data)).map(contaDe) }),
      })),
      contas: contas.map(contaDe),
    };
  }

  // Junta a sugestão com a decisão da pessoa e confere tudo antes de gravar qualquer coisa.
  function aplicarDecisoes(lancamentos, decisoes, contas) {
    if (decisoes !== undefined && !Array.isArray(decisoes)) throw new ErroDeValidacao(['decisoes deve ser uma lista']);
    const porIndice = new Map((decisoes ?? []).map((d) => [d?.indice, d]));
    const erros = [];
    const usadas = new Set();
    const finais = [];

    for (const l of lancamentos) {
      if (l.situacao !== 'novo') continue;
      const decisao = porIndice.get(l.indice);
      porIndice.delete(l.indice);
      const final = decisao ? { ...decisao } : { ...l.sugestao };
      const nome = `${l.data.split('-').reverse().join('/')} ${descricaoDoHistorico(l.historico)}`;
      const entrada = l.valor_centavos > 0;

      if (!(entrada ? ACOES_ENTRADA : ACOES_SAIDA).includes(final.acao)) {
        erros.push(final.acao === 'escolher' || !decisao ? `diga o que é: ${nome}` : `${nome}: ação inválida`);
        continue;
      }
      if (final.acao === 'despesa' && !ehCategoriaValida(final.tipo, final.categoria)) {
        erros.push(`${nome}: escolha uma categoria válida`);
        continue;
      }
      if (final.acao === 'pagar_conta') {
        const tipo = final.conta?.tipo ?? final.conta_tipo;
        const id = final.conta?.id ?? final.conta_id;
        const conta = TIPOS_DE_CONTA.includes(tipo) && contas.find((c) => c.tipo === tipo && c.id === id);
        if (!conta) {
          erros.push(`${nome}: a conta escolhida não está mais pendente`);
          continue;
        }
        if (!contaPerto(conta, l.data)) {
          erros.push(`${nome}: a conta ${conta.descricao} vence em ${dataBr(conta.vencimento)}, longe deste pagamento`
            + ` (só dá para ligar a uma conta que vence até ${DIAS_PARA_ACHAR_A_CONTA} dias antes ou depois)`);
          continue;
        }
        if (usadas.has(`${tipo}:${id}`)) {
          erros.push(`${nome}: a conta ${conta.descricao} foi escolhida para dois lançamentos`);
          continue;
        }
        usadas.add(`${tipo}:${id}`);
        final.conta = conta;
      }
      finais.push({ lancamento: l, decisao: final });
    }
    if (porIndice.size > 0) erros.push('há decisões para lançamentos que não existem ou já foram importados');
    if (erros.length > 0) throw new ErroDeValidacao(erros.slice(0, 10));
    return finais;
  }

  async function pagarConta(conta, lancamento) {
    const data = lancamento.data;
    if (conta.tipo === 'boleto') await despesasServico.pagar(conta.id, data);
    else if (conta.tipo === 'fatura') await faturasServico.pagar(conta.id, data);
    else await contasFixasServico.pagar(conta.id, { valor_centavos: -lancamento.valor_centavos, data_pagamento: data });
  }

  // Várias saídas iguais no mesmo mês (ex.: 17 tarifas de Pix) viram UMA despesa com a soma.
  async function criarDespesas(saidas, registrarJa) {
    const grupos = new Map();
    for (const s of saidas) {
      const { lancamento: l, decisao: d } = s;
      const chave = [l.chave, d.tipo, d.categoria, l.data.slice(0, 7)].join('|');
      if (!grupos.has(chave)) grupos.set(chave, []);
      grupos.get(chave).push(s);
    }
    const resultado = new Map(); // impressão -> despesa_id
    for (const grupo of grupos.values()) {
      const [{ lancamento: primeiro, decisao }] = grupo;
      const valor = grupo.reduce((soma, { lancamento: l }) => soma - l.valor_centavos, 0);
      const data = grupo.map(({ lancamento: l }) => l.data).sort().pop();
      const forma = formaDaSaida(primeiro.historico);
      const quantos = grupo.length > 1 ? ` (${grupo.length} lançamentos)` : '';
      const despesa = await despesasServico.cadastrar({
        descricao: `${descricaoDoHistorico(primeiro.historico)}${quantos}`,
        estabelecimento: ESTABELECIMENTO,
        valor_centavos: valor,
        data_compra: data,
        forma_pagamento: forma,
        vencimento: forma === 'boleto' ? data : undefined,
        itens: [{ tipo: decisao.tipo, categoria: decisao.categoria, valor_centavos: valor }],
      });
      if (forma === 'boleto') await despesasServico.pagar(despesa.id, data);
      for (const { lancamento: l } of grupo) resultado.set(l.impressao, despesa.id);
      await registrarJa(grupo.map(({ lancamento: l }) => ({ ...l, resultado: 'despesa', despesa_id: despesa.id })));
    }
    return resultado;
  }

  async function importar(arquivo, decisoes) {
    const { extrato, lancamentos, contas, fixasPendentes, memoria } = await montar(arquivo);
    const finais = aplicarDecisoes(lancamentos, decisoes, contas);
    const contaFixaDoMes = new Map(fixasPendentes.map((m) => [m.id, m.conta_fixa_id]));
    // Pix de cada dia calculado ANTES de gravar (depois, as vendas novas já estariam somadas).
    const acaoFinal = new Map(finais.map((f) => [f.lancamento.indice, f.decisao.acao]));
    const dias = await pixPorDia(lancamentos, (l) => acaoFinal.get(l.indice));

    // 1. Contas pagas e despesas (cada uma pelas regras do seu serviço). Cada uma é registrada
    // logo depois de feita: se algo falhar no meio, importar de novo continua de onde parou.
    const registrarJa = (lista) => repositorio.registrar({ lancamentos: lista, lembrar: [], esquecer: [] });
    for (const { lancamento, decisao } of finais) {
      if (decisao.acao !== 'pagar_conta') continue;
      await pagarConta(decisao.conta, lancamento);
      await registrarJa([{ ...lancamento, resultado: 'conta_paga' }]);
    }
    const despesaDe = await criarDespesas(finais.filter((f) => f.decisao.acao === 'despesa'), registrarJa);

    // 2. Registro dos lançamentos e memória, numa transação só.
    const RESULTADO = { venda: 'venda', nao_e_venda: 'nao_e_venda', maquininha: 'maquininha', ignorar: 'ignorado' };
    const lembrar = new Map();
    const esquecer = new Set();
    for (const { lancamento: l, decisao: d } of finais) {
      if (d.acao === 'nao_e_venda' || d.acao === 'ignorar') lembrar.set(l.chave, { chave: l.chave, acao: d.acao });
      else if (d.acao === 'despesa') lembrar.set(l.chave, { chave: l.chave, acao: 'despesa', tipo: d.tipo, categoria: d.categoria });
      else if (d.acao === 'pagar_conta' && d.conta.tipo === 'conta_fixa') {
        lembrar.set(l.chave, { chave: l.chave, acao: 'conta_fixa', conta_fixa_id: contaFixaDoMes.get(d.conta.id) });
      } else if (d.acao === 'venda' && memoria.has(l.chave)) esquecer.add(l.chave); // voltou a ser venda
    }
    await repositorio.registrar({
      lancamentos: finais
        .filter(({ decisao: d }) => d.acao !== 'pagar_conta' && d.acao !== 'despesa') // já registrados
        .map(({ lancamento: l, decisao: d }) => ({ ...l, resultado: RESULTADO[d.acao] })),
      lembrar: [...lembrar.values()].filter((m) => m.acao !== 'conta_fixa' || m.conta_fixa_id),
      esquecer: [...esquecer].filter((chave) => !lembrar.has(chave)),
    });

    // 3. Pix na conta de cada dia = soma das vendas do extrato (já com as de agora).
    await repositorio.salvarPixDoDia(dias.map((d) => ({ data: d.data, pix_conta_centavos: d.depois_centavos })));

    const conta = (acao) => finais.filter((f) => f.decisao.acao === acao).length;
    return {
      ...resumir(extrato, lancamentos, (l) => acaoFinal.get(l.indice)),
      dias_com_pix: dias.length,
      contas_pagas: conta('pagar_conta'),
      despesas_criadas: new Set(despesaDe.values()).size,
      ignorados: conta('ignorar') + conta('nao_e_venda'),
    };
  }

  return { previa, importar };
}

module.exports = { criarExtratoServico };
