// Rotas de IA, com um provedor FALSO (os testes nunca dependem de um modelo de verdade).

const request = require('supertest');
const { criarApiLogada, criarAppDeTeste } = require('./ajuda');
const { criarProvedorFalso } = require('./provedorFalso');
const { ErroDaIA } = require('../src/erros');

const respostaDaIA = {
  tipo: 'despesa', descricao: 'carne', categoria: 'Alimentos', estabelecimento: 'Frigorífico Exemplo',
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
    expect(resposta.body.proposta).toMatchObject({ valor_centavos: 34000, categoria: 'Alimentos', forma_pagamento: 'pix' });
    expect(resposta.body.avisos).toEqual([]);
    expect(despesas.body).toHaveLength(0);
  });

  it('manda para a IA a frase e os nomes já usados no sistema', async () => {
    const ia = criarProvedorFalso({ resposta: respostaDaIA });
    const api = await criarApiLogada({ ia });
    await api.post('/despesas').send({
      descricao: 'Gás', categoria: 'Gás', estabelecimento: 'Gás Exemplo', valor_centavos: 12500, forma_pagamento: 'pix',
    });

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
    await api.put('/fechamentos/2026-11-10').send({ cartao_centavos: 60000, pix_centavos: 30000, dinheiro_centavos: 10000 });
    await api.post('/despesas').send({
      descricao: 'Carne', categoria: 'Alimentos', estabelecimento: 'Frigorífico Exemplo',
      valor_centavos: 40000, forma_pagamento: 'pix', data_compra: '2026-11-05',
    });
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
    expect(JSON.parse(ia.chamadas[0].mensagem)).toMatchObject({ entrou: 'R$ 1.000,00', saiu: 'R$ 400,00', valor_do_resultado: 'R$ 600,00' });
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
      expect(resposta.body.texto).toMatch(/^Em novembro de 2026 entrou R\$ 1\.000,00 e saiu R\$ 400,00: lucro de R\$ 600,00\./);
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
