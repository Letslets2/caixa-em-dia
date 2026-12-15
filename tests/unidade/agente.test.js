// Agente de IA: o laço (ferramenta -> resultado -> resposta), os limites e as conferências.
// Usa um provedor falso (respostas em sequência) e ferramentas falsas: nada de IA nem banco de verdade.

const { executarAgente, conferirResposta, lugarFoiCitado, categoriaFoiCitada, MAXIMO_FERRAMENTAS } = require('../../src/ia/agente');
const { criarProvedorFalso } = require('../provedorFalso');
const { ErroDeValidacao } = require('../../src/erros');

const HOJE = '2026-12-04';
const passo = (campos) => ({ acao: 'usar_ferramenta', ferramenta: '', mes: '', categoria: '', estabelecimento: '', resposta: '', ...campos });
const responder = (resposta) => passo({ acao: 'responder', resposta });

// Ferramentas falsas que guardam o que receberam.
function criarFerramentasFalsas() {
  const recebidos = [];
  const ferramenta = (dados, valores) => async (argumentos) => {
    recebidos.push(argumentos);
    return { dados, permitidos: new Set(valores) };
  };
  return {
    recebidos,
    buscar_despesas: ferramenta({ total: 'R$ 4.520,00', quantidade: 2 }, ['4.520,00']),
    resumo_do_mes: ferramenta({ valor_do_resultado: 'R$ 6.250,00' }, ['6.250,00']),
    contas_a_pagar: ferramenta({ total_a_pagar: 'R$ 0,00' }, ['0,00']),
  };
}

const rodar = (respostas, pergunta = 'quanto gastei com bebida em novembro?', ferramentas = criarFerramentasFalsas()) => {
  const provedor = criarProvedorFalso({ respostas });
  return executarAgente({ provedor, ferramentas, pergunta, dataHoje: HOJE }).then((r) => ({ ...r, provedor, ferramentas }));
};

describe('executarAgente', () => {
  it('usa a ferramenta, devolve o resultado para a IA e aprova a resposta conferida', async () => {
    const { situacao, resposta, passos, provedor, ferramentas, metricas } = await rodar([
      passo({ ferramenta: 'buscar_despesas', mes: '2026-11', categoria: 'Bebidas' }),
      responder('Você gastou R$ 4.520,00 com bebidas em novembro.'),
    ]);

    expect(situacao).toBe('aprovada');
    expect(resposta).toBe('Você gastou R$ 4.520,00 com bebidas em novembro.');
    expect(ferramentas.recebidos).toEqual([{ mes: '2026-11', categoria: 'Bebidas', estabelecimento: '' }]);
    expect(passos).toEqual([expect.objectContaining({ ferramenta: 'buscar_despesas' })]);
    expect(metricas.chamadas_ia).toBe(2);
    // No segundo passo, a IA recebeu o resultado da ferramenta na conversa.
    expect(provedor.chamadas[1].mensagens.at(-1).content).toContain('Resultado de buscar_despesas: {"total":"R$ 4.520,00"');
  });

  it('recusa a resposta com um valor que não veio de nenhuma ferramenta', async () => {
    const { situacao, motivo, resposta } = await rodar([
      passo({ ferramenta: 'buscar_despesas', mes: '2026-11', categoria: 'Bebidas' }),
      responder('Você gastou R$ 4.250,00 com bebidas.'),
    ]);

    expect(situacao).toBe('recusada');
    expect(motivo).toBe('valor que não veio das ferramentas: 4.250,00');
    expect(resposta).toMatch(/Não consegui conferir/);
  });

  it('recusa números respondidos "de cabeça", sem usar ferramenta', async () => {
    const { situacao } = await rodar([responder('Você gastou R$ 100,00.')]);
    expect(situacao).toBe('recusada');
  });

  it('aceita resposta sem números e sem ferramenta (pergunta fora do assunto)', async () => {
    const { situacao, passos } = await rodar([responder('Eu só ajudo com as finanças do comércio.')], 'qual a capital da França?');

    expect(situacao).toBe('aprovada');
    expect(passos).toEqual([]);
  });

  it('descarta filtros que a pergunta não pediu (a IA às vezes inventa um)', async () => {
    const { ferramentas, passos } = await rodar([
      passo({ ferramenta: 'buscar_despesas', mes: '2026-11', categoria: 'Alimentos', estabelecimento: 'bar do dono' }),
      responder('Você gastou R$ 4.520,00.'),
    ], 'quanto gastei em novembro?');

    expect(ferramentas.recebidos[0]).toEqual({ mes: '2026-11', categoria: '', estabelecimento: '' });
    expect(passos[0].filtros_descartados).toEqual(['Alimentos', 'bar do dono']);
  });

  it('devolve o erro de parâmetro para a IA corrigir, e continua', async () => {
    const ferramentas = criarFerramentasFalsas();
    const original = ferramentas.buscar_despesas;
    let primeira = true;
    ferramentas.buscar_despesas = async (argumentos) => {
      if (primeira) { primeira = false; throw new ErroDeValidacao(['mes inválido: "novembro" (use AAAA-MM)']); }
      return original(argumentos);
    };

    const { situacao, passos, provedor } = await rodar([
      passo({ ferramenta: 'buscar_despesas', mes: 'novembro', categoria: 'Bebidas' }),
      passo({ ferramenta: 'buscar_despesas', mes: '2026-11', categoria: 'Bebidas' }),
      responder('Você gastou R$ 4.520,00 com bebidas.'),
    ], undefined, ferramentas);

    expect(situacao).toBe('aprovada');
    expect(passos[0].erro).toBe('mes inválido: "novembro" (use AAAA-MM)');
    expect(provedor.chamadas[1].mensagens.at(-1).content).toMatch(/^Erro ao usar buscar_despesas: mes inválido/);
  });

  it('no mês em andamento, garante que a resposta diga que os números são parciais', async () => {
    const ferramentas = criarFerramentasFalsas();
    ferramentas.resumo_do_mes = async () => ({ dados: { mes_em_andamento: true, valor_do_resultado: 'R$ 421,50' }, permitidos: new Set(['421,50']) });

    const semAviso = await rodar([passo({ ferramenta: 'resumo_do_mes', mes: '2026-12' }), responder('Você teve lucro de R$ 421,50.')], 'lucro?', ferramentas);
    const comAviso = await rodar([passo({ ferramenta: 'resumo_do_mes', mes: '2026-12' }), responder('Até agora, você tem lucro de R$ 421,50.')], 'lucro?', ferramentas);

    expect(semAviso.resposta).toBe('Você teve lucro de R$ 421,50. (Números até hoje: o mês ainda não acabou.)');
    expect(comAviso.resposta).toBe('Até agora, você tem lucro de R$ 421,50.');
  });

  it('não executa de novo uma consulta repetida', async () => {
    const consulta = passo({ ferramenta: 'resumo_do_mes', mes: '2026-12' });
    const { ferramentas, passos } = await rodar([consulta, consulta, responder('Lucro de R$ 6.250,00.')], 'estou tendo lucro?');

    expect(ferramentas.recebidos).toHaveLength(1);
    expect(passos[1].erro).toBe('consulta repetida');
  });

  it(`para depois de ${MAXIMO_FERRAMENTAS} consultas (evita laço infinito)`, async () => {
    const meses = ['2026-09', '2026-10', '2026-11', '2026-12'];
    const { situacao, passos, metricas, provedor } = await rodar(meses.map((mes) => passo({ ferramenta: 'resumo_do_mes', mes })), 'e o lucro?');

    expect(situacao).toBe('limite_de_passos');
    expect(passos).toHaveLength(MAXIMO_FERRAMENTAS);
    expect(metricas.chamadas_ia).toBe(MAXIMO_FERRAMENTAS + 1);
    // Na última consulta, a IA foi avisada para responder.
    expect(provedor.chamadas[MAXIMO_FERRAMENTAS].mensagens.at(-1).content).toMatch(/Limite de consultas atingido/);
  });

  it('deixa passar um erro inesperado da ferramenta (não é culpa da IA)', async () => {
    const ferramentas = criarFerramentasFalsas();
    ferramentas.resumo_do_mes = async () => { throw new Error('banco fora do ar'); };

    await expect(rodar([passo({ ferramenta: 'resumo_do_mes', mes: '2026-12' })], 'lucro?', ferramentas)).rejects.toThrow('banco fora do ar');
  });
});

describe('conferirResposta', () => {
  const permitidos = new Set(['4.520,00', '0,00']);

  it.each([
    ['Você gastou R$ 4.520,00.', null],
    ['Nada a pagar: R$ 0,00.', null],
    ['Sem compras nesse mês.', null],
    ['Você gastou 4.520,01.', 'valor que não veio das ferramentas: 4.520,01'],
    ['Bebidas foram 40% do total.', 'porcentagem calculada pela IA: 40%'],
    ['   ', 'resposta vazia'],
    [undefined, 'resposta vazia'],
  ])('"%s" -> %s', (texto, esperado) => {
    expect(conferirResposta(texto, permitidos)).toBe(esperado);
  });
});

describe('filtros citados na pergunta', () => {
  it.each([
    ['Bebidas', 'quanto gastei com cerveja?', true],
    ['Gás', 'quanto paguei de botijão?', true],
    ['Descartáveis', 'gasto com copos e guardanapos', true],
    ['Alimentos', 'comprei mais no atacado ou no mercado?', false],
    ['Gás', 'quanto gastei de gás?', true],
    ['Gás', 'quanto gastei de gasolina?', false], // "gasolina" não é o gás do comércio
    ['Transporte e combustível', 'quanto gastei de gasolina?', true],
    ['Taxas e impostos (MEI)', 'quanto paguei de MEI?', true],
    ['Taxas e impostos (MEI)', 'gastei mais no meio do mês?', false], // "meio" não é MEI
    ['Taxas e impostos (MEI)', 'quanto paguei de taxa da maquininha?', false], // taxa da máquina não é imposto
    ['Taxas e impostos (MEI)', 'quanto paguei de imposto?', true],
    ['Moradia', 'quanto foi o condomínio?', true],
    ['Pets', 'quanto gastei com ração?', true],
  ])('categoria %s em "%s" -> %s', (categoria, pergunta, esperado) => {
    expect(categoriaFoiCitada(categoria, pergunta)).toBe(esperado);
  });

  it.each([
    ['Hortifrúti Exemplo', 'quanto gastei no hortifruti?', true],
    ['Atacado', 'compras no ATACADO', true],
    ['bar do dono', 'quanto gastei em novembro?', false],
  ])('lugar %s em "%s" -> %s', (lugar, pergunta, esperado) => {
    expect(lugarFoiCitado(lugar, pergunta)).toBe(esperado);
  });
});
