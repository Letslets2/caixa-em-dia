// arquivos.js: arquivos enviados pela tela. Chegam no JSON como { nome, conteudo_base64 }.

// Devolve { nome, bytes } ou { erro }. "posicao" só serve para dar nome a um arquivo sem nome.
function lerArquivoEnviado(arquivo, posicao, tamanhoMaximo) {
  const nome = typeof arquivo?.nome === 'string' && arquivo.nome.trim()
    ? arquivo.nome.trim().slice(0, 200)
    : `arquivo ${posicao}`;
  if (typeof arquivo?.conteudo_base64 !== 'string' || arquivo.conteudo_base64 === '') {
    return { erro: `${nome}: conteúdo vazio` };
  }
  const bytes = Buffer.from(arquivo.conteudo_base64, 'base64');
  if (bytes.length > tamanhoMaximo) {
    return { erro: `${nome}: arquivo maior que ${Math.round(tamanhoMaximo / (1024 * 1024))} MB` };
  }
  return { nome, bytes };
}

module.exports = { lerArquivoEnviado };
