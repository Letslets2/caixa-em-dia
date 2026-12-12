// avaliarIA.js: mede a qualidade do "Preencher com IA" com o modelo DE VERDADE.
//
//   npm run avaliar-ia                 (usa o modelo padrão, qwen3:4b)
//   npm run avaliar-ia -- qwen3:1.7b   (compara outro modelo)
//
// Roda frases de teste com a resposta esperada e mostra o acerto por campo, o tempo e os erros.
// Não entra no CI: precisa do Ollama ligado. Os testes do Jest usam um provedor falso.
//
// A data de "hoje" é fixa (sexta-feira, 04/12/2026) para que "ontem" e "dia 15" tenham
// sempre a mesma resposta certa, em qualquer dia em que o script rodar.

const { criarProvedorOllama } = require('../src/ia/provedorOllama');
const { ESQUEMA_LANCAMENTO, montarPromptLancamento, normalizarLancamento } = require('../src/ia/lancamento');

const DATA_HOJE = '2026-12-04';
const ESTABELECIMENTOS = ['Frigorífico Exemplo', 'Atacado Exemplo', 'Mercado Exemplo', 'Hortifruti Exemplo'];
const CARTOES = ['Cartão Atacado', 'Nubank'];

// Só os campos listados em "esperado" são conferidos. null = a IA NÃO deve inventar esse campo.
const CASOS = [
  { frase: 'comprei 340 de carne no frigorífico, boleto pra dia 15',
    esperado: { tipo: 'despesa', valor_centavos: 34000, uso: 'trabalho', categoria: 'Alimentos', estabelecimento: 'Frigorífico Exemplo', forma_pagamento: 'boleto', vencimento: '2026-12-15' } },
  { frase: 'gás 125 no pix',
    esperado: { tipo: 'despesa', valor_centavos: 12500, categoria: 'Gás', forma_pagamento: 'pix', estabelecimento: null } },
  { frase: 'ontem passei 89,90 de guardanapo e copo no cartão do atacado',
    esperado: { tipo: 'despesa', valor_centavos: 8990, categoria: 'Descartáveis', forma_pagamento: 'credito', cartao: 'Cartão Atacado', data_compra: '2026-12-03' } },
  { frase: 'fatura do cartão atacado deu 1.250,40, vence dia 10',
    esperado: { tipo: 'fatura', valor_centavos: 125040, cartao: 'Cartão Atacado', vencimento: '2026-12-10' } },
  { frase: '2 caixas de cerveja no mercado, 180 reais em dinheiro',
    esperado: { tipo: 'despesa', valor_centavos: 18000, categoria: 'Bebidas', forma_pagamento: 'dinheiro', estabelecimento: 'Mercado Exemplo' } },
  { frase: 'anteontem comprei embalagem de quentinha, 95,50 no pix',
    esperado: { tipo: 'despesa', valor_centavos: 9550, categoria: 'Quentinhas', forma_pagamento: 'pix', data_compra: '2026-12-02' } },
  { frase: 'boleto da distribuidora de bebidas, 1.480, vence dia 2',
    esperado: { tipo: 'despesa', valor_centavos: 148000, categoria: 'Bebidas', forma_pagamento: 'boleto', vencimento: '2027-01-02' } },
  { frase: 'fatura do nubank 830 vence dia 20',
    esperado: { tipo: 'fatura', valor_centavos: 83000, cartao: 'Nubank', vencimento: '2026-12-20' } },
  { frase: 'paguei 60 de verdura no hortifruti',
    esperado: { tipo: 'despesa', valor_centavos: 6000, categoria: 'Alimentos', estabelecimento: 'Hortifruti Exemplo', forma_pagamento: null } },
  { frase: 'refrigerante e água, 210 no cartão',
    esperado: { tipo: 'despesa', valor_centavos: 21000, categoria: 'Bebidas', forma_pagamento: 'credito', cartao: null } },
  { frase: 'comprei arroz e feijão no dia 01/12, 156 no pix',
    esperado: { tipo: 'despesa', valor_centavos: 15600, categoria: 'Alimentos', forma_pagamento: 'pix', data_compra: '2026-12-01' } },
  { frase: 'botijão 120',
    esperado: { tipo: 'despesa', valor_centavos: 12000, categoria: 'Gás', forma_pagamento: null } },
  { frase: '45 de palito e sacola no atacado exemplo no dinheiro',
    esperado: { tipo: 'despesa', valor_centavos: 4500, categoria: 'Descartáveis', forma_pagamento: 'dinheiro', estabelecimento: 'Atacado Exemplo' } },
  { frase: 'frango, 15 kg por 270,00, boleto pro dia 18',
    esperado: { tipo: 'despesa', valor_centavos: 27000, categoria: 'Alimentos', forma_pagamento: 'boleto', vencimento: '2026-12-18' } },
  { frase: 'fatura do cartão atacado 2.100 vencendo em 05/01/2027',
    esperado: { tipo: 'fatura', valor_centavos: 210000, cartao: 'Cartão Atacado', vencimento: '2027-01-05' } },
  // Gastos pessoais (da casa)
  { frase: 'gasolina 150 no débito',
    esperado: { tipo: 'despesa', valor_centavos: 15000, uso: 'pessoal', categoria: 'Transporte e combustível', forma_pagamento: 'debito' } },
  { frase: 'condomínio 650 no pix',
    esperado: { tipo: 'despesa', valor_centavos: 65000, uso: 'pessoal', categoria: 'Moradia', forma_pagamento: 'pix' } },
  { frase: 'conta de luz de casa 210, boleto pra dia 10',
    esperado: { tipo: 'despesa', valor_centavos: 21000, uso: 'pessoal', categoria: 'Contas da casa', forma_pagamento: 'boleto', vencimento: '2026-12-10' } },
];

// Nomes (lugar e cartão) contam como certos se um contém o outro, sem diferenciar maiúsculas:
// "Atacado" para "Atacado Exemplo" está bom, porque a pessoa confere na tela.
const CAMPOS_DE_NOME = ['estabelecimento', 'cartao'];

function acertou(campo, esperado, obtido) {
  if (esperado === null) return obtido === null;
  if (CAMPOS_DE_NOME.includes(campo) && typeof obtido === 'string') {
    const [a, b] = [esperado.toLowerCase(), obtido.toLowerCase()];
    return a.includes(b) || b.includes(a);
  }
  return obtido === esperado;
}

async function avaliar() {
  const modelo = process.argv[2] || process.env.OLLAMA_MODELO || 'qwen3:4b';
  const provedor = criarProvedorOllama({ url: process.env.OLLAMA_URL, modelo });
  if (!(await provedor.estaDisponivel())) {
    console.error(`O Ollama não está ligado ou o modelo ${modelo} não foi baixado (ollama pull ${modelo}).`);
    process.exit(1);
  }

  const sistema = montarPromptLancamento({ dataHoje: DATA_HOJE, estabelecimentos: ESTABELECIMENTOS, cartoes: CARTOES });
  const porCampo = {}; // campo -> { certos, total }
  const tempos = [];
  const erros = [];
  let frasesCertas = 0;

  console.log(`Avaliando ${modelo} com ${CASOS.length} frases (hoje = ${DATA_HOJE})...\n`);
  for (const [i, { frase, esperado }] of CASOS.entries()) {
    const { dados, metricas } = await provedor.gerarJSON({ sistema, mensagem: frase, esquema: ESQUEMA_LANCAMENTO });
    const { proposta: completa } = normalizarLancamento(dados, DATA_HOJE, frase);
    // A despesa vem com os itens; a IA sugere um item só, então comparamos o tipo e a categoria dele.
    const [item] = completa.itens ?? [];
    const proposta = { ...completa, uso: item?.tipo ?? null, categoria: item?.categoria ?? null };
    tempos.push(metricas.duracao_ms);

    const errados = [];
    for (const [campo, valor] of Object.entries(esperado)) {
      porCampo[campo] ??= { certos: 0, total: 0 };
      porCampo[campo].total += 1;
      if (acertou(campo, valor, proposta[campo] ?? null)) porCampo[campo].certos += 1;
      else errados.push(`${campo}: esperado ${JSON.stringify(valor)}, veio ${JSON.stringify(proposta[campo] ?? null)}`);
    }
    if (errados.length) erros.push({ frase, errados });
    else frasesCertas += 1;
    console.log(`${String(i + 1).padStart(2)}. ${errados.length ? '✗' : '✓'} ${frase} (${(metricas.duracao_ms / 1000).toFixed(1)} s)`);
  }

  const porcento = (certos, total) => `${Math.round((certos / total) * 100)}%`;
  console.log(`\nFrases 100% certas: ${frasesCertas}/${CASOS.length} (${porcento(frasesCertas, CASOS.length)})`);
  console.log('Acerto por campo:');
  for (const [campo, { certos, total }] of Object.entries(porCampo)) {
    console.log(`  ${campo.padEnd(16)} ${certos}/${total} (${porcento(certos, total)})`);
  }
  const media = tempos.reduce((a, b) => a + b, 0) / tempos.length;
  console.log(`Tempo: média ${(media / 1000).toFixed(1)} s, máximo ${(Math.max(...tempos) / 1000).toFixed(1)} s`);

  if (erros.length) {
    console.log('\nErros:');
    for (const { frase, errados } of erros) console.log(`  "${frase}"\n    - ${errados.join('\n    - ')}`);
  }
}

avaliar().catch((erro) => {
  console.error(`Falha na avaliação: ${erro.message}`);
  process.exit(1);
});
