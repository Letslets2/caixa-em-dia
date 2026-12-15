// API da importação da nota fiscal do mercado (com a nota FICTÍCIA de tests/arquivos/notas).

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { criarApiLogada } = require('./ajuda');

let api;

beforeEach(async () => {
  api = await criarApiLogada();
});

const arquivo = {
  nome: 'nota-mercado.html',
  conteudo_base64: fs.readFileSync(path.join(__dirname, 'arquivos', 'notas', 'nota-mercado.html')).toString('base64'),
};

// Escolhas da pessoa na revisão: o que a regra sugeriu, a vassoura em Limpeza e o sabão em pó na casa.
const classificacao = [
  { numero: 1, tipo: 'trabalho', categoria: 'Bebidas' },
  { numero: 2, tipo: 'trabalho', categoria: 'Alimentos' },
  { numero: 3, tipo: 'trabalho', categoria: 'Limpeza' },
  { numero: 4, tipo: 'trabalho', categoria: 'Descartáveis' },
  { numero: 5, tipo: 'trabalho', categoria: 'Alimentos' },
  { numero: 6, tipo: 'trabalho', categoria: 'Limpeza' },
  { numero: 7, tipo: 'pessoal', categoria: 'Mercado da casa' },
];
const salvar = (extra = {}) => api.post('/notas').send({
  arquivo, classificacao, forma_pagamento: 'credito', cartao: 'Cartão Mercado', ...extra,
});

describe('POST /notas/previa', () => {
  it('lê a nota e sugere as categorias, sem gravar nada', async () => {
    const resposta = await api.post('/notas/previa').send({ arquivo });

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ numero: '1234', total_centavos: 7738, forma_sugerida: 'credito', ja_importada: null });
    expect(resposta.body.itens.map((i) => i.categoria)).toEqual(
      ['Bebidas', 'Alimentos', 'Limpeza', 'Descartáveis', 'Alimentos', null, 'Limpeza'],
    );
    expect((await api.get('/despesas')).body).toEqual([]);
  });

  it('recusa arquivo que não é a nota', async () => {
    const resposta = await api.post('/notas/previa').send({
      arquivo: { nome: 'x.html', conteudo_base64: Buffer.from('<html></html>').toString('base64') },
    });

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes[0]).toMatch(/^x\.html: não parece a página da nota fiscal/);
  });
});

describe('POST /notas', () => {
  it('grava UMA despesa, na data da compra, com os produtos somados por categoria', async () => {
    const resposta = await salvar();

    expect(resposta.status).toBe(201);
    expect(resposta.body).toMatchObject({
      descricao: 'Nota fiscal 1234 (7 produtos)',
      estabelecimento: 'MERCADO EXEMPLO LTDA',
      valor_centavos: 7738,
      data_compra: '2026-11-10',
      forma_pagamento: 'credito',
      cartao: 'Cartão Mercado',
      chave_nota: '33261200000000000001650010000012341000000010',
    });
    expect(resposta.body.itens).toEqual([
      { tipo: 'trabalho', categoria: 'Alimentos', valor_centavos: 2918 }, // arroz 24,84 + cebola 4,34
      { tipo: 'trabalho', categoria: 'Limpeza', valor_centavos: 1744 }, // detergente 2,48 + vassoura 14,96
      { tipo: 'pessoal', categoria: 'Mercado da casa', valor_centavos: 1232 },
      { tipo: 'trabalho', categoria: 'Bebidas', valor_centavos: 996 },
      { tipo: 'trabalho', categoria: 'Descartáveis', valor_centavos: 848 },
    ]);
  });

  it('aprende as escolhas: na próxima prévia, a memória sugere o que foi corrigido', async () => {
    await salvar();
    await api.delete('/despesas/1'); // apaga para poder ver a prévia da mesma nota de novo

    const { body } = await api.post('/notas/previa').send({ arquivo });

    expect(body.itens.slice(5).map((i) => [i.descricao, i.tipo, i.categoria, i.origem])).toEqual([
      ['VASSOURA PELO', 'trabalho', 'Limpeza', 'memoria'],
      ['SABAO EM PO 1KG', 'pessoal', 'Mercado da casa', 'memoria'],
    ]);
  });

  it('não importa a mesma nota duas vezes (409), e a prévia avisa', async () => {
    await salvar();

    const segunda = await salvar();
    const previa = await api.post('/notas/previa').send({ arquivo });

    expect(segunda.status).toBe(409);
    expect(previa.body.ja_importada).toEqual({ despesa_id: 1, data_compra: '2026-11-10' });
  });

  it('exige categoria para todos os produtos', async () => {
    const resposta = await salvar({ classificacao: classificacao.slice(0, 5) });

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes).toEqual([
      'produto 6 (VASSOURA PELO): escolha a categoria',
      'produto 7 (SABAO EM PO 1KG): escolha a categoria',
    ]);
  });

  it('usa as regras da despesa (crédito exige o nome do cartão)', async () => {
    const resposta = await salvar({ cartao: '' });

    expect(resposta.status).toBe(400);
    expect(resposta.body.detalhes).toContain('cartao é obrigatório quando a forma de pagamento é crédito');
  });

  it('exige login', async () => {
    const resposta = await request(api.app).post('/notas/previa').send({ arquivo });

    expect(resposta.status).toBe(401);
  });
});

describe('POST /ia/classificar-produtos', () => {
  const { criarProvedorFalso } = require('./provedorFalso');
  const produtos = [{ numero: 6, descricao: 'VASSOURA PELO' }, { numero: 7, descricao: 'SABONETE 90G' }];

  it('devolve só as sugestões conferidas e manda à IA só número e descrição', async () => {
    const ia = criarProvedorFalso({ resposta: { produtos: [
      { numero: 6, uso: 'trabalho', categoria: 'Limpeza' },
      { numero: 7, uso: 'pessoal', categoria: 'Inventada' },
    ] } });
    const apiComIA = await criarApiLogada({ ia });

    const resposta = await apiComIA.post('/ia/classificar-produtos').send({ produtos });

    expect(resposta.status).toBe(200);
    expect(resposta.body.sugestoes).toEqual([{ numero: 6, tipo: 'trabalho', categoria: 'Limpeza' }]);
    expect(JSON.parse(ia.chamadas[0].mensagem)).toEqual(produtos);
  });

  it('valida a lista e responde 503 sem IA', async () => {
    const vazia = await criarApiLogada({ ia: criarProvedorFalso() });
    expect((await vazia.post('/ia/classificar-produtos').send({ produtos: [] })).status).toBe(400);

    const semIA = await api.post('/ia/classificar-produtos').send({ produtos });
    expect(semIA.status).toBe(503);
  });
});
