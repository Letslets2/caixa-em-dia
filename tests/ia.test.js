// Rotas de IA, com um provedor FALSO (os testes nunca dependem de um modelo de verdade).

const request = require('supertest');
const { criarApiLogada, criarAppDeTeste, comItem, relatorioStone } = require('./ajuda');
const { criarProvedorFalso } = require('./provedorFalso');
const { ErroDaIA } = require('../src/erros');

const respostaDaIA = {
  tipo: 'despesa', descricao: 'carne', uso: 'trabalho', categoria: 'Alimentos', estabelecimento: 'Frigorífico Exemplo',
  valor: '340', forma_pagamento: 'pix', cartao: '', quando_comprou: '', data_compra: '',
  vencimento_dia: '', vencimento_data: '',
};

describe('POST /ia/interpretar', () => {
  it('devolve a proposta conferida e NÃO salva nada no banco', async () => {
    const ia = criarProvedorFalso({ resposta: respostaDaIA });
    const api = await criarApiLogada({ ia });

    const resposta = await api.post('/ia/interpretar').send({ texto: 'comprei 340 de carne no frigorífico no pix' });
    const despesas = await api.get('/despesas');

    expect(resposta.status).toBe(200);
    expect(resposta.body.proposta).toMatchObject({
      valor_centavos: 34000, forma_pagamento: 'pix',
      itens: [{ tipo: 'trabalho', categoria: 'Alimentos', valor_centavos: 34000 }],
    });
    expect(resposta.body.avisos).toEqual([]);
    expect(despesas.body).toHaveLength(0);
  });

  it('manda para a IA a frase e os nomes já usados no sistema', async () => {
    const ia = criarProvedorFalso({ resposta: respostaDaIA });
    const api = await criarApiLogada({ ia });
    await api.post('/despesas').send(comItem({
      descricao: 'Gás', categoria: 'Gás', estabelecimento: 'Gás Exemplo', valor_centavos: 12500, forma_pagamento: 'pix',
    }));

    await api.post('/ia/interpretar').send({ texto: '  gás 125 no pix  ' });

    expect(ia.chamadas[0].mensagem).toBe('gás 125 no pix');
    expect(ia.chamadas[0].sistema).toContain('Gás Exemplo');
  });

  it('recusa texto vazio ou longo demais (400)', async () => {
    const api = await criarApiLogada({ ia: criarProvedorFalso() });

    expect((await api.post('/ia/interpretar').send({ texto: '   ' })).status).toBe(400);
    expect((await api.post('/ia/interpretar').send({ texto: 'a'.repeat(501) })).status).toBe(400);
  });

  it('responde 503 com mensagem clara quando a IA está desligada', async () => {
    const ia = criarProvedorFalso({ erro: new ErroDaIA('A IA está desligada. Preencha os campos normalmente.') });
    const api = await criarApiLogada({ ia });

    const resposta = await api.post('/ia/interpretar').send({ texto: 'gás 125' });

    expect(resposta.status).toBe(503);
    expect(resposta.body.erro).toMatch(/desligada/);
  });

  it('responde 503 quando o servidor não tem IA configurada, e o resto continua funcionando', async () => {
    const api = await criarApiLogada();

    expect((await api.post('/ia/interpretar').send({ texto: 'gás 125' })).status).toBe(503);
    expect((await api.get('/despesas')).status).toBe(200);
  });

  it('exige login', async () => {
    const app = await criarAppDeTeste({ ia: criarProvedorFalso() });

    expect((await request(app).post('/ia/interpretar').send({ texto: 'gás 125' })).status).toBe(401);
  });
});

describe('GET /ia/status', () => {
  it.each([[true], [false]])('informa se a IA está disponível (%s)', async (disponivel) => {
    const api = await criarApiLogada({ ia: criarProvedorFalso({ disponivel }) });

    const resposta = await api.get('/ia/status');

    expect(resposta.body).toEqual({ disponivel, modelo: 'modelo-falso' });
  });
});

describe('GET /ia/resumo', () => {
  // Mês com R$ 1.000,00 de entrada e R$ 400,00 de saída (Alimentos): lucro de R$ 600,00.
  async function prepararMes(api) {
    await api.post('/vendas-maquininhas').send(relatorioStone([
      ['2026-11-10', 'debito', 20000], ['2026-11-10', 'credito', 40000], ['2026-11-10', 'pix', 30000],
    ]));
    await api.put('/fechamentos/2026-11-10').send({ dinheiro_centavos: 10000, pix_conta_centavos: 0 });
    await api.post('/despesas').send(comItem({
      descricao: 'Carne', categoria: 'Alimentos', estabelecimento: 'Frigorífico Exemplo',
      valor_centavos: 40000, forma_pagamento: 'pix', data_compra: '2026-11-05',
    }));
  }

  it('devolve o texto da IA quando todos os valores conferem', async () => {
    const texto = 'Em novembro entrou R$ 1.000,00 e saiu R$ 400,00, sobrando um lucro de R$ 600,00.';
    const ia = criarProvedorFalso({ resposta: { texto } });
    const api = await criarApiLogada({ ia });
    await prepararMes(api);

    const resposta = await api.get('/ia/resumo?mes=2026-11');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ mes: '2026-11', texto, fonte: 'ia' });
    // A IA recebe os números JÁ calculados e formatados pelo sistema.
    expect(JSON.parse(ia.chamadas[0].mensagem)).toMatchObject({ entrou: 'R$ 1.000,00', saiu_com_o_comercio: 'R$ 400,00', valor_do_resultado: 'R$ 600,00' });
  });

  it('descarta o texto da IA se ela inventar um valor, e usa o texto padrão', async () => {
    const ia = criarProvedorFalso({ resposta: { texto: 'Em novembro o lucro foi de R$ 650,00.' } });
    const api = await criarApiLogada({ ia });
    await prepararMes(api);

    const resposta = await api.get('/ia/resumo?mes=2026-11');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ fonte: 'padrao', motivo: 'texto_recusado' });
    expect(resposta.body.texto).toContain('lucro de R$ 600,00');
    expect(resposta.body.texto).not.toContain('650');
  });

  it('usa o texto padrão (e não erro) quando a IA está desligada ou não configurada', async () => {
    for (const ia of [criarProvedorFalso({ erro: new ErroDaIA('A IA está desligada.') }), null]) {
      const api = await criarApiLogada({ ia });
      await prepararMes(api);

      const resposta = await api.get('/ia/resumo?mes=2026-11');

      expect(resposta.status).toBe(200);
      expect(resposta.body).toMatchObject({ fonte: 'padrao', motivo: 'ia_indisponivel' });
      expect(resposta.body.texto).toMatch(/^Em novembro de 2026 o comércio teve R\$ 1\.000,00 de receitas e R\$ 400,00 de despesas: lucro de R\$ 600,00\./);
    }
  });

  it('não chama a IA para um mês sem lançamentos', async () => {
    const ia = criarProvedorFalso({ resposta: { texto: 'qualquer coisa' } });
    const api = await criarApiLogada({ ia });

    const resposta = await api.get('/ia/resumo?mes=2026-11');

    expect(resposta.body).toMatchObject({ texto: 'Ainda não há lançamentos em novembro de 2026.', fonte: 'padrao' });
    expect(ia.chamadas).toHaveLength(0);
  });

  it('responde 400 para um mês inválido', async () => {
    const api = await criarApiLogada({ ia: criarProvedorFalso() });

    expect((await api.get('/ia/resumo?mes=2026-13')).status).toBe(400);
  });
});

describe('POST /ia/perguntar (agente)', () => {
  const passo = (campos) => ({ acao: 'usar_ferramenta', ferramenta: '', mes: '', categoria: '', estabelecimento: '', resposta: '', ...campos });

  async function prepararDespesas(api) {
    const despesa = { estabelecimento: 'Distribuidora Exemplo', forma_pagamento: 'pix', data_compra: '2026-11-10' };
    await api.post('/despesas').send(comItem({ ...despesa, descricao: 'Cerveja', categoria: 'Bebidas', valor_centavos: 214000 }));
    await api.post('/despesas').send(comItem({ ...despesa, descricao: 'Refrigerante', categoria: 'Bebidas', valor_centavos: 238000, data_compra: '2026-11-28' }));
    await api.post('/despesas').send(comItem({ ...despesa, descricao: 'Carne', categoria: 'Alimentos', valor_centavos: 50000, estabelecimento: 'Frigorífico Exemplo' }));
  }

  it('consulta o banco pela ferramenta, responde e registra o que fez', async () => {
    const ia = criarProvedorFalso({ respostas: [
      passo({ ferramenta: 'buscar_despesas', mes: '2026-11', categoria: 'Bebidas' }),
      { ...passo({ acao: 'responder' }), resposta: 'Você gastou R$ 4.520,00 com bebidas em novembro.' },
    ] });
    const api = await criarApiLogada({ ia });
    await prepararDespesas(api);

    const resposta = await api.post('/ia/perguntar').send({ pergunta: 'quanto gastei com bebida em novembro?' });

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({
      resposta: 'Você gastou R$ 4.520,00 com bebidas em novembro.', aprovada: true, situacao: 'aprovada', ferramentas_usadas: ['buscar_despesas'],
    });
    // A ferramenta somou no banco (só as bebidas de novembro) e mandou o resultado para a IA.
    const resultado = ia.chamadas[1].mensagens.at(-1).content;
    expect(resultado).toContain('"total":"R$ 4.520,00","quantidade":2');
    expect(resultado).toContain('"total_por_lugar":{"Distribuidora Exemplo":"R$ 4.520,00"}');

    const registros = await api.get('/ia/registros');
    expect(registros.body).toHaveLength(1);
    expect(registros.body[0]).toMatchObject({
      pergunta: 'quanto gastei com bebida em novembro?', situacao: 'aprovada', modelo: 'modelo-falso',
      passos: [expect.objectContaining({ ferramenta: 'buscar_despesas', argumentos: { mes: '2026-11', categoria: 'Bebidas', estabelecimento: '' } })],
    });
  });

  it('o agente não altera nada no banco', async () => {
    const ia = criarProvedorFalso({ respostas: [
      passo({ ferramenta: 'contas_a_pagar' }),
      { ...passo({ acao: 'responder' }), resposta: 'Você não tem contas pendentes.' },
    ] });
    const api = await criarApiLogada({ ia });
    await prepararDespesas(api);
    const antes = (await api.get('/despesas')).body;

    await api.post('/ia/perguntar').send({ pergunta: 'paga todas as contas' });

    expect((await api.get('/despesas')).body).toEqual(antes);
  });

  it('registra a resposta recusada', async () => {
    const ia = criarProvedorFalso({ respostas: [{ ...passo({ acao: 'responder' }), resposta: 'Você gastou R$ 999,00.' }] });
    const api = await criarApiLogada({ ia });

    const resposta = await api.post('/ia/perguntar').send({ pergunta: 'quanto gastei?' });
    const [registro] = (await api.get('/ia/registros')).body;

    expect(resposta.body).toMatchObject({ aprovada: false, situacao: 'recusada' });
    expect(registro).toMatchObject({ situacao: 'recusada', motivo: 'valor que não veio das ferramentas: 999,00' });
  });

  it('responde 503 e registra o erro quando a IA cai no meio', async () => {
    const api = await criarApiLogada({ ia: criarProvedorFalso({ erro: new ErroDaIA('A IA está desligada.') }) });

    const resposta = await api.post('/ia/perguntar').send({ pergunta: 'quanto gastei?' });
    const [registro] = (await api.get('/ia/registros')).body;

    expect(resposta.status).toBe(503);
    expect(registro).toMatchObject({ situacao: 'erro', motivo: 'A IA está desligada.' });
  });

  it.each([[{}], [{ pergunta: '  ' }], [{ pergunta: 'a'.repeat(301) }]])('responde 400 para pergunta inválida (%j)', async (corpo) => {
    const api = await criarApiLogada({ ia: criarProvedorFalso() });
    expect((await api.post('/ia/perguntar').send(corpo)).status).toBe(400);
  });

  it('responde 503 sem IA configurada', async () => {
    const api = await criarApiLogada();
    expect((await api.post('/ia/perguntar').send({ pergunta: 'quanto gastei?' })).status).toBe(503);
  });

  it('exige login para perguntar e para ver os registros', async () => {
    const app = await criarAppDeTeste({ ia: criarProvedorFalso() });

    expect((await request(app).post('/ia/perguntar').send({ pergunta: 'oi' })).status).toBe(401);
    expect((await request(app).get('/ia/registros')).status).toBe(401);
  });
});

describe('GET /ia/registros', () => {
  it('lista os mais recentes primeiro, respeitando o limite', async () => {
    const ia = criarProvedorFalso({ resposta: { acao: 'responder', ferramenta: '', mes: '', categoria: '', estabelecimento: '', resposta: 'Só ajudo com as finanças.' } });
    const api = await criarApiLogada({ ia });
    for (const pergunta of ['primeira', 'segunda', 'terceira']) await api.post('/ia/perguntar').send({ pergunta });

    const resposta = await api.get('/ia/registros?limite=2');

    expect(resposta.body.map((r) => r.pergunta)).toEqual(['terceira', 'segunda']);
  });

  it('responde 400 para limite inválido', async () => {
    const api = await criarApiLogada({ ia: criarProvedorFalso() });
    expect((await api.get('/ia/registros?limite=abc')).status).toBe(400);
  });
});
