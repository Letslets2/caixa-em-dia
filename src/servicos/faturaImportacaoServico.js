// faturaImportacaoServico.js: importação da fatura do cartão (PDF do Itaú ou do Santander).
//
// Duas etapas, como o extrato: a prévia sugere a categoria de cada compra; ao importar, cada
// compra vira uma despesa no crédito, e o total da fatura vira o valor da conta a pagar do cartão.
//
// Data de cada despesa (competência):
//   compra à vista ou 1ª parcela -> o dia da compra;
//   2ª parcela em diante         -> o fechamento desta fatura (a compra é de um mês anterior,
//                                   mas a parcela é um custo deste mês).
// Cada compra importada fica registrada: importar a mesma fatura de novo não duplica nada.

const crypto = require('crypto');
const { ErroDeValidacao } = require('../erros');
const { TIPOS, CATEGORIAS } = require('../db');
const { hoje } = require('../utils/datas');
const { lerArquivoEnviado } = require('../utils/arquivos');
const { lerFaturaCartao, sugerirCategoriaDaCompra } = require('../importacao/faturaCartao');
const { chaveDoHistorico } = require('../importacao/extratoSantander');

const TAMANHO_MAXIMO = 4 * 1024 * 1024; // uma fatura tem uns 300 KB
const ehCategoriaValida = (tipo, categoria) => TIPOS.includes(tipo) && CATEGORIAS[tipo].includes(categoria);
const dataBr = (iso) => iso.split('-').reverse().join('/').slice(0, 5);

function criarFaturaImportacaoServico({
  repositorio, memoria, despesasServico, faturasServico, contasFixasServico, lerPdf,
}) {
  async function lerArquivo(arquivo) {
    const lido = lerArquivoEnviado(arquivo, 1, TAMANHO_MAXIMO);
    if (lido.erro) throw new ErroDeValidacao([lido.erro]);
    if (lido.bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new ErroDeValidacao([`${lido.nome}: envie a fatura em PDF`]);
    }
    return lerFaturaCartao(lido.nome, await lerPdf(lido.bytes));
  }

  // Data em que a compra entra nas despesas (veja o comentário no topo).
  function dataDaDespesa(fatura, compra) {
    if (!compra.parcela || compra.parcela.numero === 1) return compra.data;
    const fechamento = fatura.fechamento ?? fatura.vencimento;
    return fechamento <= hoje() ? fechamento : hoje();
  }

  async function montar(arquivo) {
    const fatura = await lerArquivo(arquivo);
    const vistas = new Map();
    const compras = fatura.compras.map((c) => {
      const parcela = c.parcela ? `${c.parcela.numero}/${c.parcela.total}` : '';
      const base = [fatura.banco, fatura.vencimento, c.data, c.descricao, parcela, c.valor_centavos].join('|');
      const repeticao = vistas.get(base) ?? 0;
      vistas.set(base, repeticao + 1);
      const impressao = crypto.createHash('sha256').update(`${base}|${repeticao}`).digest('hex').slice(0, 32);
      return { ...c, impressao, chave: chaveDoHistorico(c.descricao), data_despesa: dataDaDespesa(fatura, c) };
    });

    const [importadas, lembrados, cartoes] = await Promise.all([
      repositorio.buscarImportadas(compras.map((c) => c.impressao)),
      memoria.buscar([...new Set(compras.map((c) => c.chave))]),
      repositorio.listarCartoes(),
    ]);
    for (const c of compras) {
      c.ja_importada = importadas.has(c.impressao);
      const lembrado = lembrados.get(c.chave);
      if (lembrado?.acao === 'despesa') c.sugestao = { acao: 'despesa', tipo: lembrado.tipo, categoria: lembrado.categoria, origem: 'memoria' };
      else if (lembrado?.acao === 'ignorar') c.sugestao = { acao: 'ignorar', origem: 'memoria' };
      else {
        const regra = sugerirCategoriaDaCompra(c.descricao);
        c.sugestao = regra ? { acao: 'despesa', ...regra } : null;
      }
    }
    // O cartão provável: a conta fixa de fatura que vence no mesmo dia (se só uma vencer nesse dia).
    const dia = Number(fatura.vencimento.slice(8, 10));
    const mesmoDia = cartoes.filter((c) => c.dia_vencimento === dia);
    return { fatura, compras, cartoes, cartaoSugerido: mesmoDia.length === 1 ? mesmoDia[0].id : null };
  }

  async function previa(arquivo) {
    const { fatura, compras, cartoes, cartaoSugerido } = await montar(arquivo);
    const { compras: _, ...dados } = fatura;
    return {
      ...dados,
      ja_importadas: compras.filter((c) => c.ja_importada).length,
      compras: compras.filter((c) => !c.ja_importada).map((c) => ({
        indice: c.indice, data: c.data, descricao: c.descricao, parcela: c.parcela,
        valor_centavos: c.valor_centavos, data_despesa: c.data_despesa, sugestao: c.sugestao,
      })),
      cartoes,
      cartao_sugerido: cartaoSugerido,
    };
  }

  // De qual cartão é a fatura: uma conta fixa de fatura ou o nome de um cartão avulso.
  function escolherCartao(dados, cartoes) {
    if (dados.conta_fixa_id !== undefined && dados.conta_fixa_id !== null) {
      const fixa = cartoes.find((c) => c.id === dados.conta_fixa_id);
      if (!fixa) throw new ErroDeValidacao(['escolha um dos cartões cadastrados nas contas fixas']);
      return { nome: fixa.nome, contaFixaId: fixa.id };
    }
    const nome = typeof dados.cartao === 'string' ? dados.cartao.trim() : '';
    if (!nome || nome.length > 60) throw new ErroDeValidacao(['diga de qual cartão é a fatura']);
    return { nome, contaFixaId: null };
  }

  function aplicarDecisoes(compras, decisoes) {
    if (decisoes !== undefined && !Array.isArray(decisoes)) throw new ErroDeValidacao(['decisoes deve ser uma lista']);
    const porIndice = new Map((decisoes ?? []).map((d) => [d?.indice, d]));
    const erros = [];
    const finais = [];
    for (const c of compras.filter((x) => !x.ja_importada)) {
      const d = porIndice.get(c.indice) ?? c.sugestao;
      porIndice.delete(c.indice);
      const nome = `${dataBr(c.data)} ${c.descricao}`;
      if (d?.acao === 'ignorar') finais.push({ compra: c, decisao: { acao: 'ignorar' } });
      else if (d?.acao === 'despesa' && ehCategoriaValida(d.tipo, d.categoria)) {
        finais.push({ compra: c, decisao: { acao: 'despesa', tipo: d.tipo, categoria: d.categoria } });
      } else erros.push(`escolha a categoria: ${nome}`);
    }
    if (porIndice.size > 0) erros.push('há decisões para compras que não existem ou já foram importadas');
    if (erros.length > 0) throw new ErroDeValidacao(erros.slice(0, 10));
    return finais;
  }

  async function importar(arquivo, dados = {}) {
    const { fatura, compras, cartoes } = await montar(arquivo);
    const cartao = escolherCartao(dados, cartoes);
    const finais = aplicarDecisoes(compras, dados.decisoes);
    const registro = (c, despesaId) => ({
      impressao: c.impressao, vencimento: fatura.vencimento, data: c.data, descricao: c.descricao,
      valor_centavos: c.valor_centavos, despesa_id: despesaId,
    });

    // 1. Cada compra vira uma despesa no crédito, registrada logo em seguida (se algo falhar no
    //    meio, importar de novo continua de onde parou).
    let despesasCriadas = 0;
    for (const { compra: c, decisao: d } of finais) {
      if (d.acao !== 'despesa') continue;
      const parcela = c.parcela ? ` (parcela ${c.parcela.numero}/${c.parcela.total})` : '';
      const despesa = await despesasServico.cadastrar({
        descricao: `${c.descricao}${parcela}`.slice(0, 200),
        estabelecimento: `Fatura ${cartao.nome}`.slice(0, 200),
        valor_centavos: c.valor_centavos,
        data_compra: c.data_despesa,
        forma_pagamento: 'credito',
        cartao: cartao.nome,
        itens: [{ tipo: d.tipo, categoria: d.categoria, valor_centavos: c.valor_centavos }],
      });
      await repositorio.registrar([registro(c, despesa.id)]);
      despesasCriadas++;
    }
    await repositorio.registrar(finais.filter((f) => f.decisao.acao === 'ignorar').map((f) => registro(f.compra, null)));

    // 2. Memória: a categoria (ou "ignorar") de cada estabelecimento para as próximas faturas.
    const lembrar = new Map(finais.map(({ compra: c, decisao: d }) => [c.chave, { chave: c.chave, ...d }]));
    await memoria.lembrar([...lembrar.values()]);

    // 3. O total da fatura vira a conta a pagar do cartão.
    let conta;
    if (cartao.contaFixaId) {
      const { situacao } = await contasFixasServico.valorDaFatura(cartao.contaFixaId, fatura.vencimento, fatura.total_centavos);
      conta = situacao === 'pendente' ? 'valor da conta fixa preenchido' : 'a conta deste mês já estava paga';
    } else if (await repositorio.buscarFatura(cartao.nome, fatura.vencimento)) {
      conta = 'a fatura já estava cadastrada';
    } else {
      await faturasServico.cadastrar({ cartao: cartao.nome, valor_centavos: fatura.total_centavos, vencimento: fatura.vencimento });
      conta = 'fatura cadastrada em contas a pagar';
    }

    return {
      cartao: cartao.nome,
      vencimento: fatura.vencimento,
      total_centavos: fatura.total_centavos,
      despesas_criadas: despesasCriadas,
      ignoradas: finais.length - despesasCriadas,
      ja_importadas: compras.filter((c) => c.ja_importada).length,
      conta,
    };
  }

  return { previa, importar };
}

module.exports = { criarFaturaImportacaoServico };
