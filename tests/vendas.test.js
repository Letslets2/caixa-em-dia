// API da importação das vendas das maquininhas (com os relatórios FICTÍCIOS de tests/arquivos/vendas).

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { criarApiLogada } = require('./ajuda');

let api;

beforeEach(async () => {
  api = await criarApiLogada();
});

// Como a tela manda: nome do arquivo e conteúdo em base64.
const enviar = (...nomes) => ({
  arquivos: nomes.map((nome) => ({
    nome,
    conteudo_base64: fs.readFileSync(path.join(__dirname, 'arquivos', 'vendas', nome)).toString('base64'),
  })),
});

const TODOS = ['stone-vendas.csv', 'getnet-cartao.csv', 'getnet-pix.csv', 'getnet-voucher.csv'];

describe('POST /vendas-maquininhas/previa', () => {
  it('mostra o que seria importado de cada relatório, sem gravar nada', async () => {
    const resposta = await api.post('/vendas-maquininhas/previa').send(enviar(...TODOS));

    expect(resposta.status).toBe(200);
    expect(resposta.body.relatorios.map((r) => [r.relatorio, r.vendas, r.bruto_centavos, r.taxa_centavos])).toEqual([
      ['Stone: lista de vendas', 5, 22300, 420],
      ['Getnet: vendas no cartão', 3, 115657, 2455],
      ['Getnet: vendas no Pix', 2, 7200, 0],
      ['Getnet: vendas no voucher', 2, 3300, 0],
    ]);
    expect(resposta.body.relatorios[0].totais_centavos).toEqual({ debito: 6900, credito: 10000, pix: 5400 });

    const gravado = await api.get('/vendas-maquininhas?mes=2026-11');
    expect(gravado.body).toEqual([]);
  });

  it('recusa arquivo desconhecido e não importa nenhum', async () => {
    const corpo = enviar('stone-vendas.csv');
    corpo.arquivos.push({ nome: 'outro.csv', conteudo_base64: Buffer.from('A;B\n1;2').toString('base64') });

    const resposta = await api.post('/vendas-maquininhas').send(corpo);

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes[0]).toMatch(/^outro\.csv: não é um relatório de vendas conhecido/);
    expect((await api.get('/vendas-maquininhas?mes=2026-11')).body).toEqual([]);
  });

  it.each([
    [{}, 'envie pelo menos um arquivo'],
    [{ arquivos: [{ nome: 'a.csv' }] }, 'a.csv: conteúdo vazio'],
  ])('valida o envio %#', async (corpo, mensagem) => {
    const resposta = await api.post('/vendas-maquininhas/previa').send(corpo);

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes).toEqual([mensagem]);
  });
});

describe('POST /vendas-maquininhas', () => {
  it('importa e o resumo soma as maquininhas com o caixa digitado (voucher no crédito)', async () => {
    await api.put('/fechamentos/2026-11-10').send({ dinheiro_centavos: 15000, pix_conta_centavos: 2500 });

    const resposta = await api.post('/vendas-maquininhas').send(enviar(...TODOS));
    const resumo = await api.get('/resumo?mes=2026-11');

    expect(resposta.status).toBe(200);
    expect(resumo.body.entradas_por_forma).toEqual({
      debito: 6900 + 7600,
      credito: 10000 + 108057 + 3300, // Stone + Getnet + voucher
      pix: 5400 + 7200 + 2500, // máquinas + Pix direto na conta
      dinheiro: 15000,
    });
    expect(resumo.body.entradas_centavos).toBe(165957);
    expect(resumo.body.vendas_importadas_ate).toBe('2026-11-30');
  });

  it('as taxas das maquininhas entram como despesa do comércio e diminuem o lucro', async () => {
    await api.post('/despesas').send({
      descricao: 'Bebidas', estabelecimento: 'Distribuidora Exemplo', valor_centavos: 2000, data_compra: '2026-11-05',
      forma_pagamento: 'pix', itens: [{ tipo: 'trabalho', categoria: 'Bebidas', valor_centavos: 2000 }],
    });
    await api.post('/vendas-maquininhas').send(enviar(...TODOS));

    const { body } = await api.get('/resumo?mes=2026-11');

    // Stone R$ 4,20 + Getnet cartão R$ 24,55 = R$ 28,75, antes de Bebidas (ordem do maior para o menor).
    expect(Object.entries(body.saidas_por_categoria.trabalho)).toEqual([['Taxas das maquininhas', 2875], ['Bebidas', 2000]]);
    expect(body.saidas_por_tipo.trabalho).toBe(4875);
    expect(body.lucro_centavos).toBe(body.entradas_centavos - 4875);
  });

  it('mês sem vendas importadas não mostra taxa nem data de importação', async () => {
    const { body } = await api.get('/resumo?mes=2026-11');

    expect(body.saidas_por_categoria.trabalho).toEqual({});
    expect(body.vendas_importadas_ate).toBeNull();
  });

  it('importar o mesmo relatório de novo não duplica, e a prévia avisa o que será trocado', async () => {
    await api.post('/vendas-maquininhas').send(enviar('stone-vendas.csv'));

    const previa = await api.post('/vendas-maquininhas/previa').send(enviar('stone-vendas.csv'));
    await api.post('/vendas-maquininhas').send(enviar('stone-vendas.csv'));
    const resumo = await api.get('/resumo?mes=2026-11');

    expect(previa.body.relatorios[0].ja_importado_centavos).toBe(22300);
    expect(resumo.body.entradas_centavos).toBe(22300);
  });

  it('cada relatório substitui só a sua máquina e as suas formas', async () => {
    await api.post('/vendas-maquininhas').send(enviar('getnet-cartao.csv', 'getnet-voucher.csv'));
    // Importar só o Pix da Getnet depois não apaga o cartão nem o voucher dela.
    await api.post('/vendas-maquininhas').send(enviar('getnet-pix.csv'));

    const lista = await api.get('/vendas-maquininhas?mes=2026-11');

    expect(lista.body.map((v) => `${v.data} ${v.forma} ${v.bruto_centavos}`)).toEqual([
      '2026-11-02 debito 7600', '2026-11-02 pix 7200', '2026-11-03 credito 108057', '2026-11-12 voucher 3300',
    ]);
  });

  it('exige login, inclusive para o envio grande', async () => {
    const resposta = await request(api.app).post('/vendas-maquininhas').send(enviar('stone-vendas.csv'));

    expect(resposta.status).toBe(401);
  });

  it('responde 413 quando o envio passa do limite', async () => {
    const grande = 'A'.repeat(16 * 1024 * 1024);
    const resposta = await api.post('/vendas-maquininhas/previa')
      .set('Content-Type', 'application/json')
      .send(`{"arquivos":[{"nome":"a.csv","conteudo_base64":"${grande}"}]}`);

    expect(resposta.status).toBe(413);
  });
});

describe('GET /vendas-maquininhas', () => {
  it('recusa mês em formato errado', async () => {
    const resposta = await api.get('/vendas-maquininhas?mes=11-2026');

    expect(resposta.status).toBe(400);
  });
});
