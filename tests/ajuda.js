// ajuda.js: monta o app para os testes, já com login feito.
//
// Os valores abaixo são SÓ de teste (nunca a senha real do comércio).
// O custo do bcrypt fica baixo (4) para os testes rodarem rápido; no sistema real é 12.

const request = require('supertest');
const bcrypt = require('bcryptjs');
const { criarApp } = require('../src/app');
const { criarBanco } = require('../src/db');

const SENHA_DE_TESTE = 'senha-de-teste';
const autenticacaoDeTeste = {
  senhaHash: bcrypt.hashSync(SENHA_DE_TESTE, 4),
  segredo: 'segredo-de-teste-com-pelo-menos-32-caracteres',
};

// App sem login feito, com banco novo em memória (ou o banco passado).
async function criarAppDeTeste({ db, ia, lerPdf } = {}) {
  return criarApp({ db: db ?? await criarBanco(':memory:'), autenticacao: autenticacaoDeTeste, ia, lerPdf });
}

// App com login feito: api.get('/rota') já manda o cabeçalho Authorization.
async function criarApiLogada(opcoes) {
  const app = await criarAppDeTeste(opcoes);
  const { body } = await request(app).post('/login').send({ senha: SENHA_DE_TESTE });

  const comToken = (metodo) => (url) =>
    request(app)[metodo](url).set('Authorization', `Bearer ${body.token}`);

  return {
    app,
    token: body.token,
    get: comToken('get'),
    post: comToken('post'),
    put: comToken('put'),
    patch: comToken('patch'),
    delete: comToken('delete'),
  };
}

// Despesa de uma categoria só, escrita do jeito curto nos testes:
//   comItem({ categoria: 'Bebidas', valor_centavos: 5000, ... })  (tipo padrão: trabalho)
// vira o formato da API, com a lista de itens.
function comItem({ categoria, tipo = 'trabalho', ...dados }) {
  return { ...dados, itens: [{ tipo, categoria, valor_centavos: dados.valor_centavos }] };
}

// Corpo para POST /vendas-maquininhas com um relatório da Stone FICTÍCIO e mínimo (só as
// colunas que o leitor usa), sem taxa. Ex.: relatorioStone([['2026-11-10', 'debito', 40000]]).
function relatorioStone(vendas) {
  const reais = (c) => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')}`;
  const linhas = vendas.map(([data, forma, valor]) => {
    const dataBr = data.split('-').reverse().join('/');
    const nome = { debito: 'Debito', credito: 'Credito', pix: 'Pix QRcode', voucher: 'Voucher' }[forma];
    return `${dataBr} 12:00;${nome};${reais(valor)};${reais(valor)};Aprovada`;
  });
  const csv = ['DATA DE CAPTURA;FORMA DE PAGAMENTO;VALOR BRUTO ATUALIZADO;VALOR LÍQUIDO;ÚLTIMO STATUS', ...linhas].join('\n');
  return { arquivos: [{ nome: 'stone.csv', conteudo_base64: Buffer.from(csv, 'utf8').toString('base64') }] };
}

module.exports = {
  criarAppDeTeste, criarApiLogada, comItem, relatorioStone, SENHA_DE_TESTE, autenticacaoDeTeste,
};
