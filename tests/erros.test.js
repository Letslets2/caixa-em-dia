// Testes de integração dos ERROS: a API responde com o status e a mensagem certos.

const request = require('supertest');
const { criarApp } = require('../src/app');
const { criarBanco } = require('../src/db');

let app;

beforeEach(async () => {
  const db = await criarBanco(':memory:');
  app = criarApp({ db });
});

describe('validação (400)', () => {
  it('responde 400 com a lista de problemas quando faltam dados', async () => {
    const resposta = await request(app).post('/despesas').send({ descricao: 'Sem valor' });

    expect(resposta.status).toBe(400);
    expect(resposta.body.erro).toBe('Dados inválidos');
    expect(resposta.body.detalhes).toContain('valor_centavos deve ser um número inteiro maior que zero');
  });

  it('responde 400 quando o JSON está mal formado', async () => {
    const resposta = await request(app)
      .post('/despesas')
      .set('Content-Type', 'application/json')
      .send('{"descricao": "faltou fechar');

    expect(resposta.status).toBe(400);
    expect(resposta.body).toEqual({ erro: 'JSON inválido no corpo da requisição' });
  });

  it('responde 400 para um id que não é número', async () => {
    const resposta = await request(app).get('/despesas/abc');

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes).toEqual(['id deve ser um número inteiro positivo']);
  });

  it('responde 400 para um filtro de status inválido', async () => {
    const resposta = await request(app).get('/despesas?status=qualquer');

    expect(resposta.status).toBe(400);
  });

  it('responde 400 para data_pagamento inválida', async () => {
    await request(app).post('/despesas').send({
      descricao: 'Carne', categoria: 'Alimentos', estabelecimento: 'Distribuidora Exemplo',
      valor_centavos: 120000, forma_pagamento: 'boleto', vencimento: '2026-12-15',
    });

    const resposta = await request(app).patch('/despesas/1/pagar').send({ data_pagamento: '15/12/2026' });

    expect(resposta.status).toBe(400);
  });
});

describe('erro inesperado (500)', () => {
  // MOCK: um banco FALSO que sempre falha. Ele substitui o banco real para simular
  // uma situação difícil de provocar de verdade (ex.: o banco caiu).
  const bancoQueFalha = {
    execute: jest.fn().mockRejectedValue(new Error('conexão com o banco perdida')),
  };

  it('responde 500 com mensagem genérica, sem expor o erro interno', async () => {
    // Silencia o console.error só neste teste, para o log não poluir a saída.
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const appComBancoQueFalha = criarApp({ db: bancoQueFalha });

    const resposta = await request(appComBancoQueFalha).get('/despesas');

    expect(resposta.status).toBe(500);
    expect(resposta.body).toEqual({ erro: 'Erro interno do servidor' });
    expect(JSON.stringify(resposta.body)).not.toContain('conexão com o banco perdida');
    expect(log).toHaveBeenCalled(); // o detalhe foi para o log do servidor

    log.mockRestore();
  });
});
