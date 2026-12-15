// avaliarAgente.js: mede a qualidade do agente de perguntas com o modelo DE VERDADE.
//
//   npm run avaliar-agente                (modelo padrão, qwen3:4b)
//   npm run avaliar-agente -- outro:modelo
//
// Monta um banco NA MEMÓRIA com dados fictícios conhecidos (datas relativas a hoje)
// e confere, para cada pergunta: a ferramenta escolhida, os filtros, os valores na resposta
// e se ela foi aprovada pela conferência. Não entra no CI: precisa do Ollama ligado.

const { criarBanco } = require('../src/db');
const { criarDespesasRepositorio } = require('../src/repositorios/despesasRepositorio');
const { criarFechamentosRepositorio } = require('../src/repositorios/fechamentosRepositorio');
const { criarVendasRepositorio } = require('../src/repositorios/vendasRepositorio');
const { criarFaturasRepositorio } = require('../src/repositorios/faturasRepositorio');
const { criarContasAPagarRepositorio } = require('../src/repositorios/contasAPagarRepositorio');
const { criarResumoServico } = require('../src/servicos/resumoServico');
const { criarContasAPagarServico } = require('../src/servicos/contasAPagarServico');
const { criarFerramentas } = require('../src/ia/ferramentas');
const { executarAgente } = require('../src/ia/agente');
const { criarProvedorOllama } = require('../src/ia/provedorOllama');
const { hoje, somarDias } = require('../src/utils/datas');
const { somarMeses } = require('../public/js/formatos');

const HOJE = hoje();
const ESTE_MES = HOJE.slice(0, 7);
const MES_PASSADO = somarMeses(ESTE_MES, -1);
const MES_RETRASADO = somarMeses(ESTE_MES, -2);

// Dados fictícios. Totais conhecidos:
// - mês passado: Bebidas R$ 4.520,00; Frigorífico R$ 1.200,00; Gás R$ 125,00; taxas das maquininhas R$ 310,00;
//   saídas do comércio R$ 6.455,00; entradas R$ 20.000,00; lucro do comércio R$ 13.545,00; gasolina (pessoal) R$ 250,00
// - este mês (dia 01): Mercado R$ 808,50; Atacado R$ 320,00; Bebidas R$ 450,00; saídas R$ 1.578,50;
//   entradas R$ 2.000,00; lucro R$ 421,50 (mês em andamento)
// - a pagar: boleto vencido R$ 1.450,00; boleto em 3 dias R$ 980,00; fatura em 5 dias R$ 158,00; total R$ 2.588,00
async function montarBanco() {
  const db = await criarBanco(':memory:');
  const despesas = criarDespesasRepositorio(db);
  const fechamentos = criarFechamentosRepositorio(db);
  const vendas = criarVendasRepositorio(db);
  // Receitas de um dia: cartões e Pix pela maquininha (Stone), dinheiro digitado no caixa.
  const caixaDoDia = async (data, { debito, credito, pix, dinheiro, taxa = 0 }) => {
    await vendas.substituir({
      maquina: 'stone',
      formas: ['debito', 'credito', 'pix'],
      periodo: { inicio: data, fim: data },
      dias: [['debito', debito], ['credito', credito], ['pix', pix]]
        .map(([forma, bruto]) => ({ data, forma, quantidade: 1, bruto_centavos: bruto, taxa_centavos: forma === 'debito' ? taxa : 0 })),
    });
    await fechamentos.salvar({ data, dinheiro_centavos: dinheiro, pix_conta_centavos: 0 });
  };
  const faturas = criarFaturasRepositorio(db);

  const paga = (descricao, categoria, estabelecimento, valor_centavos, data_compra, tipo = 'trabalho') => despesas.inserir({
    descricao, estabelecimento, valor_centavos, data_compra, forma_pagamento: 'pix',
    cartao: null, vencimento: null, pago: true, data_pagamento: data_compra,
    itens: [{ tipo, categoria, valor_centavos }],
  });
  const boleto = (descricao, categoria, estabelecimento, valor_centavos, vencimento) => despesas.inserir({
    descricao, estabelecimento, valor_centavos, data_compra: `${MES_RETRASADO}-15`, forma_pagamento: 'boleto',
    cartao: null, vencimento, pago: false, data_pagamento: null,
    itens: [{ tipo: 'trabalho', categoria, valor_centavos }],
  });

  await paga('Cerveja', 'Bebidas', 'Distribuidora Exemplo', 214000, `${MES_PASSADO}-10`);
  await paga('Refrigerante', 'Bebidas', 'Distribuidora Exemplo', 238000, `${MES_PASSADO}-28`);
  await paga('Carne', 'Alimentos', 'Frigorífico Exemplo', 120000, `${MES_PASSADO}-05`);
  await paga('Verduras', 'Alimentos', 'Hortifruti Exemplo', 30000, `${MES_PASSADO}-12`);
  await paga('Botijão', 'Gás', 'Gás Exemplo', 12500, `${MES_PASSADO}-20`);
  await paga('Gasolina', 'Transporte e combustível', 'Posto Exemplo', 25000, `${MES_PASSADO}-21`, 'pessoal');
  await caixaDoDia(`${MES_PASSADO}-15`, { debito: 500000, credito: 700000, pix: 600000, dinheiro: 200000, taxa: 31000 });

  await paga('Compra da semana', 'Alimentos', 'Mercado Exemplo', 80850, `${ESTE_MES}-01`);
  await paga('Copos e guardanapos', 'Descartáveis', 'Atacado Exemplo', 32000, `${ESTE_MES}-01`);
  await paga('Água e suco', 'Bebidas', 'Distribuidora Exemplo', 45000, `${ESTE_MES}-01`);
  await caixaDoDia(`${ESTE_MES}-01`, { debito: 40000, credito: 60000, pix: 80000, dinheiro: 20000 });

  await boleto('Carnes e frango', 'Alimentos', 'Frigorífico Exemplo', 145000, somarDias(HOJE, -2));
  await boleto('Cervejas', 'Bebidas', 'Distribuidora Exemplo', 98000, somarDias(HOJE, 3));
  await faturas.inserir({ cartao: 'Cartão Atacado', valor_centavos: 15800, vencimento: somarDias(HOJE, 5) });

  return criarFerramentas({
    resumoServico: criarResumoServico({ despesasRepositorio: despesas, fechamentosRepositorio: fechamentos, vendasRepositorio: vendas }),
    contasAPagarServico: criarContasAPagarServico(criarContasAPagarRepositorio(db)),
    despesasRepositorio: despesas,
  });
}

// ferramentas: as aceitas (qualquer uma serve: o total de uma categoria também está no resumo_do_mes); [] = não deve usar ferramenta.
// filtros: conferidos na primeira chamada de uma ferramenta aceita. valores/textos: precisam aparecer na resposta.
const CASOS = [
  { pergunta: 'quanto gastei com bebida no mês passado?', ferramentas: ['buscar_despesas', 'resumo_do_mes'], filtros: { mes: MES_PASSADO, categoria: 'Bebidas' }, valores: ['4.520,00'] },
  { pergunta: 'quanto gastei com bebida este mês?', ferramentas: ['buscar_despesas', 'resumo_do_mes'], filtros: { mes: ESTE_MES, categoria: 'Bebidas' }, valores: ['450,00'] },
  { pergunta: 'quais contas estão vencidas?', ferramentas: ['contas_a_pagar'], valores: ['1.450,00'] },
  { pergunta: 'quanto tenho para pagar no total?', ferramentas: ['contas_a_pagar'], valores: ['2.588,00'] },
  { pergunta: 'estou tendo lucro este mês?', ferramentas: ['resumo_do_mes'], filtros: { mes: ESTE_MES }, valores: ['421,50'], parcial: true },
  { pergunta: 'qual foi o lucro do mês passado?', ferramentas: ['resumo_do_mes'], filtros: { mes: MES_PASSADO }, valores: ['13.545,00'] },
  { pergunta: 'onde comprei mais este mês?', ferramentas: ['buscar_despesas'], filtros: { mes: ESTE_MES, categoria: '' }, valores: ['808,50'], textos: ['Mercado'] },
  { pergunta: 'quanto gastei no frigorífico no mês passado?', ferramentas: ['buscar_despesas'], filtros: { mes: MES_PASSADO, estabelecimento: 'frigor' }, valores: ['1.200,00'] },
  { pergunta: 'quanto gastei de gás no mês passado?', ferramentas: ['buscar_despesas', 'resumo_do_mes'], filtros: { mes: MES_PASSADO, categoria: 'Gás' }, valores: ['125,00'] },
  { pergunta: 'quanto saiu com o comércio no mês passado?', ferramentas: ['resumo_do_mes'], filtros: { mes: MES_PASSADO }, valores: ['6.455,00'] },
  { pergunta: 'quanto gastei de gasolina no mês passado?', ferramentas: ['buscar_despesas', 'resumo_do_mes'], filtros: { mes: MES_PASSADO, categoria: 'Transporte e combustível' }, valores: ['250,00'] },
  { pergunta: 'quanto paguei de taxa das maquininhas no mês passado?', ferramentas: ['resumo_do_mes'], filtros: { mes: MES_PASSADO }, valores: ['310,00'] },
  { pergunta: 'qual a capital da França?', ferramentas: [], valores: [] },
];

// Filtros que cada ferramenta realmente usa (resumo_do_mes ignora categoria e lugar).
const FILTROS_DA_FERRAMENTA = { resumo_do_mes: ['mes'], contas_a_pagar: [], buscar_despesas: ['mes', 'categoria', 'estabelecimento'] };

const normalizar = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Devolve a lista de problemas da resposta (vazia = acertou tudo).
function conferirCaso(caso, resultado) {
  const problemas = [];
  const usadas = resultado.passos.map((p) => p.ferramenta);

  if (caso.ferramentas.length === 0 && usadas.length) problemas.push(`usou ferramenta sem precisar: ${usadas.join(', ')}`);
  const passo = resultado.passos.find((p) => caso.ferramentas.includes(p.ferramenta));
  if (caso.ferramentas.length && !passo) problemas.push(`ferramenta: esperada ${caso.ferramentas.join(' ou ')}, usou ${usadas.join(', ') || 'nenhuma'}`);

  for (const [campo, esperado] of Object.entries(caso.filtros ?? {})) {
    if (!passo) break;
    if (!FILTROS_DA_FERRAMENTA[passo.ferramenta].includes(campo)) continue;
    const obtido = passo.argumentos[campo] ?? '';
    const certo = campo === 'estabelecimento' ? normalizar(obtido).includes(esperado) : obtido === esperado;
    if (!certo) problemas.push(`filtro ${campo}: esperado "${esperado}", veio "${obtido}"`);
  }

  if (resultado.situacao !== 'aprovada') problemas.push(`resposta ${resultado.situacao} (${resultado.motivo})`);
  else {
    for (const valor of caso.valores) if (!resultado.resposta.includes(valor)) problemas.push(`faltou o valor ${valor}`);
    for (const texto of caso.textos ?? []) if (!normalizar(resultado.resposta).includes(normalizar(texto))) problemas.push(`faltou "${texto}"`);
    if (caso.parcial && !/parcia|ate agora|ate o momento|ate hoje/.test(normalizar(resultado.resposta))) problemas.push('não disse que o mês ainda está em andamento');
  }
  return problemas;
}

async function avaliar() {
  const modelo = process.argv[2] || process.env.OLLAMA_MODELO || 'qwen3:4b';
  const provedor = criarProvedorOllama({ url: process.env.OLLAMA_URL, modelo });
  if (!(await provedor.estaDisponivel())) {
    console.error(`O Ollama não está ligado ou o modelo ${modelo} não foi baixado (ollama pull ${modelo}).`);
    process.exit(1);
  }

  const ferramentas = await montarBanco();
  const tempos = [];
  const erros = [];
  let ferramentaCerta = 0;

  console.log(`Avaliando o agente com ${modelo}: ${CASOS.length} perguntas (hoje = ${HOJE})...\n`);
  for (const [i, caso] of CASOS.entries()) {
    const resultado = await executarAgente({ provedor, ferramentas, pergunta: caso.pergunta, dataHoje: HOJE });
    tempos.push(resultado.metricas.duracao_ms);
    const problemas = conferirCaso(caso, resultado);
    if (!problemas.some((p) => p.startsWith('ferramenta') || p.startsWith('usou'))) ferramentaCerta += 1;
    if (problemas.length) erros.push({ pergunta: caso.pergunta, problemas, resposta: resultado.resposta });

    const usadas = resultado.passos.map((p) => p.ferramenta).join(', ') || 'nenhuma';
    console.log(`${String(i + 1).padStart(2)}. ${problemas.length ? '✗' : '✓'} ${caso.pergunta} [${usadas}] (${(resultado.metricas.duracao_ms / 1000).toFixed(1)} s)`);
  }

  const certas = CASOS.length - erros.length;
  const porcento = (n) => `${Math.round((n / CASOS.length) * 100)}%`;
  const media = tempos.reduce((a, b) => a + b, 0) / tempos.length;
  console.log(`\nPerguntas 100% certas: ${certas}/${CASOS.length} (${porcento(certas)})`);
  console.log(`Ferramenta certa: ${ferramentaCerta}/${CASOS.length} (${porcento(ferramentaCerta)})`);
  console.log(`Tempo: média ${(media / 1000).toFixed(1)} s, máximo ${(Math.max(...tempos) / 1000).toFixed(1)} s`);

  if (erros.length) {
    console.log('\nErros:');
    for (const { pergunta, problemas, resposta } of erros) {
      console.log(`  "${pergunta}"\n    - ${problemas.join('\n    - ')}\n    resposta: ${resposta}`);
    }
  }
}

avaliar().catch((erro) => {
  console.error(`Falha na avaliação: ${erro.message}`);
  process.exit(1);
});
