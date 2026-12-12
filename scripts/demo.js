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

  // Receitas do dia: últimos 30 dias, fechado às segundas-feiras.
  for (let n = 30; n >= 0; n--) {
    const data = diasAtras(n);
    if (new Date(`${data}T12:00:00`).getDay() === 1) continue;
    await fechamentos.salvar(data, {
      debito_centavos: variar(n + 1, 30000, 70000),
      credito_centavos: variar(n + 2, 40000, 110000),
      pix_centavos: variar(n + 3, 25000, 85000),
      dinheiro_centavos: variar(n + 5, 5000, 30000),
    });
  }

  // Item de uma categoria só (o total inteiro nela).
  const trabalho = (categoria, valor) => [{ tipo: 'trabalho', categoria, valor_centavos: valor }];
  const pessoal = (categoria, valor) => [{ tipo: 'pessoal', categoria, valor_centavos: valor }];
  const compra = (n, dados) => despesas.cadastrar({
    data_compra: diasAtras(n), valor_centavos: dados.itens.reduce((soma, i) => soma + i.valor_centavos, 0), ...dados,
  });

  // Compra da semana no mercado, no crédito, com a nota DIVIDIDA: comida e bebida do comércio
  // e uma parte para a casa.
  for (let n = 28; n >= 0; n -= 7) {
    await compra(n, {
      descricao: 'Compra da semana', estabelecimento: 'Mercado Exemplo', forma_pagamento: 'credito', cartao: 'Cartão Exemplo',
      itens: [
        { tipo: 'trabalho', categoria: 'Alimentos', valor_centavos: variar(n + 2, 45000, 65000) },
        { tipo: 'trabalho', categoria: 'Bebidas', valor_centavos: variar(n + 7, 12000, 20000) },
        { tipo: 'pessoal', categoria: 'Mercado da casa', valor_centavos: variar(n + 9, 8000, 15000) },
      ],
    });
    await compra(n, { descricao: 'Embalagens de quentinha', estabelecimento: 'Embalagens Exemplo',
      forma_pagamento: 'pix', itens: trabalho('Quentinhas', variar(n + 4, 18000, 26000)) });
  }
  for (let n = 27; n >= 0; n -= 9) {
    await compra(n, { descricao: 'Botijão de gás', estabelecimento: 'Gás Exemplo', forma_pagamento: 'pix',
      itens: trabalho('Gás', 12500) });
  }
  for (let n = 25; n >= 0; n -= 6) {
    await compra(n, { descricao: 'Verduras e legumes', estabelecimento: 'Hortifruti Exemplo', forma_pagamento: 'dinheiro',
      itens: trabalho('Alimentos', variar(n + 6, 9000, 16000)) });
  }
  await compra(20, { descricao: 'Copos e guardanapos', estabelecimento: 'Atacado Exemplo', forma_pagamento: 'credito',
    cartao: 'Cartão Atacado', itens: trabalho('Descartáveis', 15800) });
  await compra(18, { descricao: 'Produtos de limpeza', estabelecimento: 'Atacado Exemplo', forma_pagamento: 'debito',
    itens: trabalho('Limpeza', 8900) });
  await compra(15, { descricao: 'DAS do MEI', estabelecimento: 'Receita Federal', forma_pagamento: 'pix',
    itens: trabalho('Taxas e impostos (MEI)', 7590) });
  await compra(10, { descricao: 'Internet do comércio', estabelecimento: 'Provedor Exemplo', forma_pagamento: 'debito',
    itens: trabalho('Internet', 9990) });

  // Gastos pessoais (da casa), pagos com o dinheiro do comércio.
  await compra(22, { descricao: 'Condomínio', estabelecimento: 'Condomínio Exemplo', forma_pagamento: 'pix',
    itens: pessoal('Moradia', 65000) });
  await compra(19, { descricao: 'Conta de luz', estabelecimento: 'Companhia de Luz Exemplo', forma_pagamento: 'debito',
    itens: pessoal('Contas da casa', 21000) });
  await compra(14, { descricao: 'Gasolina', estabelecimento: 'Posto Exemplo', forma_pagamento: 'credito',
    cartao: 'Cartão Exemplo', itens: pessoal('Transporte e combustível', 25000) });
  await compra(9, { descricao: 'Remédios', estabelecimento: 'Farmácia Exemplo', forma_pagamento: 'debito',
    itens: pessoal('Farmácia e saúde', 8750) });
  await compra(5, { descricao: 'Ração', estabelecimento: 'Pet Shop Exemplo', forma_pagamento: 'pix',
    itens: pessoal('Pets', 12000) });

  // Boletos de fornecedores: um já pago e três pendentes (vencido, vencendo e em dia).
  const boleto = (n, vencimento, dados) => compra(n, { forma_pagamento: 'boleto', vencimento, ...dados });
  const pago = await boleto(24, diasAtras(10), { descricao: 'Bebidas', estabelecimento: 'Distribuidora Exemplo',
    itens: trabalho('Bebidas', 214000) });
  await despesas.pagar(pago.id, diasAtras(10));
  await boleto(12, diasAtras(2), { descricao: 'Carnes e frango', estabelecimento: 'Frigorífico Exemplo',
    itens: trabalho('Alimentos', 145000) });
  await boleto(6, somarDias(hoje(), 3), { descricao: 'Cervejas e refrigerantes', estabelecimento: 'Distribuidora Exemplo',
    itens: trabalho('Bebidas', 238000) });
  await boleto(2, somarDias(hoje(), 15), { descricao: 'Descartáveis', estabelecimento: 'Atacado Exemplo',
    itens: trabalho('Descartáveis', 32000) });

  // Faturas dos cartões de crédito (por enquanto, lembretes de pagamento).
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
  process.env.BACKUP = 'desligado'; // dados fictícios: não precisa de backup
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
