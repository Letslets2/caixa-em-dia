// vendasServico.js: importação dos relatórios de vendas das maquininhas (Stone e Getnet).
//
// O fluxo tem duas etapas, e o servidor não guarda nada entre elas:
//   1. prévia:   lê os arquivos e mostra o que seria importado (e o que seria substituído);
//   2. importar: lê os mesmos arquivos de novo e grava.
// Assim nada entra no banco sem a pessoa conferir antes.

const { ErroDeValidacao } = require('../erros');
const { mesAtual, ehMesValido } = require('../utils/datas');
const { lerRelatorioDeVendas } = require('../importacao/vendasMaquininhas');

const MAXIMO_DE_ARQUIVOS = 10;
const TAMANHO_MAXIMO = 2 * 1024 * 1024; // 2 MB por arquivo (um mês de vendas tem uns 80 KB)

// arquivos: [{ nome, conteudo_base64 }], como a tela envia. Devolve os bytes de cada um.
function validarArquivos(arquivos) {
  if (!Array.isArray(arquivos) || arquivos.length === 0) {
    throw new ErroDeValidacao(['envie pelo menos um arquivo']);
  }
  if (arquivos.length > MAXIMO_DE_ARQUIVOS) {
    throw new ErroDeValidacao([`envie no máximo ${MAXIMO_DE_ARQUIVOS} arquivos de uma vez`]);
  }

  const erros = [];
  const lidos = arquivos.map((arquivo, i) => {
    const nome = typeof arquivo?.nome === 'string' && arquivo.nome.trim() ? arquivo.nome.trim().slice(0, 200) : `arquivo ${i + 1}`;
    if (typeof arquivo?.conteudo_base64 !== 'string' || arquivo.conteudo_base64 === '') {
      erros.push(`${nome}: conteúdo vazio`);
      return null;
    }
    const bytes = Buffer.from(arquivo.conteudo_base64, 'base64');
    if (bytes.length > TAMANHO_MAXIMO) erros.push(`${nome}: arquivo maior que 2 MB`);
    return { nome, bytes };
  });
  if (erros.length > 0) throw new ErroDeValidacao(erros);
  return lidos;
}

// Soma as formas de uma lista de dias: { debito, credito, pix, voucher }.
function totaisPorForma(dias) {
  const totais = {};
  for (const d of dias) totais[d.forma] = (totais[d.forma] ?? 0) + d.bruto_centavos;
  return totais;
}

function criarVendasServico(repositorio) {
  // Lê todos os arquivos. Se algum tiver problema, junta as mensagens e não importa nenhum.
  function lerTodos(arquivos) {
    const erros = [];
    const relatorios = [];
    for (const { nome, bytes } of validarArquivos(arquivos)) {
      try {
        relatorios.push(lerRelatorioDeVendas(nome, bytes));
      } catch (erro) {
        if (!(erro instanceof ErroDeValidacao)) throw erro;
        erros.push(...erro.detalhes);
      }
    }
    if (erros.length > 0) throw new ErroDeValidacao(erros);
    return relatorios;
  }

  // Resumo de cada relatório, para a tela mostrar antes e depois de importar.
  async function resumir(relatorio) {
    const { arquivo, relatorio: tipo, maquina, formas, periodo, vendas, ignoradas, dias } = relatorio;
    const substitui = periodo
      ? await repositorio.somarNoPeriodo({ maquina, formas, periodo })
      : { dias: 0, bruto_centavos: 0 };
    return {
      arquivo,
      relatorio: tipo,
      maquina,
      periodo,
      vendas,
      ignoradas,
      totais_centavos: totaisPorForma(dias),
      bruto_centavos: dias.reduce((soma, d) => soma + d.bruto_centavos, 0),
      taxa_centavos: dias.reduce((soma, d) => soma + d.taxa_centavos, 0),
      // O que já estava importado nesse período (será trocado pelo novo).
      ja_importado_centavos: substitui.bruto_centavos,
      dias,
    };
  }

  async function previa(arquivos) {
    const relatorios = lerTodos(arquivos);
    return { relatorios: await Promise.all(relatorios.map(resumir)) };
  }

  async function importar(arquivos) {
    const relatorios = lerTodos(arquivos);
    const resumos = [];
    for (const relatorio of relatorios) {
      resumos.push(await resumir(relatorio)); // antes de gravar, para dizer o que foi trocado
      if (relatorio.periodo) await repositorio.substituir(relatorio);
    }
    return { relatorios: resumos };
  }

  async function listarDoMes(mes = mesAtual()) {
    if (!ehMesValido(mes)) {
      throw new ErroDeValidacao(['mes deve estar no formato AAAA-MM']);
    }
    return repositorio.listarDoMes(mes);
  }

  return { previa, importar, listarDoMes };
}

module.exports = { criarVendasServico, MAXIMO_DE_ARQUIVOS };
