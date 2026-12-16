// Contas fixas pela API: cadastro, a conta do mês em Contas a pagar, pagar, informar valor e pular.

const { criarApiLogada } = require('./ajuda');
const { hoje } = require('../src/utils/datas');

let api;

beforeEach(async () => {
  api = await criarApiLogada();
});

// Dia de hoje: a conta com vencimento hoje é criada já neste mês (e vence hoje).
const diaDeHoje = Number(hoje().slice(8, 10));
const mesDeHoje = hoje().slice(0, 7);

const cadastrar = (dados) => api.post('/contas-fixas').send({ dia_vencimento: diaDeHoje, ...dados });
const contasFixasDoMes = async () => (await api.get('/contas-a-pagar')).body.contas.filter((c) => c.tipo === 'conta_fixa');

describe('POST /contas-fixas', () => {
  it('cadastra e a conta do mês aparece em Contas a pagar, sem duplicar ao abrir de novo', async () => {
    const resposta = await cadastrar({
      nome: 'Plano de saúde', forma: 'boleto', tipo: 'pessoal', categoria: 'Farmácia e saúde', valor_centavos: 150000,
    });
    expect(resposta.status).toBe(201);
    expect(resposta.body).toMatchObject({ nome: 'Plano de saúde', inicio_mes: mesDeHoje });

    await api.get('/contas-a-pagar');
    const contas = await contasFixasDoMes();

    expect(contas).toEqual([expect.objectContaining({
      descricao: 'Plano de saúde', valor_centavos: 150000, vencimento: hoje(), forma: 'boleto',
      sem_data: false, situacao: 'vence_em_breve',
    })]);
  });

  it('fatura não tem categoria e conta sem dia certo vale até o fim do mês', async () => {
    await cadastrar({ nome: 'Cartão Exemplo', forma: 'fatura' });
    await cadastrar({
      nome: 'Celular', forma: 'boleto', dia_vencimento: null, tipo: 'pessoal', categoria: 'Contas da casa',
    });

    const contas = await contasFixasDoMes();
    const celular = contas.find((c) => c.descricao === 'Celular');

    expect(contas.find((c) => c.descricao === 'Fatura Cartão Exemplo')).toMatchObject({ valor_centavos: null });
    expect(celular).toMatchObject({ sem_data: true, valor_centavos: null });
    expect(celular.vencimento.slice(0, 7)).toBe(mesDeHoje);
    expect((await api.get('/contas-a-pagar')).body.sem_valor).toBe(2);
  });

  it('recusa conta sem categoria (quando não é fatura)', async () => {
    const resposta = await cadastrar({ nome: 'Condomínio', forma: 'boleto' });

    expect(resposta.status).toBe(400);
  });
});

describe('conta do mês', () => {
  it('pagar boleto vira despesa paga, com a categoria, e entra no resumo', async () => {
    await cadastrar({ nome: 'Condomínio', forma: 'boleto', tipo: 'pessoal', categoria: 'Moradia', valor_centavos: 80000 });
    const [conta] = await contasFixasDoMes();

    const resposta = await api.post(`/contas-fixas/mes/${conta.id}/pagar`).send({});

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ situacao: 'paga', valor_centavos: 80000 });
    const despesa = (await api.get(`/despesas/${resposta.body.despesa_id}`)).body;
    expect(despesa).toMatchObject({ descricao: 'Condomínio', pago: true, data_pagamento: hoje(), forma_pagamento: 'boleto' });
    expect(despesa.itens).toEqual([expect.objectContaining({ tipo: 'pessoal', categoria: 'Moradia', valor_centavos: 80000 })]);
    expect(await contasFixasDoMes()).toEqual([]);
    expect((await api.get(`/resumo?mes=${mesDeHoje}`)).body.saidas_por_tipo.pessoal).toBe(80000);
  });

  it('fatura: informa o valor quando chega e, ao pagar, vira fatura paga (não entra no lucro)', async () => {
    await cadastrar({ nome: 'Cartão Exemplo', forma: 'fatura' });
    const [conta] = await contasFixasDoMes();

    expect((await api.patch(`/contas-fixas/mes/${conta.id}/valor`).send({ valor_centavos: 250000 })).status).toBe(200);
    expect((await api.get('/contas-a-pagar')).body.total_centavos).toBe(250000);

    const paga = await api.post(`/contas-fixas/mes/${conta.id}/pagar`).send({});
    const fatura = (await api.get(`/faturas/${paga.body.fatura_id}`)).body;

    expect(fatura).toMatchObject({ cartao: 'Cartão Exemplo', valor_centavos: 250000, pago: true });
    expect((await api.get(`/resumo?mes=${mesDeHoje}`)).body.saidas_por_tipo.trabalho).toBe(0);
  });

  it('débito automático vira despesa no débito, com o valor informado na hora', async () => {
    await cadastrar({ nome: 'Luz', forma: 'debito_automatico', tipo: 'pessoal', categoria: 'Contas da casa' });
    const [conta] = await contasFixasDoMes();

    const semValor = await api.post(`/contas-fixas/mes/${conta.id}/pagar`).send({});
    expect(semValor.status).toBe(400);

    const resposta = await api.post(`/contas-fixas/mes/${conta.id}/pagar`).send({ valor_centavos: 21090 });
    const despesa = (await api.get(`/despesas/${resposta.body.despesa_id}`)).body;
    expect(despesa).toMatchObject({ forma_pagamento: 'debito', valor_centavos: 21090, pago: true });
  });

  it('não paga duas vezes e pular tira a conta da lista', async () => {
    await cadastrar({ nome: 'Internet', forma: 'boleto', tipo: 'trabalho', categoria: 'Internet', valor_centavos: 9990 });
    await cadastrar({ nome: 'IPTU', forma: 'boleto', tipo: 'pessoal', categoria: 'Moradia', valor_centavos: 5000 });
    const [internet, iptu] = await contasFixasDoMes();

    expect((await api.post(`/contas-fixas/mes/${internet.id}/pagar`).send({})).status).toBe(200);
    expect((await api.post(`/contas-fixas/mes/${internet.id}/pagar`).send({})).status).toBe(409);

    expect((await api.post(`/contas-fixas/mes/${iptu.id}/pular`)).status).toBe(204);
    expect(await contasFixasDoMes()).toEqual([]);
    expect((await api.get('/despesas')).body).toHaveLength(1);
  });

  it('remover a conta fixa tira a pendente e para de criar; 404 para conta que não existe', async () => {
    const { body } = await cadastrar({ nome: 'Academia', forma: 'boleto', tipo: 'pessoal', categoria: 'Lazer', valor_centavos: 9000 });
    expect(await contasFixasDoMes()).toHaveLength(1);

    expect((await api.delete(`/contas-fixas/${body.id}`)).status).toBe(204);
    expect(await contasFixasDoMes()).toEqual([]);
    expect((await api.get('/contas-fixas')).body).toEqual([]);
    expect((await api.delete(`/contas-fixas/${body.id}`)).status).toBe(404);
    expect((await api.post('/contas-fixas/mes/999/pagar').send({ valor_centavos: 100 })).status).toBe(404);
  });
});
