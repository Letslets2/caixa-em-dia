// classificarItens.js: sugere trabalho/pessoal e a categoria de cada produto da nota.
//
// Do mais confiável para o menos:
//   1. memória: o produto já foi classificado antes (pelo código de barras ou pela descrição);
//   2. regra pelo NCM: o código fiscal do produto diz o tipo de mercadoria (2202 = bebida...);
//   3. sem sugestão: fica para a pessoa (ou para a IA) escolher.
// As regras sugerem sempre "trabalho" (quase tudo do mercado é para o comércio). O que for da
// casa a pessoa muda na revisão, e a memória guarda a escolha para a próxima nota.

// Prefixos do NCM -> categoria do comércio. Os mais específicos vêm primeiro.
// 3401 (sabões) fica de fora de propósito: inclui sabonete, que costuma ser da casa.
const REGRAS_NCM = [
  { categoria: 'Bebidas', prefixos: ['2201', '2202', '2203', '2204', '2205', '2206', '2208', '2009'] },
  { categoria: 'Limpeza', prefixos: ['3402', '3405', '3808', '2828'] },
  { categoria: 'Descartáveis', prefixos: ['4818', '4819', '4823', '3923', '3924', '7607'] },
  { categoria: 'Gás', prefixos: ['2711'] },
];

function categoriaPeloNcm(ncm) {
  if (!/^\d{8}$/.test(ncm ?? '')) return null;
  const regra = REGRAS_NCM.find((r) => r.prefixos.some((prefixo) => ncm.startsWith(prefixo)));
  if (regra) return regra.categoria;
  // Capítulos 02 a 21 da tabela NCM: carnes, leite, verduras, grãos, farinhas, conservas...
  const capitulo = Number(ncm.slice(0, 2));
  return capitulo >= 2 && capitulo <= 21 ? 'Alimentos' : null;
}

// Chave da memória: o código de barras identifica o produto em qualquer mercado; sem ele
// (produtos pesados, como carne e verdura), vale a descrição, sem acento e sem espaços a mais.
function chaveDaMemoria(item) {
  if (item.ean) return `ean:${item.ean}`;
  const descricao = item.descricao.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  return `desc:${descricao}`;
}

// itens: os produtos da nota. memoria: Map chave -> { tipo, categoria }.
// Devolve cada item com tipo, categoria e origem ('memoria', 'ncm' ou null).
function classificarItens(itens, memoria) {
  return itens.map((item) => {
    const lembrado = memoria.get(chaveDaMemoria(item));
    if (lembrado) return { ...item, tipo: lembrado.tipo, categoria: lembrado.categoria, origem: 'memoria' };

    const categoria = categoriaPeloNcm(item.ncm);
    if (categoria) return { ...item, tipo: 'trabalho', categoria, origem: 'ncm' };

    return { ...item, tipo: null, categoria: null, origem: null };
  });
}

module.exports = { classificarItens, categoriaPeloNcm, chaveDaMemoria };
