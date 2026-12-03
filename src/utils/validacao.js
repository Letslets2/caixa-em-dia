// validacao.js: pequenas regras de validação usadas por mais de um serviço.

const TAMANHO_MAXIMO_TEXTO = 200;

// Texto obrigatório: precisa ser texto, não pode ser vazio nem só espaços.
function textoPreenchido(valor) {
  return typeof valor === 'string' && valor.trim() !== '';
}

// Confere um campo de texto obrigatório e devolve o problema (ou null se estiver certo).
function problemaNoTexto(nome, valor) {
  if (!textoPreenchido(valor)) return `${nome} é obrigatório`;
  if (valor.trim().length > TAMANHO_MAXIMO_TEXTO) {
    return `${nome} deve ter no máximo ${TAMANHO_MAXIMO_TEXTO} caracteres`;
  }
  return null;
}

// Filtro de status usado nas listagens: só aceita "pendente", "paga" ou nada.
function ehStatusValido(status) {
  return status === undefined || status === 'pendente' || status === 'paga';
}

module.exports = { textoPreenchido, problemaNoTexto, ehStatusValido };
