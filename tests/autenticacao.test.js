// Testes de SEGURANÇA: só entra quem tem a senha, e o token não pode ser falsificado.

const request = require('supertest');
const jwt = require('jsonwebtoken');
const { criarAppDeTeste, SENHA_DE_TESTE, autenticacaoDeTeste } = require('./ajuda');
const { criarAutenticacaoServico } = require('../src/servicos/autenticacaoServico');

let app;

beforeEach(async () => {
  app = await criarAppDeTeste();
});

const entrar = (senha) => request(app).post('/login').send({ senha });
const listarComToken = (token) => request(app).get('/despesas').set('Authorization', `Bearer ${token}`);

describe('POST /login', () => {
  it('com a senha certa, devolve um token JWT (cabeçalho.dados.assinatura) que abre as rotas', async () => {
    const login = await entrar(SENHA_DE_TESTE);
    const lista = await listarComToken(login.body.token);

    expect(login.status).toBe(200);
    expect(login.body.token.split('.')).toHaveLength(3);
    expect(lista.status).toBe(200);
  });

  it.each([
    ['senha errada', 'senha-errada'],
    ['sem senha', undefined],
  ])('%s: responde 401 com mensagem genérica', async (_, senha) => {
    const resposta = await entrar(senha);

    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual({ erro: 'Senha incorreta' });
  });

  it('depois de 5 senhas erradas, bloqueia novas tentativas com 429 (até a senha certa)', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await entrar('chute')).status).toBe(401);
    }

    const sextaTentativa = await entrar(SENHA_DE_TESTE);

    expect(sextaTentativa.status).toBe(429);
    expect(sextaTentativa.body.erro).toMatch(/Muitas tentativas/);
  });
});

describe('rotas protegidas', () => {
  it('sem token: 401', async () => {
    const resposta = await request(app).get('/despesas');

    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual({ erro: 'Faça login para continuar' });
  });

  it('cabeçalho sem a palavra Bearer: 401', async () => {
    const { body } = await entrar(SENHA_DE_TESTE);

    const resposta = await request(app).get('/despesas').set('Authorization', body.token);

    expect(resposta.status).toBe(401);
  });

  it('token adulterado (dados trocados sem refazer a assinatura): 401', async () => {
    const { body } = await entrar(SENHA_DE_TESTE);
    const [cabecalho, , assinatura] = body.token.split('.');
    const dadosFalsos = Buffer.from(JSON.stringify({ sub: 'invasor' })).toString('base64url');

    const resposta = await listarComToken(`${cabecalho}.${dadosFalsos}.${assinatura}`);

    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual({ erro: 'Token inválido' });
  });

  it('token assinado com outro segredo: 401', async () => {
    const tokenFalso = jwt.sign({ sub: 'comercio' }, 'outro-segredo-qualquer-com-32-caracteres-ou-mais');

    expect((await listarComToken(tokenFalso)).status).toBe(401);
  });

  it('token "sem assinatura" (alg: none): 401', async () => {
    const parte = (objeto) => Buffer.from(JSON.stringify(objeto)).toString('base64url');
    const tokenSemAssinatura = `${parte({ alg: 'none', typ: 'JWT' })}.${parte({ sub: 'comercio' })}.`;

    expect((await listarComToken(tokenSemAssinatura)).status).toBe(401);
  });

  it('token vencido: 401 pedindo para entrar de novo', async () => {
    const umMinutoAtras = Math.floor(Date.now() / 1000) - 60;
    const tokenVencido = jwt.sign({ sub: 'comercio', exp: umMinutoAtras }, autenticacaoDeTeste.segredo);

    const resposta = await listarComToken(tokenVencido);

    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual({ erro: 'Login expirado, entre de novo' });
  });
});

describe('configuração (falha cedo)', () => {
  it.each([
    ['sem hash da senha', { segredo: autenticacaoDeTeste.segredo }],
    ['com a senha em texto no lugar do hash', { senhaHash: 'minhasenha', segredo: autenticacaoDeTeste.segredo }],
    ['com segredo curto demais', { senhaHash: autenticacaoDeTeste.senhaHash, segredo: 'curto' }],
  ])('recusa iniciar %s', (_, configuracao) => {
    expect(() => criarAutenticacaoServico(configuracao)).toThrow(/Configuração ausente/);
  });
});
