// fechamentosServico.js: regras do fechamento de caixa do dia (as receitas: débito, crédito, Pix e dinheiro).

const { ErroDeValidacao } = require('../erros');
const { hoje, ehDataValida, mesAtual, ehMesValido } = require('../utils/datas');

const CAMPOS_VALORES = ['debito_centavos', 'credito_centavos', 'pix_centavos', 'dinheiro_centavos'];

// Confere a data e os quatro valores. Zero é permitido (ex.: dia sem nenhum Pix).
function validarFechamento(data, valores) {
  const erros = [];

  if (!ehDataValida(data)) {
    erros.push('data deve ser uma data válida no formato AAAA-MM-DD');
  } else if (data > hoje()) {
    erros.push('data não pode ser no futuro');
  }

  for (const campo of CAMPOS_VALORES) {
    if (!Number.isInteger(valores[campo]) || valores[campo] < 0) {
      erros.push(`${campo} deve ser um número inteiro maior ou igual a zero`);
    }
  }

  return erros;
}

function criarFechamentosServico(repositorio) {
  // Registra ou corrige o caixa do dia. Devolve também se foi criado agora
  // (a rota usa isso para responder 201 Created ou 200 OK).
  async function salvar(data, valores) {
    const erros = validarFechamento(data, valores);
    if (erros.length > 0) {
      throw new ErroDeValidacao(erros);
    }

    const existia = await repositorio.buscarPorData(data);
    const fechamento = await repositorio.salvar({
      data,
      debito_centavos: valores.debito_centavos,
      credito_centavos: valores.credito_centavos,
      pix_centavos: valores.pix_centavos,
      dinheiro_centavos: valores.dinheiro_centavos,
    });
    return { fechamento, criado: !existia };
  }

  async function listarDoMes(mes = mesAtual()) {
    if (!ehMesValido(mes)) {
      throw new ErroDeValidacao(['mes deve estar no formato AAAA-MM']);
    }
    return repositorio.listarDoMes(mes);
  }

  return { salvar, listarDoMes };
}

module.exports = { criarFechamentosServico, validarFechamento };
