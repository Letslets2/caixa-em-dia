// resumoMes.js: o resumo do mês em linguagem simples ("Explicar o mês").
//
// Mesma regra do lançamento: o CÓDIGO calcula, a IA só ESCREVE.
// 1. montarFatos: o código calcula tudo (lucro, maior gasto, porcentagem, comparação) e já formata em R$.
// 2. A IA recebe esses fatos prontos e escreve 2 ou 3 frases.
// 3. conferirTexto: todo valor em reais e toda porcentagem do texto precisam estar nos fatos.
//    Se a IA inventar ou errar um número, o texto é descartado.
// 4. textoPadrao: texto montado pelo código, usado quando a IA erra ou está desligada.

const { centavosParaReais, mesParaBr } = require('../../public/js/formatos');

const TAMANHO_MAXIMO_TEXTO = 600;

const ESQUEMA_RESUMO = {
  type: 'object',
  properties: { texto: { type: 'string' } },
  required: ['texto'],
};

const PROMPT_RESUMO = `Você explica as finanças do mês para o dono de um pequeno bar/restaurante, em português simples.
O lucro ou prejuízo é do COMÉRCIO (receitas menos gastos do comércio). Os gastos pessoais são da casa e ficam à parte.
Você recebe FATOS já calculados. Escreva de 2 a 4 frases curtas, em texto corrido, sem listas e sem títulos, falando direto com o dono como "você" (ex.: "Em novembro você teve lucro de ...").
Regras:
- Use SOMENTE os fatos recebidos. Escreva os valores EXATAMENTE como vieram (ex.: "R$ 1.234,56").
- NÃO faça contas, NÃO arredonde e NÃO invente números.
- Se o resultado for prejuízo, use a palavra "prejuízo"; se for lucro, use "lucro".
- Se houver "gastos_pessoais", diga quanto foi e qual foi o saldo do mês (o que sobrou depois deles).
- Se "periodo" for "parcial", o mês ainda não acabou: diga "até agora". Se for "mês completo", NÃO diga que é parcial.
- Não dê conselhos.`;

function temDados(resumo) {
  return resumo.entradas_centavos > 0 || resumo.saidas_centavos > 0;
}

// "lucro de R$ 50,00" / "prejuízo de R$ 20,00" (sem sinal negativo, que confunde quem lê).
function textoResultado(lucroCentavos) {
  return `${lucroCentavos < 0 ? 'prejuízo' : 'lucro'} de ${centavosParaReais(Math.abs(lucroCentavos))}`;
}

// Calcula os fatos do mês a partir do resumo (e do mês anterior, para comparar). Função PURA.
// Devolve { fatos, permitidos }: "permitidos" são os únicos números que o texto pode citar.
// emAndamento: o mês ainda não acabou. Aí NÃO compara com o anterior (seria injusto comparar
// alguns dias com um mês inteiro) e o texto avisa que os números são parciais.
function montarFatos(resumo, resumoAnterior, { emAndamento = false } = {}) {
  const permitidos = new Set();
  const reais = (centavos) => {
    const texto = centavosParaReais(Math.abs(centavos));
    permitidos.add(texto.replace('R$ ', ''));
    return texto;
  };

  const fatos = {
    mes: mesParaBr(resumo.mes),
    entrou: reais(resumo.entradas_centavos),
    saiu_com_o_comercio: reais(resumo.saidas_por_tipo.trabalho),
    resultado: resumo.lucro_centavos < 0 ? 'prejuízo' : 'lucro',
    valor_do_resultado: reais(resumo.lucro_centavos),
  };
  fatos.periodo = emAndamento ? 'parcial' : 'mês completo';

  // Gastos pessoais e o saldo (o que sobrou depois deles): só aparecem se houve gasto pessoal.
  if (resumo.saidas_por_tipo.pessoal > 0) {
    fatos.gastos_pessoais = reais(resumo.saidas_por_tipo.pessoal);
    fatos.saldo_do_mes = resumo.saldo_centavos < 0
      ? `negativo em ${reais(resumo.saldo_centavos)}`
      : reais(resumo.saldo_centavos);
  }

  // Maior gasto do comércio: a categoria com mais saídas e quanto ela representa das saídas do comércio.
  const categorias = Object.entries(resumo.saidas_por_categoria.trabalho);
  if (categorias.length) {
    const [nome, total] = categorias.reduce((maior, atual) => (atual[1] > maior[1] ? atual : maior));
    const porcentagem = Math.round((total * 100) / resumo.saidas_por_tipo.trabalho);
    permitidos.add(`${porcentagem}%`);
    fatos.maior_gasto = { categoria: nome, valor: reais(total), porcentagem_das_saidas: `${porcentagem}%` };
  }

  // Comparação com o mês anterior, só se ele tiver lançamentos.
  if (!emAndamento && resumoAnterior && temDados(resumoAnterior)) {
    const diferenca = resumo.lucro_centavos - resumoAnterior.lucro_centavos;
    reais(resumoAnterior.lucro_centavos);
    fatos.comparacao = {
      mes_anterior: mesParaBr(resumoAnterior.mes),
      resultado_anterior: textoResultado(resumoAnterior.lucro_centavos),
      este_mes_foi: diferenca > 0 ? 'melhor' : diferenca < 0 ? 'pior' : 'igual',
    };
  }

  return { fatos, permitidos };
}

// Confere o texto da IA. Devolve null se estiver tudo certo, ou o motivo da recusa.
function conferirTexto(texto, fatos, permitidos) {
  if (typeof texto !== 'string' || !texto.trim()) return 'texto vazio';
  if (texto.length > TAMANHO_MAXIMO_TEXTO) return 'texto grande demais';

  // Todo número com centavos ("1.234,56", com ou sem "R$") precisa ser um dos valores calculados.
  for (const [valor] of texto.matchAll(/\d{1,3}(?:\.\d{3})*,\d{2}/g)) {
    if (!permitidos.has(valor)) return `valor que não confere: ${valor}`;
  }
  for (const [porcentagem] of texto.matchAll(/\d+(?:,\d+)?\s?%/g)) {
    if (!permitidos.has(porcentagem.replace(/\s/g, ''))) return `porcentagem que não confere: ${porcentagem}`;
  }

  // Mês parcial tem que dizer que é parcial; mês completo não pode dizer.
  const falaParcial = /parcia|até agora/i.test(texto);
  if (fatos.periodo === 'parcial' && !falaParcial) return 'não diz que o mês ainda está em andamento';
  if (fatos.periodo === 'mês completo' && falaParcial) return 'diz que é parcial num mês completo';

  // Lucro e prejuízo não podem ser trocados (o valor é o mesmo, só muda o sentido).
  const falaPrejuizo = /preju[íi]zo/i.test(texto);
  if (fatos.resultado === 'prejuízo' && !falaPrejuizo) return 'não diz que foi prejuízo';
  if (fatos.resultado === 'lucro' && falaPrejuizo && !fatos.comparacao?.resultado_anterior.startsWith('prejuízo')) {
    return 'fala em prejuízo num mês de lucro';
  }
  return null;
}

// Texto montado só pelo código: sempre correto, menos natural. É a reserva quando a IA falha.
function textoPadrao(fatos, resumo) {
  if (!temDados(resumo)) return `Ainda não há lançamentos em ${fatos.mes}.`;

  const quando = fatos.periodo === 'parcial' ? `Em ${fatos.mes}, até agora,` : `Em ${fatos.mes}`;
  const frases = [`${quando} o comércio teve ${fatos.entrou} de receitas e ${fatos.saiu_com_o_comercio} de despesas: ${textoResultado(resumo.lucro_centavos)}.`];
  if (fatos.maior_gasto) {
    const { categoria, valor, porcentagem_das_saidas: porcentagem } = fatos.maior_gasto;
    frases.push(`O maior gasto foi ${categoria}, com ${valor} (${porcentagem} das despesas do comércio).`);
  }
  if (fatos.gastos_pessoais) {
    frases.push(`Os gastos pessoais foram ${fatos.gastos_pessoais}, e o saldo do mês ficou ${fatos.saldo_do_mes}.`);
  }
  if (fatos.comparacao) {
    const { mes_anterior: mes, resultado_anterior: anterior, este_mes_foi: situacao } = fatos.comparacao;
    frases.push(situacao === 'igual'
      ? `O resultado foi igual ao de ${mes} (${anterior}).`
      : `O resultado foi ${situacao} que o de ${mes}, que teve ${anterior}.`);
  }
  return frases.join(' ');
}

module.exports = { ESQUEMA_RESUMO, PROMPT_RESUMO, temDados, montarFatos, conferirTexto, textoPadrao };
