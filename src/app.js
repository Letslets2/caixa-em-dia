// app.js: monta a API, ligando as camadas: repositório -> serviço -> rotas.
// Não liga o servidor; isso fica no server.js. Assim os testes usam o app sem abrir uma porta.
//
// criarApp recebe o banco de fora (injeção de dependência):
// o server.js passa o banco real e os testes passam um banco em memória (ou um banco falso).

const path = require('path');
const express = require('express');
const { criarDespesasRepositorio } = require('./repositorios/despesasRepositorio');
const { criarDespesasServico } = require('./servicos/despesasServico');
const { criarRotasDespesas } = require('./rotas/despesas');
const { criarFechamentosRepositorio } = require('./repositorios/fechamentosRepositorio');
const { criarFechamentosServico } = require('./servicos/fechamentosServico');
const { criarRotasFechamentos } = require('./rotas/fechamentos');
const { criarVendasRepositorio } = require('./repositorios/vendasRepositorio');
const { criarVendasServico } = require('./servicos/vendasServico');
const { criarRotasVendas } = require('./rotas/vendas');
const { criarMemoriaRepositorio } = require('./repositorios/memoriaRepositorio');
const { criarNotasServico } = require('./servicos/notasServico');
const { criarRotasNotas } = require('./rotas/notas');
const { criarResumoServico } = require('./servicos/resumoServico');
const { criarRotasResumo } = require('./rotas/resumo');
const { criarFaturasRepositorio } = require('./repositorios/faturasRepositorio');
const { criarFaturasServico } = require('./servicos/faturasServico');
const { criarRotasFaturas } = require('./rotas/faturas');
const { criarContasAPagarRepositorio } = require('./repositorios/contasAPagarRepositorio');
const { criarContasAPagarServico } = require('./servicos/contasAPagarServico');
const { criarRotasContasAPagar } = require('./rotas/contasAPagar');
const { criarContasFixasRepositorio } = require('./repositorios/contasFixasRepositorio');
const { criarContasFixasServico } = require('./servicos/contasFixasServico');
const { criarRotasContasFixas } = require('./rotas/contasFixas');
const { criarExtratoRepositorio } = require('./repositorios/extratoRepositorio');
const { criarExtratoServico } = require('./servicos/extratoServico');
const { criarRotasExtrato } = require('./rotas/extrato');
const { criarFaturaImportacaoRepositorio } = require('./repositorios/faturaImportacaoRepositorio');
const { criarFaturaImportacaoServico } = require('./servicos/faturaImportacaoServico');
const { criarRotasImportarFatura } = require('./rotas/importarFatura');
const { extrairTextosDoPdf } = require('./importacao/pdf');
const { criarAutenticacaoServico } = require('./servicos/autenticacaoServico');
const { criarRotasLogin } = require('./rotas/login');
const { criarExigirLogin } = require('./middlewares/exigirLogin');
const { criarIAServico } = require('./servicos/iaServico');
const { criarRotasIA } = require('./rotas/ia');
const { criarRegistrosIARepositorio } = require('./repositorios/registrosIARepositorio');
const { ErroDaAplicacao } = require('./erros');

// autenticacao: { senhaHash, segredo }, vindos do .env (no server.js) ou dos testes.
// ia: o provedor de IA (Ollama no server.js, um falso nos testes). Opcional: sem ele, o resto funciona.
// lerPdf: quem tira os textos do PDF (os testes trocam por uma versão sem PDF de verdade).
function criarApp({ db, autenticacao = {}, ia = null, lerPdf = null }) {
  // Se faltar configuração, isto lança um erro e o app nem é criado (falha cedo).
  const autenticacaoServico = criarAutenticacaoServico(autenticacao);

  const app = express();

  // Cabeçalhos de segurança em todas as respostas.
  // A Content-Security-Policy diz ao navegador para só executar scripts e estilos
  // vindos do próprio servidor: mesmo que alguém conseguisse injetar um <script> na página,
  // ele não rodaria (proteção contra XSS, que poderia roubar o token de login).
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; "
        + "img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff', // não "adivinha" o tipo do arquivo
      'Referrer-Policy': 'no-referrer',
    });
    next();
  });

  // A tela (HTML, CSS e JS da pasta public/) é aberta: a página de login precisa carregar
  // sem token. Os DADOS continuam protegidos, porque a tela busca tudo pela API com o token.
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // Permite que a API entenda requisições com corpo em JSON (ex.: ao cadastrar uma despesa).
  // Limite padrão de 100 KB. As importações de arquivos têm um limite maior, aplicado só
  // nas rotas delas e depois do login (veja rotas/vendas.js e rotas/notas.js).
  const jsonPadrao = express.json();
  const ROTAS_DE_ARQUIVO = ['/vendas-maquininhas', '/notas', '/extrato', '/importar-fatura'];
  app.use((req, res, next) => (
    ROTAS_DE_ARQUIVO.some((rota) => req.path.startsWith(rota)) ? next() : jsonPadrao(req, res, next)
  ));

  // Rota de saúde: responde se a API está no ar.
  // Sistemas de monitoramento chamam essa rota de tempos em tempos.
  app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // Login: aberto, porque é por ele que se consegue o token.
  app.use('/login', criarRotasLogin(autenticacaoServico));

  // A partir daqui, TUDO exige login. O Express executa os middlewares na ordem
  // em que foram registrados, então /health e /login (acima) continuam abertos.
  app.use(criarExigirLogin(autenticacaoServico));

  // Liga as camadas de cada parte: o repositório fala com o banco,
  // o serviço aplica as regras e as rotas cuidam do HTTP.
  const despesasRepositorio = criarDespesasRepositorio(db);
  const fechamentosRepositorio = criarFechamentosRepositorio(db);
  const faturasRepositorio = criarFaturasRepositorio(db);
  const vendasRepositorio = criarVendasRepositorio(db);

  const despesasServico = criarDespesasServico(despesasRepositorio);
  app.use('/despesas', criarRotasDespesas(despesasServico));
  app.use('/notas', criarRotasNotas(criarNotasServico({
    despesasServico, despesasRepositorio, memoriaRepositorio: criarMemoriaRepositorio(db),
  })));
  app.use('/fechamentos', criarRotasFechamentos(criarFechamentosServico(fechamentosRepositorio)));
  app.use('/vendas-maquininhas', criarRotasVendas(criarVendasServico(vendasRepositorio)));
  const resumoServico = criarResumoServico({ despesasRepositorio, fechamentosRepositorio, vendasRepositorio });

  app.use('/resumo', criarRotasResumo(resumoServico));
  const faturasServico = criarFaturasServico(faturasRepositorio);
  app.use('/faturas', criarRotasFaturas(faturasServico));
  const contasFixasServico = criarContasFixasServico({
    repositorio: criarContasFixasRepositorio(db), despesasServico, faturasServico,
  });
  app.use('/contas-fixas', criarRotasContasFixas(contasFixasServico));
  const contasAPagarServico = criarContasAPagarServico(criarContasAPagarRepositorio(db), contasFixasServico.gerar);
  app.use('/contas-a-pagar', criarRotasContasAPagar(contasAPagarServico));
  const extratoRepositorio = criarExtratoRepositorio(db);
  app.use('/extrato', criarRotasExtrato(criarExtratoServico({
    repositorio: extratoRepositorio, contasAPagarServico, despesasServico, faturasServico, contasFixasServico,
  })));
  // A memória de categorias do extrato vale também para as compras do cartão (mesmo estabelecimento).
  app.use('/importar-fatura', criarRotasImportarFatura(criarFaturaImportacaoServico({
    repositorio: criarFaturaImportacaoRepositorio(db),
    memoria: {
      buscar: extratoRepositorio.buscarMemoria,
      lembrar: (lista) => extratoRepositorio.registrar({ lancamentos: [], lembrar: lista, esquecer: [] }),
    },
    despesasServico, faturasServico, contasFixasServico, lerPdf: lerPdf ?? extrairTextosDoPdf,
  })));
  app.use('/ia', criarRotasIA(criarIAServico({
    provedor: ia,
    despesasRepositorio,
    faturasRepositorio,
    resumoServico,
    contasAPagarServico,
    registrosRepositorio: criarRegistrosIARepositorio(db),
  })));

  // Qualquer rota que não foi definida acima cai aqui: 404 (não encontrado).
  app.use((req, res) => {
    res.status(404).json({ erro: 'Rota não encontrada' });
  });

  // Tratador central de erros: todo erro lançado nas rotas ou no serviço chega aqui.
  // O Express reconhece este middleware por ter 4 parâmetros (erro, req, res, next).
  // eslint-disable-next-line no-unused-vars
  app.use((erro, req, res, next) => {
    // Erros conhecidos do sistema (validação 400, não encontrado 404, conflito 409).
    if (erro instanceof ErroDaAplicacao) {
      const corpo = { erro: erro.message };
      if (erro.detalhes) corpo.detalhes = erro.detalhes;
      return res.status(erro.status).json(corpo);
    }

    // JSON mal formado no corpo da requisição (ex.: falta uma aspa).
    if (erro.type === 'entity.parse.failed') {
      return res.status(400).json({ erro: 'JSON inválido no corpo da requisição' });
    }

    // Corpo maior que o limite (ex.: arquivos grandes demais na importação).
    if (erro.type === 'entity.too.large') {
      return res.status(413).json({ erro: 'Envio grande demais. Mande menos arquivos de cada vez.' });
    }

    // Qualquer outro erro é inesperado: registra o detalhe no log do servidor
    // e devolve uma mensagem genérica (não expõe detalhes internos para quem chamou).
    console.error(erro);
    res.status(500).json({ erro: 'Erro interno do servidor' });
  });

  return app;
}

module.exports = { criarApp };
