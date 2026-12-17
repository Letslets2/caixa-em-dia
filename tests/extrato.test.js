// Importação do extrato do banco pela API, com um extrato FICTÍCIO no formato do Santander.

const { criarApiLogada, comItem } = require('./ajuda');
const { hoje, somarDias } = require('../src/utils/datas');
const { CATEGORIA_BANCO } = require('../src/db');
const { extratoXlsx } = require('./ajudaXlsx');

let api;
beforeEach(async () => { api = await criarApiLogada(); });

const daquiA = (dias) => somarDias(hoje(), dias);
const br = (iso) => iso.split('-').reverse().join('/');
const reais = (centavos) => (centavos / 100).toFixed(2).replace('.', ',');

// Monta o CSV como o banco manda: Latin-1, ";" e aspas, cabeçalho na 3ª linha, saldo corrido.
function extrato(linhas) {
  let saldo = 100000;
  const corpo = linhas.map(([data, historico, valor, documento = '']) => {
    saldo += valor;
    return `"";"${br(data)}";"${historico}";"${documento}";"${reais(valor)}";"${reais(saldo)}"`;
  });
  const texto = ['AGENCIA;"0000";CONTA;"000000000"', '', 'ID_CONCILIAÇÃO;Data;Histórico;Documento;Valor (R$);Saldo (R$)', ...corpo].join('\r\n');
  return { nome: 'extrato-exemplo.csv', conteudo_base64: Buffer.from(texto, 'latin1').toString('base64') };
}

// O mesmo extrato no Excel, como o Santander manda pelo botão "Excel": histórico em maiúsculas e números.
function extratoExcel(linhas) {
  let saldo = 100000;
  const planilha = extratoXlsx(linhas.map(([data, historico, valor, documento = '']) => {
    saldo += valor;
    return [br(data), historico, documento, valor, saldo];
  }));
  return { nome: 'extrato-exemplo.xlsx', conteudo_base64: planilha.toString('base64') };
}

const ONTEM = daquiA(-1);
const ANTEONTEM = daquiA(-2);
const linhasBase = [
  [ANTEONTEM, 'Pix Recebido CLIENTE UM', 2800],
  [ANTEONTEM, 'Pix Recebido CLIENTE DOIS', 3500],
  [ANTEONTEM, 'Tarifa Pix Recebido Qr Checkout', -150],
  [ANTEONTEM, 'Pagamento Cartao De Debito GETNET-MAESTRO', 6150, '0000000001'],
  [ONTEM, 'Pix Recebido PARENTE EXEMPLO', 200000],
  [ONTEM, 'Pix Recebido CLIENTE TRES', 4200],
  [ONTEM, 'Tarifa Pix Recebido Qr Checkout', -150],
  [ONTEM, 'Pagamento De Boleto Outros Bancos DISTRIBUIDORA EXEMPLO', -48210, '0000000002'],
  [ONTEM, 'Pix Enviado GAS EXEMPLO', -11000],
];
const decisao = async (arquivo, historico) => {
  const { body } = await api.post('/extrato/previa').send({ arquivo });
  return body.itens.find((i) => i.historico === historico);
};

describe('POST /extrato/previa', () => {
  it('sugere: Pix recebido = venda, Getnet fica de fora, tarifa = banco, boleto pelo valor e o resto a decidir', async () => {
    await api.post('/despesas').send(comItem({
      descricao: 'Bebidas', categoria: 'Bebidas', estabelecimento: 'Distribuidora Exemplo',
      valor_centavos: 48210, forma_pagamento: 'boleto', vencimento: ONTEM,
    }));
    await api.put(`/fechamentos/${ANTEONTEM}`).send({ dinheiro_centavos: 50000, pix_conta_centavos: 1000 });

    const { status, body } = await api.post('/extrato/previa').send({ arquivo: extrato(linhasBase) });

    expect(status).toBe(200);
    expect(body).toMatchObject({ lancamentos: 9, ja_importados: 0, maquininha: 1, vendas: { quantidade: 4, total_centavos: 210500 } });
    const acao = Object.fromEntries(body.itens.map((i) => [i.historico + i.data, i.sugestao]));
    expect(acao[`Pix Recebido PARENTE EXEMPLO${ONTEM}`]).toEqual({ acao: 'venda', alerta: 'valor alto para uma venda: confira' });
    expect(acao[`Tarifa Pix Recebido Qr Checkout${ONTEM}`]).toMatchObject({ acao: 'despesa', categoria: CATEGORIA_BANCO });
    expect(acao[`Pagamento De Boleto Outros Bancos DISTRIBUIDORA EXEMPLO${ONTEM}`])
      .toMatchObject({ acao: 'pagar_conta', origem: 'valor', conta: { tipo: 'boleto', id: 1 } });
    expect(acao[`Pix Enviado GAS EXEMPLO${ONTEM}`]).toEqual({ acao: 'escolher' });
    expect(body.pix_por_dia).toEqual([
      { data: ANTEONTEM, antes_centavos: 1000, depois_centavos: 6300 },
      { data: ONTEM, antes_centavos: 0, depois_centavos: 204200 },
    ]);
  });

  it('só deixa ligar o pagamento a uma conta que vence perto dele (o de um mês não paga a do mês seguinte)', async () => {
    const BOLETO = 'Pagamento De Boleto Outros Bancos DISTRIBUIDORA EXEMPLO';
    await api.post('/despesas').send(comItem({
      descricao: 'Bebidas do mês que vem', categoria: 'Bebidas', estabelecimento: 'Distribuidora Exemplo',
      valor_centavos: 48210, forma_pagamento: 'boleto', vencimento: daquiA(28),
    }));
    const arquivo = extrato(linhasBase);

    const item = await decisao(arquivo, BOLETO);
    expect(item.sugestao).toEqual({ acao: 'escolher' }); // mesmo valor, mas vence um mês depois
    expect(item.contas).toEqual([]);

    const gas = await decisao(arquivo, 'Pix Enviado GAS EXEMPLO');
    const { status, body } = await api.post('/extrato').send({ arquivo, decisoes: [
      { indice: item.indice, acao: 'pagar_conta', conta: { tipo: 'boleto', id: 1 } },
      { indice: gas.indice, acao: 'ignorar' },
    ] });

    expect(status).toBe(400);
    expect(body.detalhes.join(' ')).toMatch(/Bebidas do mês que vem .*vence em .*longe deste pagamento/);
    expect((await api.get('/despesas/1')).body.pago).toBe(false);
  });

  it('recusa arquivo que não é extrato', async () => {
    const arquivo = { nome: 'x.csv', conteudo_base64: Buffer.from('a;b\n1;2').toString('base64') };
    const { status, body } = await api.post('/extrato/previa').send({ arquivo });

    expect(status).toBe(400);
    expect(body.detalhes[0]).toMatch(/não parece o extrato/);
  });
});

describe('POST /extrato', () => {
  it('não importa enquanto houver saída sem decisão', async () => {
    const { status, body } = await api.post('/extrato').send({ arquivo: extrato(linhasBase) });

    expect(status).toBe(400);
    expect(body.detalhes.join(' ')).toMatch(/diga o que é: .* Pix Enviado GAS EXEMPLO/);
    expect((await api.get('/despesas')).body).toEqual([]);
  });

  it('importa: Pix na conta de cada dia, conta paga, despesas e "não é venda"; importar de novo não duplica', async () => {
    await api.post('/despesas').send(comItem({
      descricao: 'Bebidas', categoria: 'Bebidas', estabelecimento: 'Distribuidora Exemplo',
      valor_centavos: 48210, forma_pagamento: 'boleto', vencimento: ONTEM,
    }));
    await api.put(`/fechamentos/${ANTEONTEM}`).send({ dinheiro_centavos: 50000, pix_conta_centavos: 1000 });
    const arquivo = extrato(linhasBase);
    const gas = await decisao(arquivo, 'Pix Enviado GAS EXEMPLO');
    const parente = await decisao(arquivo, 'Pix Recebido PARENTE EXEMPLO');

    const { status, body } = await api.post('/extrato').send({ arquivo, decisoes: [
      { indice: gas.indice, acao: 'despesa', tipo: 'trabalho', categoria: 'Gás' },
      { indice: parente.indice, acao: 'nao_e_venda' },
    ] });

    expect(status).toBe(200);
    expect(body).toMatchObject({ dias_com_pix: 2, contas_pagas: 1, despesas_criadas: 2, vendas: { total_centavos: 10500 } });
    const caixa = (await api.get(`/fechamentos?mes=${ONTEM.slice(0, 7)}`)).body;
    const doDia = (data) => caixa.find((f) => f.data === data);
    if (ONTEM.slice(0, 7) === ANTEONTEM.slice(0, 7)) {
      expect(doDia(ANTEONTEM)).toMatchObject({ dinheiro_centavos: 50000, pix_conta_centavos: 6300 }); // dinheiro mantido
    }
    expect(doDia(ONTEM)).toMatchObject({ dinheiro_centavos: 0, pix_conta_centavos: 4200 }); // sem o Pix do parente

    const despesas = (await api.get('/despesas')).body;
    expect(despesas.find((d) => d.descricao === 'Bebidas')).toMatchObject({ pago: true, data_pagamento: ONTEM });
    expect(despesas.find((d) => d.descricao.startsWith('Pix Enviado GAS'))).toMatchObject({ valor_centavos: 11000, forma_pagamento: 'pix' });
    if (ONTEM.slice(0, 7) === ANTEONTEM.slice(0, 7)) {
      expect(despesas.find((d) => d.descricao.startsWith('Tarifa Pix'))).toMatchObject({
        descricao: 'Tarifa Pix Recebido Qr Checkout (2 lançamentos)', valor_centavos: 300,
      });
    }

    const denovo = await api.post('/extrato/previa').send({ arquivo });
    expect(denovo.body).toMatchObject({ ja_importados: 9, itens: [] });
    const reimportado = await api.post('/extrato').send({ arquivo });
    expect(reimportado.body).toMatchObject({ ja_importados: 9, contas_pagas: 0, despesas_criadas: 0 });
    expect((await api.get('/despesas')).body).toHaveLength(despesas.length);
  });

  it('extrato em Excel: o que já veio pelo CSV não entra de novo, e a memória vale nos dois formatos', async () => {
    const csv = extrato(linhasBase);
    const gas = await decisao(csv, 'Pix Enviado GAS EXEMPLO');
    const boleto = await decisao(csv, 'Pagamento De Boleto Outros Bancos DISTRIBUIDORA EXEMPLO');
    const importado = await api.post('/extrato').send({ arquivo: csv, decisoes: [
      { indice: gas.indice, acao: 'despesa', tipo: 'trabalho', categoria: 'Gás' },
      { indice: boleto.indice, acao: 'ignorar' },
    ] });
    expect(importado.status).toBe(200);

    const hojeGas = [hoje(), 'Pix Enviado GAS EXEMPLO', -9000];
    const { status, body } = await api.post('/extrato/previa').send({ arquivo: extratoExcel([...linhasBase, hojeGas]) });

    expect(status).toBe(200);
    expect(body).toMatchObject({ lancamentos: 10, ja_importados: 9 });
    expect(body.itens).toHaveLength(1);
    expect(body.itens[0]).toMatchObject({ historico: 'PIX ENVIADO GAS EXEMPLO', valor_centavos: -9000 });
    expect(body.itens[0].sugestao).toMatchObject({ acao: 'despesa', categoria: 'Gás', origem: 'memoria' });
  });

  it('extrato seguinte: lembra "não é venda" e a categoria, e soma os Pix de um dia que já tinha sido importado', async () => {
    const primeiro = extrato(linhasBase.slice(4)); // só os de ontem
    const gas = await decisao(primeiro, 'Pix Enviado GAS EXEMPLO');
    const parente = await decisao(primeiro, 'Pix Recebido PARENTE EXEMPLO');
    const boleto = await decisao(primeiro, 'Pagamento De Boleto Outros Bancos DISTRIBUIDORA EXEMPLO');
    await api.post('/extrato').send({ arquivo: primeiro, decisoes: [
      { indice: gas.indice, acao: 'despesa', tipo: 'trabalho', categoria: 'Gás' },
      { indice: parente.indice, acao: 'nao_e_venda' },
      { indice: boleto.indice, acao: 'despesa', tipo: 'trabalho', categoria: 'Alimentos' },
    ] });

    // O extrato seguinte repete o dia de ontem e traz lançamentos novos.
    const segundo = extrato([
      ...linhasBase.slice(4),
      [ONTEM, 'Pix Recebido CLIENTE QUATRO', 1500],
      [ONTEM, 'Pix Recebido PARENTE EXEMPLO', 50000],
      [ONTEM, 'Pix Enviado GAS EXEMPLO', -9000],
    ]);
    const { body } = await api.post('/extrato/previa').send({ arquivo: segundo });

    expect(body.ja_importados).toBe(5);
    expect(body.itens.map((i) => [i.historico, i.sugestao.acao, i.sugestao.origem])).toEqual([
      ['Pix Recebido CLIENTE QUATRO', 'venda', undefined],
      ['Pix Recebido PARENTE EXEMPLO', 'nao_e_venda', 'memoria'],
      ['Pix Enviado GAS EXEMPLO', 'despesa', 'memoria'],
    ]);
    expect(body.pix_por_dia).toEqual([{ data: ONTEM, antes_centavos: 4200, depois_centavos: 5700 }]);

    await api.post('/extrato').send({ arquivo: segundo });
    const caixa = (await api.get(`/fechamentos?mes=${ONTEM.slice(0, 7)}`)).body.find((f) => f.data === ONTEM);
    expect(caixa.pix_conta_centavos).toBe(5700);
  });

  it('débito automático: escolhido uma vez para a conta fixa, nas próximas vezes já vem sugerido', async () => {
    const dia = Number(hoje().slice(8, 10)); // vence hoje: a conta já existe neste mês
    await api.post('/contas-fixas').send({
      nome: 'Luz', forma: 'debito_automatico', dia_vencimento: dia, tipo: 'pessoal', categoria: 'Contas da casa',
    });
    const contas = (await api.get('/contas-a-pagar')).body.contas;
    const luz = contas.find((c) => c.descricao === 'Luz');
    const arquivo = extrato([[ONTEM, 'Debito Aut. Cta Energia Eletrica LUZ EXEMPLO', -21090]]);
    const linha = await decisao(arquivo, 'Debito Aut. Cta Energia Eletrica LUZ EXEMPLO');
    expect(linha.sugestao).toEqual({ acao: 'escolher' }); // valor da luz ainda não informado

    const { body } = await api.post('/extrato').send({ arquivo, decisoes: [
      { indice: linha.indice, acao: 'pagar_conta', conta_tipo: 'conta_fixa', conta_id: luz.id },
    ] });

    expect(body.contas_pagas).toBe(1);
    expect((await api.get('/contas-a-pagar')).body.contas.find((c) => c.descricao === 'Luz')).toBeUndefined();
    const despesa = (await api.get('/despesas')).body[0];
    expect(despesa).toMatchObject({ descricao: 'Luz', valor_centavos: 21090, forma_pagamento: 'debito' });

    // Próximo extrato com o mesmo débito: a conta deste mês já foi paga, então sugere ignorar e avisa.
    const proximo = await decisao(extrato([[ONTEM, 'Debito Aut. Cta Energia Eletrica LUZ EXEMPLO', -21500]]),
      'Debito Aut. Cta Energia Eletrica LUZ EXEMPLO');
    expect(proximo.sugestao).toMatchObject({ acao: 'ignorar', origem: 'memoria' });
  });
});
