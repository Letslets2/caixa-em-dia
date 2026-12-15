// Caixa do dia: só o que é digitado (dinheiro e Pix direto na conta).
// Débito, crédito e o Pix das maquininhas vêm da importação (tests/vendas.test.js).

const { criarApiLogada } = require('./ajuda');

let api;

beforeEach(async () => {
  api = await criarApiLogada();
});

const caixa = { dinheiro_centavos: 20000, pix_conta_centavos: 4500 };
const salvarCaixa = (data, valores) => api.put(`/fechamentos/${data}`).send(valores);

describe('PUT /fechamentos/:data', () => {
  it('registra o caixa do dia com status 201 e calcula o total digitado', async () => {
    const resposta = await salvarCaixa('2026-11-30', caixa);

    expect(resposta.status).toBe(201);
    expect(resposta.body).toMatchObject({ data: '2026-11-30', ...caixa, total_centavos: 24500 });
  });

  it('corrige o caixa do mesmo dia com status 200, sem criar outro (idempotente)', async () => {
    await salvarCaixa('2026-11-30', caixa);

    const correcao = await salvarCaixa('2026-11-30', { ...caixa, pix_conta_centavos: 5000 });
    const lista = await api.get('/fechamentos?mes=2026-11');

    expect(correcao.status).toBe(200);
    expect(correcao.body.total_centavos).toBe(25000);
    expect(lista.body).toHaveLength(1);
  });

  it('aceita um dia com tudo zero', async () => {
    const resposta = await salvarCaixa('2026-11-29', { dinheiro_centavos: 0, pix_conta_centavos: 0 });

    expect(resposta.status).toBe(201);
    expect(resposta.body.total_centavos).toBe(0);
  });

  it('recusa data no futuro', async () => {
    const resposta = await salvarCaixa('2999-01-01', caixa);

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes).toContain('data não pode ser no futuro');
  });

  it('recusa data inválida e valores negativos ou faltando', async () => {
    const resposta = await salvarCaixa('30-11-2026', { dinheiro_centavos: -1 });

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes).toEqual([
      'data deve ser uma data válida no formato AAAA-MM-DD',
      'dinheiro_centavos deve ser um número inteiro maior ou igual a zero',
      'pix_conta_centavos deve ser um número inteiro maior ou igual a zero',
    ]);
  });
});

describe('GET /fechamentos', () => {
  it('lista só os fechamentos do mês pedido, em ordem de data', async () => {
    await salvarCaixa('2026-11-30', caixa);
    await salvarCaixa('2026-11-02', caixa);
    await salvarCaixa('2026-10-31', caixa);

    const resposta = await api.get('/fechamentos?mes=2026-11');

    expect(resposta.status).toBe(200);
    expect(resposta.body.map((f) => f.data)).toEqual(['2026-11-02', '2026-11-30']);
  });

  it('recusa mês em formato inválido', async () => {
    const resposta = await api.get('/fechamentos?mes=11-2026');

    expect(resposta.status).toBe(400);
  });
});
