// demo.js: sobe o sistema em MODO DEMONSTRAÇÃO ("npm run demo").
//
// - Banco separado (data/demo.db), RECRIADO a cada vez com ~30 dias de dados FICTÍCIOS
//   (datas relativas a hoje, para a demonstração sempre parecer atual).
// - Outra porta (3001) e uma senha pública de demonstração.
// Serve para testar a tela e tirar prints sem tocar nos dados reais nem na senha real.
// As variáveis definidas aqui têm prioridade sobre o .env (o Node não sobrescreve as que já existem).

const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { criarBanco } = require('../src/db');
const { criarDespesasRepositorio } = require('../src/repositorios/despesasRepositorio');
const { criarDespesasServico } = require('../src/servicos/despesasServico');
const { criarFaturasRepositorio } = require('../src/repositorios/faturasRepositorio');
const { criarFaturasServico } = require('../src/servicos/faturasServico');
const { criarFechamentosRepositorio } = require('../src/repositorios/fechamentosRepositorio');
const { criarFechamentosServico } = require('../src/servicos/fechamentosServico');
const { hoje, somarDias } = require('../src/utils/datas');

const SENHA_DEMO = 'demonstracao';
const ARQUIVO_DEMO = 'data/demo.db';

// Variação "aleatória" mas sempre igual (determinística), arredondada a 50 centavos.
const variar = (i, minimo, maximo) => Math.round((minimo + ((i * 7919) % (maximo - minimo))) / 50) * 50;
const diasAtras = (n) => somarDias(hoje(), -n);

// Preenche o banco usando os SERVIÇOS (as mesmas regras e validações da API).
async function preencherComDadosFicticios(db) {
  const despesas = criarDespesasServico(criarDespesasRepositorio(db));
  const faturas = criarFaturasServico(criarFaturasRepositorio(db));
  const fechamentos = criarFechamentosServico(criarFechamentosRepositorio(db));

  // Caixa do dia: últimos 30 dias, fechado às segundas-feiras.
  for (let n = 30; n >= 0; n--) {
    const data = diasAtras(n);
    if (new Date(`${data}T12:00:00`).getDay() === 1) continue;
    await fechamentos.salvar(data, {
      cartao_centavos: variar(n + 1, 70000, 180000),
      pix_centavos: variar(n + 3, 25000, 85000),
      dinheiro_centavos: variar(n + 5, 5000, 30000),
    });
  }

  // Compras do dia a dia (já pagas).
  const compra = (n, dados) => despesas.cadastrar({ data_compra: diasAtras(n), ...dados });
  for (let n = 28; n >= 0; n -= 7) {
    await compra(n, { descricao: 'Compra da semana', categoria: 'Alimentos', estabelecimento: 'Mercado Exemplo',
      valor_centavos: variar(n + 2, 65000, 95000), forma_pagamento: 'cartao', cartao: 'Cartão Exemplo' });
    await compra(n, { descricao: 'Embalagens de quentinha', categoria: 'Quentinhas', estabelecimento: 'Embalagens Exemplo',
      valor_centavos: variar(n + 4, 18000, 26000), forma_pagamento: 'pix' });
  }
  for (let n = 27; n >= 0; n -= 9) {
    await compra(n, { descricao: 'Botijão de gás', categoria: 'Gás', estabelecimento: 'Gás Exemplo',
      valor_centavos: 12500, forma_pagamento: 'pix' });
  }
  for (let n = 25; n >= 0; n -= 6) {
    await compra(n, { descricao: 'Verduras e legumes', categoria: 'Alimentos', estabelecimento: 'Hortifruti Exemplo',
      valor_centavos: variar(n + 6, 9000, 16000), forma_pagamento: 'dinheiro' });
  }
  await compra(20, { descricao: 'Copos e guardanapos', categoria: 'Descartáveis', estabelecimento: 'Atacado Exemplo',
    valor_centavos: 15800, forma_pagamento: 'cartao', cartao: 'Cartão Atacado' });

  // Boletos de fornecedores: um já pago e três pendentes (vencido, vencendo e em dia).
  const boleto = (n, vencimento, dados) => despesas.cadastrar({
    data_compra: diasAtras(n), forma_pagamento: 'boleto', vencimento, ...dados,
  });
  const pago = await boleto(24, diasAtras(10), { descricao: 'Bebidas', categoria: 'Bebidas',
    estabelecimento: 'Distribuidora Exemplo', valor_centavos: 214000 });
  await despesas.pagar(pago.id, diasAtras(10));
  await boleto(12, diasAtras(2), { descricao: 'Carnes e frango', categoria: 'Alimentos',
    estabelecimento: 'Frigorífico Exemplo', valor_centavos: 145000 });
  await boleto(6, somarDias(hoje(), 3), { descricao: 'Cervejas e refrigerantes', categoria: 'Bebidas',
    estabelecimento: 'Distribuidora Exemplo', valor_centavos: 238000 });
  await boleto(2, somarDias(hoje(), 15), { descricao: 'Descartáveis', categoria: 'Descartáveis',
    estabelecimento: 'Atacado Exemplo', valor_centavos: 32000 });

  // Faturas dos cartões (só lembretes).
  await faturas.cadastrar({ cartao: 'Cartão Exemplo', valor_centavos: 312000, vencimento: somarDias(hoje(), 5) });
  await faturas.cadastrar({ cartao: 'Cartão Atacado', valor_centavos: 15800, vencimento: somarDias(hoje(), 20) });
}

async function iniciarDemo() {
  fs.mkdirSync('data', { recursive: true });
  fs.rmSync(ARQUIVO_DEMO, { force: true }); // começa sempre do zero
  const db = await criarBanco(`file:${ARQUIVO_DEMO}`);
  await preencherComDadosFicticios(db);
  db.close();

  process.env.PORT = '3001';
  process.env.DATABASE_URL = `file:${ARQUIVO_DEMO}`;
  process.env.SENHA_HASH = bcrypt.hashSync(SENHA_DEMO, 10);
  // Segredo novo a cada vez: um login da demonstração nunca vale no sistema real.
  process.env.JWT_SEGREDO = crypto.randomBytes(48).toString('base64url');

  console.log(`MODO DEMONSTRAÇÃO: banco ${ARQUIVO_DEMO} com dados fictícios, senha "${SENHA_DEMO}"`);
  require('../src/server');
}

iniciarDemo().catch((erro) => {
  console.error(`Não foi possível iniciar a demonstração: ${erro.message}`);
  process.exit(1);
});
