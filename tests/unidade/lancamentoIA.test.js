// A resposta da IA nunca é usada direto: passa pela normalização, que confere e calcula.

const { normalizarLancamento, montarPromptLancamento } = require('../../src/ia/lancamento');
const { proximaDataComDia } = require('../../src/utils/datas');

const HOJE = '2026-12-03';

// Resposta "vazia" da IA (todos os campos ""), para cada teste mudar só o que importa.
const resposta = (campos) => ({
  tipo: 'despesa', descricao: '', uso: '', categoria: '', estabelecimento: '', valor: '', forma_pagamento: '',
  cartao: '', quando_comprou: '', data_compra: '', vencimento_dia: '', vencimento_data: '', ...campos,
});

describe('normalizarLancamento', () => {
  it('monta a proposta de um boleto: valor em centavos e "dia 15" vira data (calculada pelo código)', () => {
    const { proposta, avisos } = normalizarLancamento(resposta({
      descricao: 'carne', categoria: 'Alimentos', estabelecimento: 'Frigorífico Exemplo',
      valor: '340', forma_pagamento: 'boleto', vencimento_dia: '15',
    }), HOJE);

    expect(proposta).toEqual({
      tipo: 'despesa', descricao: 'carne', estabelecimento: 'Frigorífico Exemplo',
      valor_centavos: 34000, forma_pagamento: 'boleto', cartao: null, data_compra: HOJE, vencimento: '2026-12-15',
      itens: [{ tipo: 'trabalho', categoria: 'Alimentos', valor_centavos: 34000 }],
    });
    expect(avisos).toEqual([]);
  });

  it('usa o tipo (trabalho ou pessoal) que a IA disse', () => {
    const { proposta, avisos } = normalizarLancamento(resposta({
      descricao: 'gasolina', uso: 'pessoal', categoria: 'Transporte e combustível', estabelecimento: 'Posto Exemplo',
      valor: '150', forma_pagamento: 'debito',
    }), HOJE);

    expect(proposta.itens).toEqual([{ tipo: 'pessoal', categoria: 'Transporte e combustível', valor_centavos: 15000 }]);
    expect(proposta.forma_pagamento).toBe('debito');
    expect(avisos).toEqual([]);
  });

  it('a categoria decide o tipo quando só existe num deles (a IA marcou gasolina como trabalho)', () => {
    const { proposta, avisos } = normalizarLancamento(resposta({
      descricao: 'gasolina', uso: 'trabalho', categoria: 'Transporte e combustível', estabelecimento: 'Posto',
      valor: '150', forma_pagamento: 'debito',
    }), HOJE);

    expect(proposta.itens[0]).toEqual({ tipo: 'pessoal', categoria: 'Transporte e combustível', valor_centavos: 15000 });
    expect(avisos).toEqual([]);
  });

  it('em "Outros", vale o tipo que a IA disse', () => {
    const { proposta } = normalizarLancamento(resposta({ uso: 'pessoal', categoria: 'Outros', valor: '50' }), HOJE);
    expect(proposta.itens[0]).toEqual({ tipo: 'pessoal', categoria: 'Outros', valor_centavos: 5000 });
  });

  it('descarta categoria inventada, mas mantém o tipo dito', () => {
    const { proposta, avisos } = normalizarLancamento(resposta({ uso: 'pessoal', categoria: 'Roupas', valor: '50' }), HOJE);

    expect(proposta.itens[0]).toEqual({ tipo: 'pessoal', categoria: null, valor_centavos: 5000 });
    expect(avisos).toContain('Escolha a categoria');
  });

  it('"Outros" existe nos dois tipos: sem o tipo, pede para a pessoa dizer', () => {
    const { proposta, avisos } = normalizarLancamento(resposta({ categoria: 'Outros', valor: '50' }), HOJE);

    expect(proposta.itens[0]).toMatchObject({ tipo: null, categoria: null });
    expect(avisos).toEqual(expect.arrayContaining(['Diga se é do comércio ou pessoal', 'Escolha a categoria']));
  });

  it('calcula "ontem" e converte "89,90" sem ponto flutuante', () => {
    const { proposta } = normalizarLancamento(resposta({
      descricao: 'copos', categoria: 'Descartáveis', estabelecimento: 'Atacado Exemplo',
      valor: '89,90', forma_pagamento: 'credito', cartao: 'Cartão Atacado', quando_comprou: 'ontem',
    }), HOJE);

    expect(proposta).toMatchObject({ valor_centavos: 8990, data_compra: '2026-12-02', cartao: 'Cartão Atacado' });
  });

  it('descarta o que a IA inventou: categoria fora da lista, forma de pagamento estranha e valor inválido', () => {
    const { proposta, avisos } = normalizarLancamento(resposta({
      descricao: 'carne', categoria: 'Carnes', estabelecimento: 'Mercado', valor: 'trezentos', forma_pagamento: 'fiado',
    }), HOJE);

    expect(proposta).toMatchObject({ forma_pagamento: null, valor_centavos: null, itens: [{ categoria: null }] });
    expect(avisos).toEqual(expect.arrayContaining(['Informe o valor', 'Escolha a categoria', 'Escolha como pagou']));
  });

  it('recusa data de compra no futuro (avisa e usa hoje)', () => {
    const { proposta, avisos } = normalizarLancamento(resposta({ quando_comprou: 'data', data_compra: '2027-01-10' }), HOJE);

    expect(proposta.data_compra).toBe(HOJE);
    expect(avisos).toContain('Confira a data da compra');
  });

  it('avisa quando o boleto não tem vencimento e ignora cartão em compra que não é no crédito', () => {
    const { proposta, avisos } = normalizarLancamento(resposta({ forma_pagamento: 'boleto', cartao: 'Cartão 1' }), HOJE);

    expect(proposta.cartao).toBeNull();
    expect(avisos).toContain('Escolha o vencimento do boleto');
  });

  it.each(['cartão', 'Cartão de crédito', ' credito '])('não aceita "%s" como nome do cartão (não diz qual é)', (generico) => {
    const { proposta, avisos } = normalizarLancamento(resposta({ forma_pagamento: 'credito', cartao: generico }), HOJE);

    expect(proposta.cartao).toBeNull();
    expect(avisos).toContain('Diga qual cartão');
  });

  it('monta a proposta de uma fatura', () => {
    const { proposta, avisos } = normalizarLancamento(resposta({
      tipo: 'fatura', cartao: 'Cartão Exemplo', valor: '1.250,00', vencimento_data: '2026-12-10',
    }), HOJE);

    expect(proposta).toEqual({ tipo: 'fatura', cartao: 'Cartão Exemplo', valor_centavos: 125000, vencimento: '2026-12-10' });
    expect(avisos).toEqual([]);
  });

  it('só aceita fatura se a frase falar em "fatura" (boleto não é fatura)', () => {
    const daIA = resposta({ tipo: 'fatura', valor: '210', forma_pagamento: 'boleto', vencimento_dia: '10' });

    expect(normalizarLancamento(daIA, HOJE, 'conta de luz de casa 210, boleto pra dia 10').proposta.tipo).toBe('despesa');
    expect(normalizarLancamento(daIA, HOJE, 'fatura do cartão 210 vence dia 10').proposta.tipo).toBe('fatura');
  });

  it('aguenta resposta quebrada da IA sem lançar erro', () => {
    expect(() => normalizarLancamento(null, HOJE)).not.toThrow();
    expect(normalizarLancamento({ valor: 340, quando_comprou: 'toString' }, HOJE).proposta.data_compra).toBe(HOJE);
  });
});

describe('proximaDataComDia', () => {
  it.each([
    [15, '2026-12-03', '2026-12-15'], // ainda vai chegar neste mês
    [3, '2026-12-03', '2026-12-03'], // é hoje
    [2, '2026-12-03', '2027-01-02'], // já passou: mês seguinte (e virada de ano)
    [31, '2027-02-10', '2027-02-28'], // fevereiro não tem 31: último dia do mês
  ])('dia %i a partir de %s -> %s', (dia, hoje, esperado) => {
    expect(proximaDataComDia(dia, hoje)).toBe(esperado);
  });
});

it('o prompt leva a data de hoje e os nomes já usados', () => {
  const prompt = montarPromptLancamento({ dataHoje: HOJE, estabelecimentos: ['Mercado Exemplo'], cartoes: ['Cartão Atacado'] });

  expect(prompt).toContain('quinta-feira, 2026-12-03');
  expect(prompt).toContain('Mercado Exemplo');
  expect(prompt).toContain('Cartão Atacado');
});
