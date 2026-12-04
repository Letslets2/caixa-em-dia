// A tela (arquivos da pasta public/) abre sem login; os DADOS continuam protegidos.

const request = require('supertest');
const { criarAppDeTeste } = require('./ajuda');

let app;

beforeEach(async () => {
  app = await criarAppDeTeste();
});

it('entrega a página inicial sem login', async () => {
  const resposta = await request(app).get('/');

  expect(resposta.status).toBe(200);
  expect(resposta.headers['content-type']).toMatch(/text\/html/);
  expect(resposta.text).toContain('Caixa em Dia');
});

it('entrega os scripts da tela', async () => {
  const resposta = await request(app).get('/js/formatos.js');

  expect(resposta.status).toBe(200);
  expect(resposta.headers['content-type']).toMatch(/javascript/);
});

it('manda os cabeçalhos de segurança (só scripts do próprio servidor)', async () => {
  const resposta = await request(app).get('/');

  expect(resposta.headers['content-security-policy']).toContain("script-src 'self'");
  expect(resposta.headers['x-content-type-options']).toBe('nosniff');
});

it('os dados continuam exigindo login', async () => {
  const resposta = await request(app).get('/despesas');

  expect(resposta.status).toBe(401);
});
