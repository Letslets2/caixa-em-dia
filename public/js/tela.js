// tela.js: o comportamento da tela (login, abas e formulários).
//
// SEGURANÇA: todo texto que vem do usuário ou da API entra na página com textContent,
// NUNCA com innerHTML. Assim, se alguém digitar "<script>...", aparece como texto e não executa (XSS).

(function () {
  const {
    reaisParaCentavos, centavosParaReais, centavosParaCampo, dataParaBr, mesParaBr, hojeIso, textoPrazo, somarMeses,
  } = window.Formatos;
  const { Api } = window;
  const $ = (id) => document.getElementById(id);

  // As mesmas listas do servidor (src/db.js). O servidor confere de novo ao salvar.
  const CATEGORIAS = {
    trabalho: ['Alimentos', 'Bebidas', 'Quentinhas', 'Descartáveis', 'Gás', 'Limpeza', 'Internet',
      'Taxas e impostos (MEI)', 'Banco (tarifas, juros e empréstimo)', 'Outros'],
    pessoal: ['Moradia', 'Contas da casa', 'Mercado da casa', 'Farmácia e saúde', 'Transporte e combustível',
      'Lazer', 'Pets', 'Outros'],
  };
  const NOMES_DOS_TIPOS = { trabalho: 'Comércio', pessoal: 'Pessoal' };
  const FORMAS_PAGAMENTO = [
    { valor: 'dinheiro', rotulo: 'Dinheiro' },
    { valor: 'pix', rotulo: 'Pix' },
    { valor: 'debito', rotulo: 'Débito' },
    { valor: 'credito', rotulo: 'Crédito' },
    { valor: 'boleto', rotulo: 'Boleto' },
  ];

  // ---------- Ajudantes ----------

  // Cria um elemento com classe e texto (sempre textContent: seguro contra XSS).
  function criar(tag, classe, texto) {
    const elemento = document.createElement(tag);
    if (classe) elemento.className = classe;
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
  }

  function criarBotao(classe, texto) {
    const botao = criar('button', classe, texto);
    botao.type = 'button';
    return botao;
  }

  let temporizadorAviso;
  function mostrarAviso(texto) {
    const aviso = $('aviso');
    aviso.textContent = texto;
    aviso.hidden = false;
    clearTimeout(temporizadorAviso);
    temporizadorAviso = setTimeout(() => { aviso.hidden = true; }, 3500);
  }

  // Mostra uma lista de problemas numa <ul class="erro"> (ou esconde, se a lista estiver vazia).
  function mostrarErros(lista, problemas) {
    lista.replaceChildren(...problemas.map((texto) => {
      const item = document.createElement('li');
      item.textContent = texto;
      return item;
    }));
    lista.hidden = problemas.length === 0;
  }

  // Mensagens da API para a pessoa: a lista de detalhes (validação) ou a mensagem geral.
  function problemasDoErro(erro) {
    return erro.detalhes?.length ? erro.detalhes : [erro.message];
  }

  // Trava o botão enquanto salva (evita salvar duas vezes com dois toques).
  async function enquantoSalva(form, acao) {
    const botao = form.querySelector('button[type="submit"]');
    botao.disabled = true;
    try {
      await acao();
    } finally {
      botao.disabled = false;
    }
  }

  // Cria os "chips" (botões grandes de escolha). Por baixo são radio buttons:
  // funcionam com teclado e leitor de tela.
  function criarChips(fieldset, nome, opcoes) {
    const lista = document.createElement('div');
    lista.className = 'chips-lista';
    for (const { valor, rotulo } of opcoes) {
      const label = document.createElement('label');
      label.className = 'chip';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = nome;
      input.value = valor;
      const texto = document.createElement('span');
      texto.textContent = rotulo;
      label.append(input, texto);
      lista.append(label);
    }
    fieldset.append(lista);
  }

  function escolhido(form, nome) {
    return form.querySelector(`input[name="${nome}"]:checked`)?.value;
  }

  function preencherSugestoes(datalist, valores) {
    datalist.replaceChildren(...[...valores].sort().map((valor) => {
      const opcao = document.createElement('option');
      opcao.value = valor;
      return opcao;
    }));
  }

  // Sugestões de cartões e estabelecimentos já usados (os nomes reais não ficam no código).
  async function carregarSugestoes() {
    try {
      const [despesas, faturas] = await Promise.all([Api.chamar('GET', '/despesas'), Api.chamar('GET', '/faturas')]);
      const cartoes = new Set([...despesas.corpo, ...faturas.corpo].map((d) => d.cartao).filter(Boolean));
      const estabelecimentos = new Set(despesas.corpo.map((d) => d.estabelecimento));
      preencherSugestoes($('lista-cartoes'), cartoes);
      preencherSugestoes($('lista-estabelecimentos'), estabelecimentos);
    } catch {
      // Sem sugestões a tela continua funcionando.
    }
  }

  // ---------- Login e navegação ----------

  function mostrarLogin(mensagem) {
    document.body.classList.add('pagina-login');
    $('tela-sistema').hidden = true;
    $('abas').hidden = true;
    $('botao-sair').hidden = true;
    $('tela-login').hidden = false;
    $('erro-login').textContent = mensagem || '';
    $('erro-login').hidden = !mensagem;
    $('senha').focus();
  }

  function mostrarSistema() {
    document.body.classList.remove('pagina-login');
    $('tela-login').hidden = true;
    $('tela-sistema').hidden = false;
    $('abas').hidden = false;
    $('botao-sair').hidden = false;
    abrirAba('aba-contas');
    carregarSugestoes();
    verificarIA();
  }

  function abrirAba(idAba) {
    for (const aba of document.querySelectorAll('.aba')) {
      aba.hidden = aba.id !== idAba;
    }
    for (const botao of document.querySelectorAll('#abas button')) {
      if (botao.dataset.aba === idAba) botao.setAttribute('aria-current', 'page');
      else botao.removeAttribute('aria-current');
    }
    window.scrollTo(0, 0);
    if (idAba === 'aba-contas') carregarContas();
    if (idAba === 'aba-caixa') carregarCaixa();
    if (idAba === 'aba-resumo') carregarResumo();
  }

  $('form-login').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const form = evento.target;
    await enquantoSalva(form, async () => {
      try {
        await Api.entrar($('senha').value);
        $('senha').value = '';
        mostrarSistema();
      } catch (erro) {
        $('erro-login').textContent = erro.message;
        $('erro-login').hidden = false;
      }
    });
  });

  $('botao-sair').addEventListener('click', () => {
    Api.sair();
    mostrarLogin();
  });

  $('abas').addEventListener('click', (evento) => {
    const botao = evento.target.closest('button[data-aba]');
    if (botao) abrirAba(botao.dataset.aba);
  });

  // ---------- Contas a pagar ----------

  const GRUPOS_CONTAS = [
    { situacao: 'vencida', titulo: 'Vencidas' },
    { situacao: 'vence_em_breve', titulo: 'Vencem em breve' },
    { situacao: 'em_dia', titulo: 'Em dia' },
  ];

  async function carregarContas() {
    $('erro-contas').hidden = true;
    try {
      const { corpo } = await Api.chamar('GET', '/contas-a-pagar');
      $('contas-total').textContent = centavosParaReais(corpo.total_centavos);

      const etiquetas = [];
      if (corpo.vencidas) etiquetas.push(criar('span', 'etiqueta etiqueta-vencida', `${corpo.vencidas} vencida${corpo.vencidas > 1 ? 's' : ''}`));
      if (corpo.vencem_em_breve) etiquetas.push(criar('span', 'etiqueta etiqueta-breve', `${corpo.vencem_em_breve} vence${corpo.vencem_em_breve > 1 ? 'm' : ''} esta semana`));
      $('contas-etiquetas').replaceChildren(...etiquetas);

      const grupos = GRUPOS_CONTAS
        .map((grupo) => montarGrupo(grupo, corpo.contas.filter((c) => c.situacao === grupo.situacao)))
        .filter(Boolean);
      $('contas-lista').replaceChildren(...grupos);
      $('contas-vazio').hidden = corpo.contas.length > 0;
      carregarFixas();
    } catch (erro) {
      $('erro-contas').textContent = erro.message;
      $('erro-contas').hidden = false;
    }
  }

  function montarGrupo({ situacao, titulo }, contas) {
    if (contas.length === 0) return null;
    const secao = criar('section', `grupo-contas grupo-${situacao}`);
    const lista = criar('ul', 'lista-contas');
    lista.append(...contas.map(montarConta));
    secao.append(criar('h3', null, `${titulo} (${contas.length})`), lista);
    return secao;
  }

  const FORMAS_FIXA = [
    { valor: 'fatura', rotulo: 'Fatura de cartão' },
    { valor: 'boleto', rotulo: 'Boleto ou Pix' },
    { valor: 'debito_automatico', rotulo: 'Débito automático' },
  ];
  const NOME_FORMA = { boleto: 'Boleto', fatura: 'Fatura', conta_fixa: 'Conta fixa' };
  const NOME_FORMA_FIXA = { fatura: 'Fatura (conta fixa)', boleto: 'Conta fixa', debito_automatico: 'Débito automático' };

  function montarConta(conta) {
    const item = criar('li', `conta conta-${conta.situacao}`);
    const ehFixa = conta.tipo === 'conta_fixa';

    const tipo = ehFixa ? NOME_FORMA_FIXA[conta.forma] : NOME_FORMA[conta.tipo];
    const quando = conta.sem_data ? `sem dia certo (até ${dataParaBr(conta.vencimento)})` : dataParaBr(conta.vencimento);
    const info = criar('div', 'conta-info');
    info.append(criar('p', 'conta-descricao', conta.descricao), criar('p', 'conta-detalhe', `${tipo} · ${quando}`));

    // Débito automático depois da data: o banco já deve ter debitado; falta só confirmar.
    const debitoPassou = conta.forma === 'debito_automatico' && conta.dias_para_vencer < 0;
    const lado = criar('div', 'conta-lado');
    lado.append(
      criar('strong', 'conta-valor', conta.valor_centavos == null ? 'Valor a informar' : centavosParaReais(conta.valor_centavos)),
      criar('span', 'conta-prazo', debitoPassou ? 'confira o débito'
        : (conta.sem_data && conta.dias_para_vencer >= 0 ? 'até o fim do mês' : textoPrazo(conta.dias_para_vencer))),
    );

    const acoes = criar('div', 'conta-acoes');
    if (ehFixa) mostrarAcoesFixa(acoes, conta);
    else mostrarBotaoPaguei(acoes, conta);

    item.append(info, lado, acoes);
    return item;
  }

  function mostrarBotaoPaguei(acoes, conta) {
    const botao = criarBotao('botao-paguei', 'Paguei');
    botao.setAttribute('aria-label', `Marcar como paga: ${conta.descricao}`);
    botao.addEventListener('click', () => pedirConfirmacao(acoes, conta));
    acoes.replaceChildren(botao);
  }

  // Conta fixa do mês: pagar (com o valor, que pode mudar), informar o valor que chegou, ou pular o mês.
  function mostrarAcoesFixa(acoes, conta) {
    const rotulo = conta.forma === 'debito_automatico' ? 'Confirmar débito' : 'Paguei';
    const paguei = criarBotao('botao-paguei', rotulo);
    paguei.setAttribute('aria-label', `${rotulo}: ${conta.descricao}`);
    paguei.addEventListener('click', () => pedirValorFixa(acoes, conta, 'pagar'));
    const botoes = [paguei];
    if (conta.valor_centavos == null) {
      const informar = criarBotao('botao-cancelar', 'Informar valor');
      informar.addEventListener('click', () => pedirValorFixa(acoes, conta, 'valor'));
      botoes.push(informar);
    }
    const pular = criarBotao('botao-link', 'Não teve este mês');
    pular.addEventListener('click', async () => {
      try {
        await Api.chamar('POST', `/contas-fixas/mes/${conta.id}/pular`, {});
        mostrarAviso(`${conta.descricao}: pulada neste mês`);
        await carregarContas();
      } catch (erro) {
        mostrarAviso(problemasDoErro(erro).join(' '));
      }
    });
    botoes.push(pular);
    acoes.replaceChildren(...botoes);
  }

  function pedirValorFixa(acoes, conta, acao) {
    const caixa = criar('div', 'campo-dinheiro campo-dinheiro-pequeno');
    const campo = criar('input');
    campo.inputMode = 'decimal';
    campo.autocomplete = 'off';
    campo.placeholder = '0,00';
    campo.setAttribute('aria-label', `Valor de ${conta.descricao}`);
    if (conta.valor_centavos != null) campo.value = centavosParaCampo(conta.valor_centavos);
    const rs = criar('span', null, 'R$');
    rs.setAttribute('aria-hidden', 'true');
    caixa.append(rs, campo);

    const confirmar = criarBotao('botao-sim', acao === 'pagar' ? 'Confirmar' : 'Salvar');
    const cancelar = criarBotao('botao-cancelar', 'Cancelar');
    cancelar.addEventListener('click', () => mostrarAcoesFixa(acoes, conta));
    confirmar.addEventListener('click', async () => {
      const valor = reaisParaCentavos(campo.value);
      if (!valor) {
        mostrarAviso('Digite o valor (ex.: 150,00)');
        campo.focus();
        return;
      }
      confirmar.disabled = true;
      try {
        if (acao === 'pagar') {
          await Api.chamar('POST', `/contas-fixas/mes/${conta.id}/pagar`, { valor_centavos: valor });
          mostrarAviso(`Pago ✓ ${conta.descricao} ${centavosParaReais(valor)}`);
        } else {
          await Api.chamar('PATCH', `/contas-fixas/mes/${conta.id}/valor`, { valor_centavos: valor });
          mostrarAviso(`Valor salvo ✓ ${conta.descricao} ${centavosParaReais(valor)}`);
        }
        await carregarContas();
      } catch (erro) {
        confirmar.disabled = false;
        mostrarAviso(problemasDoErro(erro).join(' '));
      }
    });
    campo.addEventListener('keydown', (e) => { if (e.key === 'Enter') confirmar.click(); });

    acoes.replaceChildren(caixa, confirmar, cancelar);
    campo.focus();
  }

  // ---------- Cadastro das contas fixas ----------

  criarChips($('fixa-formas'), 'fixa_forma', FORMAS_FIXA);
  const seletorFixa = criarSeletorCategoria();
  seletorFixa.id = 'fixa-categoria';
  $('fixa-categoria-lugar').append(seletorFixa);

  // Fatura não tem categoria: as compras do cartão é que têm.
  $('fixa-formas').addEventListener('change', () => {
    $('fixa-grupo-categoria').hidden = escolhido($('form-fixa'), 'fixa_forma') === 'fatura';
  });

  function abrirFormFixa(aberto) {
    $('form-fixa').reset();
    $('fixa-grupo-categoria').hidden = false;
    mostrarErros($('erro-fixa'), []);
    $('form-fixa').hidden = !aberto;
    $('fixa-nova').hidden = aberto;
    if (aberto) $('fixa-nome').focus();
  }
  $('fixa-nova').addEventListener('click', () => abrirFormFixa(true));
  $('fixa-cancelar').addEventListener('click', () => abrirFormFixa(false));

  async function carregarFixas() {
    try {
      const { corpo } = await Api.chamar('GET', '/contas-fixas');
      const itens = corpo.map((fixa) => {
        const li = criar('li', 'item-fixa');
        const texto = criar('div', 'produto-texto');
        const dia = fixa.dia_vencimento ? `todo dia ${fixa.dia_vencimento}` : 'sem dia certo';
        const valor = fixa.valor_centavos ? centavosParaReais(fixa.valor_centavos) : 'valor muda';
        texto.append(
          criar('span', 'produto-descricao', fixa.nome),
          criar('span', 'dica', `${FORMAS_FIXA.find((f) => f.valor === fixa.forma).rotulo} · ${dia} · ${valor}`
            + `${fixa.categoria ? ` · ${fixa.categoria}${fixa.tipo === 'pessoal' ? ' (pessoal)' : ''}` : ''}`),
        );
        const remover = criarBotao('botao-cancelar', 'Remover');
        remover.setAttribute('aria-label', `Remover a conta fixa ${fixa.nome}`);
        remover.addEventListener('click', async () => {
          if (remover.dataset.confirmar !== 'sim') {
            remover.dataset.confirmar = 'sim';
            remover.textContent = 'Remover mesmo?';
            return;
          }
          try {
            await Api.chamar('DELETE', `/contas-fixas/${fixa.id}`);
            mostrarAviso(`Conta fixa removida: ${fixa.nome}`);
            await carregarContas();
          } catch (erro) {
            mostrarAviso(problemasDoErro(erro).join(' '));
          }
        });
        li.append(texto, remover);
        return li;
      });
      $('fixas-lista').replaceChildren(...itens);
    } catch {
      $('fixas-lista').replaceChildren();
    }
  }

  $('form-fixa').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const forma = escolhido($('form-fixa'), 'fixa_forma');
    const diaTexto = $('fixa-dia').value.trim();
    const valorTexto = $('fixa-valor').value.trim();
    const [tipo, categoria] = seletorFixa.value ? seletorFixa.value.split('|') : [undefined, undefined];
    const problemas = [];
    if (!$('fixa-nome').value.trim()) problemas.push('Digite o nome da conta');
    if (!forma) problemas.push('Escolha como a conta é paga');
    if (forma && forma !== 'fatura' && !categoria) problemas.push('Escolha a categoria');
    const dia = diaTexto ? Number(diaTexto) : null;
    if (diaTexto && !(Number.isInteger(dia) && dia >= 1 && dia <= 31)) problemas.push('O dia deve ser de 1 a 31');
    const valor = valorTexto ? reaisParaCentavos(valorTexto) : null;
    if (valorTexto && !valor) problemas.push('Valor inválido (ex.: 1.500,00)');
    mostrarErros($('erro-fixa'), problemas);
    if (problemas.length) return;

    await enquantoSalva(evento.target, async () => {
      try {
        await Api.chamar('POST', '/contas-fixas', {
          nome: $('fixa-nome').value, forma, dia_vencimento: dia, valor_centavos: valor,
          tipo: forma === 'fatura' ? undefined : tipo, categoria: forma === 'fatura' ? undefined : categoria,
        });
        mostrarAviso(`Conta fixa salva ✓ ${$('fixa-nome').value.trim()}`);
        abrirFormFixa(false);
        await carregarContas();
      } catch (erro) {
        mostrarErros($('erro-fixa'), problemasDoErro(erro));
      }
    });
  });

  // Confirmação no próprio cartão (em vez do confirm() do navegador): não existe "despagar",
  // então um toque sem querer não pode marcar a conta como paga.
  function pedirConfirmacao(acoes, conta) {
    const sim = criarBotao('botao-sim', 'Sim, paguei');
    const cancelar = criarBotao('botao-cancelar', 'Cancelar');

    cancelar.addEventListener('click', () => mostrarBotaoPaguei(acoes, conta));
    sim.addEventListener('click', async () => {
      sim.disabled = true;
      cancelar.disabled = true;
      const rota = conta.tipo === 'boleto' ? `/despesas/${conta.id}/pagar` : `/faturas/${conta.id}/pagar`;
      try {
        await Api.chamar('PATCH', rota, {});
        mostrarAviso(`Pago ✓ ${conta.descricao}`);
        await carregarContas();
      } catch (erro) {
        mostrarAviso(problemasDoErro(erro).join(' '));
        mostrarBotaoPaguei(acoes, conta);
      }
    });

    acoes.replaceChildren(criar('span', 'confirmar-texto', 'Confirmar pagamento?'), sim, cancelar);
    sim.focus();
  }

  // ---------- Resumo do mês ----------

  let mesDoResumo = null;

  async function carregarResumo() {
    const mesDeHoje = hojeIso().slice(0, 7);
    if (!mesDoResumo) mesDoResumo = mesDeHoje;
    $('mes-atual').textContent = mesParaBr(mesDoResumo);
    $('mes-seguinte').disabled = mesDoResumo >= mesDeHoje; // não deixa ir para meses futuros
    $('erro-resumo').hidden = true;
    limparExplicacao();

    try {
      const { corpo } = await Api.chamar('GET', `/resumo?mes=${mesDoResumo}`);
      const lucro = corpo.lucro_centavos;

      // A palavra (Lucro / Prejuízo) e a seta acompanham a cor: não depende só dela.
      $('resumo-lucro').classList.toggle('prejuizo', lucro < 0);
      $('lucro-rotulo').textContent = lucro < 0 ? '▼ Prejuízo operacional' : '▲ Lucro operacional';
      $('lucro-valor').textContent = centavosParaReais(Math.abs(lucro));
      $('resumo-entradas').textContent = centavosParaReais(corpo.entradas_centavos);
      $('resumo-saidas').textContent = centavosParaReais(corpo.saidas_por_tipo.trabalho);
      $('resumo-pessoais').textContent = centavosParaReais(corpo.saidas_por_tipo.pessoal);
      $('resumo-saldo').textContent = centavosParaReais(corpo.saldo_centavos);
      $('resumo-saldo').classList.toggle('valor-negativo', corpo.saldo_centavos < 0);
      // Sem importar os relatórios, débito, crédito e o Pix das máquinas ficam de fora.
      $('resumo-importado').textContent = corpo.vendas_importadas_ate
        ? `Vendas das maquininhas importadas até ${dataParaBr(corpo.vendas_importadas_ate)}.`
        : 'Nenhuma venda das maquininhas importada neste mês: débito, crédito e Pix das máquinas ainda não entraram.';

      montarBarras($('barras-saidas'), Object.entries(corpo.saidas_por_categoria.trabalho), 'Nenhuma despesa operacional neste mês.');
      montarBarras($('barras-pessoais'), Object.entries(corpo.saidas_por_categoria.pessoal), 'Nenhuma retirada pessoal neste mês.');
      const { debito, credito, pix, dinheiro } = corpo.entradas_por_forma;
      montarBarras($('barras-entradas'),
        [['Cartão de débito', debito], ['Cartão de crédito', credito], ['Pix', pix], ['Dinheiro', dinheiro]],
        'Nenhum caixa lançado neste mês.');
    } catch (erro) {
      $('erro-resumo').textContent = erro.message;
      $('erro-resumo').hidden = false;
    }
  }

  // Barras horizontais feitas com CSS (sem biblioteca de gráfico).
  function montarBarras(lista, itens, textoVazio) {
    const total = itens.reduce((soma, [, valor]) => soma + valor, 0);
    if (total === 0) {
      lista.replaceChildren(criar('li', 'barras-vazio', textoVazio));
      return;
    }
    const maior = Math.max(...itens.map(([, valor]) => valor));

    lista.replaceChildren(...itens.map(([nome, valor]) => {
      const item = criar('li', 'barra');
      const topo = criar('div', 'barra-topo');
      const porcentagem = Math.round((valor / total) * 100);
      topo.append(criar('span', null, nome), criar('strong', null, `${centavosParaReais(valor)} · ${porcentagem}%`));

      const trilho = criar('div', 'barra-trilho');
      trilho.setAttribute('aria-hidden', 'true');
      const preenchimento = criar('div', 'barra-preenchimento');
      // A CSP bloqueia style="..." escrito no HTML, mas permite ajustar o estilo pelo JavaScript (CSSOM).
      preenchimento.style.width = `${valor === 0 ? 0 : Math.max(2, (valor / maior) * 100)}%`;
      trilho.append(preenchimento);

      item.append(topo, trilho);
      return item;
    }));
  }

  // "Explicar o mês": os números vêm do sistema; a IA só escreve o texto, que o servidor confere.
  const FONTES = {
    ia: 'Escrito pela IA e conferido com os números do sistema.',
    texto_recusado: 'Texto automático: a IA errou um número, então ele foi descartado.',
    ia_indisponivel: 'Texto automático (IA desligada).',
    mes_sem_lancamentos: '',
  };

  function limparExplicacao() {
    $('explicacao-texto').hidden = true;
    $('explicacao-fonte').hidden = true;
    $('explicar-situacao').textContent = '';
    $('explicar-situacao').className = 'ia-situacao';
  }

  $('botao-explicar').addEventListener('click', async () => {
    const mes = mesDoResumo;
    limparExplicacao();
    $('botao-explicar').disabled = true;
    $('explicar-situacao').textContent = 'Escrevendo… leva uns 30 segundos.';
    $('explicar-situacao').className = 'ia-situacao ia-pensando';
    try {
      const { corpo } = await Api.chamar('GET', `/ia/resumo?mes=${mes}`);
      if (mes !== mesDoResumo) return; // a pessoa trocou de mês enquanto esperava
      limparExplicacao();
      $('explicacao-texto').textContent = juntarReais(corpo.texto);
      $('explicacao-texto').hidden = false;
      const fonte = corpo.fonte === 'ia' ? FONTES.ia : FONTES[corpo.motivo] ?? '';
      $('explicacao-fonte').textContent = fonte;
      $('explicacao-fonte').hidden = !fonte;
    } catch (erro) {
      $('explicar-situacao').textContent = erro.message;
      $('explicar-situacao').className = 'ia-situacao ia-aviso';
    } finally {
      $('botao-explicar').disabled = false;
    }
  });

  // ---------- Perguntar: agente que consulta o sistema ----------

  const NOMES_DAS_FERRAMENTAS = { resumo_do_mes: 'resumo do mês', contas_a_pagar: 'contas a pagar', buscar_despesas: 'despesas' };

  // Espaço que não quebra entre "R$" e o número: o valor nunca fica partido em duas linhas.
  const juntarReais = (texto) => texto.replaceAll('R$ ', 'R$\u00a0');

  function textoDaFonte(corpo) {
    if (!corpo.aprovada) return 'Resposta não confirmada pelo sistema.';
    const segundos = Math.round(corpo.metricas.duracao_ms / 1000);
    const usadas = [...new Set(corpo.ferramentas_usadas.map((f) => NOMES_DAS_FERRAMENTAS[f] ?? f))];
    return usadas.length ? `Consultei: ${usadas.join(', ')} · ${segundos} s` : `${segundos} s`;
  }

  async function perguntar(pergunta) {
    const ocupados = [$('botao-perguntar'), ...document.querySelectorAll('.sugestao')];
    ocupados.forEach((botao) => { botao.disabled = true; });
    $('pergunta-situacao').textContent = 'Consultando… leva cerca de 1 minuto.';
    $('pergunta-situacao').className = 'ia-situacao ia-pensando';

    // A pergunta já aparece na conversa; a resposta entra no lugar do "…" quando chegar.
    const mensagem = criar('div', 'mensagem');
    const resposta = criar('p', 'mensagem-resposta', '…');
    mensagem.append(criar('p', 'mensagem-pergunta', pergunta), resposta);
    $('conversa').prepend(mensagem);

    try {
      const { corpo } = await Api.chamar('POST', '/ia/perguntar', { pergunta });
      resposta.textContent = juntarReais(corpo.resposta);
      const fonte = criar('p', `mensagem-fonte${corpo.aprovada ? '' : ' recusada'}`, textoDaFonte(corpo));
      mensagem.append(fonte);
      mensagem.scrollIntoView({ block: 'nearest' }); // no celular, a resposta fica abaixo do formulário
      $('pergunta-texto').value = '';
      $('pergunta-situacao').textContent = '';
      $('pergunta-situacao').className = 'ia-situacao';
    } catch (erro) {
      resposta.textContent = erro.message;
      $('pergunta-situacao').textContent = '';
      $('pergunta-situacao').className = 'ia-situacao';
    } finally {
      ocupados.forEach((botao) => { botao.disabled = false; });
    }
  }

  $('form-pergunta').addEventListener('submit', (evento) => {
    evento.preventDefault();
    const pergunta = $('pergunta-texto').value.trim();
    if (!pergunta) {
      $('pergunta-situacao').textContent = 'Escreva uma pergunta ou toque numa sugestão.';
      $('pergunta-situacao').className = 'ia-situacao ia-aviso';
      return;
    }
    perguntar(pergunta);
  });

  // Tocar numa sugestão já faz a pergunta.
  for (const sugestao of document.querySelectorAll('.sugestao')) {
    sugestao.addEventListener('click', () => {
      $('pergunta-texto').value = sugestao.textContent;
      perguntar(sugestao.textContent);
    });
  }

  $('mes-anterior').addEventListener('click', () => {
    mesDoResumo = somarMeses(mesDoResumo, -1);
    carregarResumo();
  });
  $('mes-seguinte').addEventListener('click', () => {
    mesDoResumo = somarMeses(mesDoResumo, 1);
    carregarResumo();
  });

  // ---------- Lançar: despesa ou fatura ----------

  function mostrarFormulario(idForm) {
    for (const botao of document.querySelectorAll('.alternador-botao')) {
      const ativo = botao.dataset.form === idForm;
      botao.setAttribute('aria-pressed', String(ativo));
      $(botao.dataset.form).hidden = !ativo;
    }
    // Cartões que aparecem junto com um formulário (ex.: a importação da fatura em PDF).
    for (const painel of document.querySelectorAll('[data-painel]')) painel.hidden = painel.dataset.painel !== idForm;
  }

  for (const botao of document.querySelectorAll('.alternador-botao')) {
    botao.addEventListener('click', () => mostrarFormulario(botao.dataset.form));
  }

  // ---------- IA: preencher o formulário a partir de uma frase ----------

  // Só mostra o cartão da IA se ela estiver ligada (o sistema funciona sem ela).
  let iaLigada = false;
  async function verificarIA() {
    try {
      const { corpo } = await Api.chamar('GET', '/ia/status');
      $('bloco-ia').hidden = !corpo.disponivel;
      $('botao-aba-perguntar').hidden = !corpo.disponivel;
      iaLigada = corpo.disponivel;
    } catch {
      iaLigada = false;
      $('bloco-ia').hidden = true;
      $('botao-aba-perguntar').hidden = true;
    }
  }

  function situacaoIA(texto, tipo = '') {
    $('ia-situacao').textContent = texto;
    $('ia-situacao').className = `ia-situacao ${tipo}`;
  }

  // Depois de salvar, a frase e a mensagem da IA saem (para não confundir com o próximo lançamento).
  function limparIA() {
    $('ia-texto').value = '';
    situacaoIA('');
  }

  function marcarOpcao(nome, valor) {
    const opcao = document.querySelector(`input[name="${nome}"][value="${valor}"]`);
    if (opcao) opcao.checked = true;
  }

  // Coloca a proposta da IA no formulário. A pessoa confere e toca em Salvar.
  function preencherComProposta(proposta) {
    const campo = (valor) => valor ?? '';

    if (proposta.tipo === 'fatura') {
      mostrarFormulario('form-fatura');
      $('fatura-cartao').value = campo(proposta.cartao);
      $('fatura-valor').value = proposta.valor_centavos ? centavosParaCampo(proposta.valor_centavos) : '';
      $('fatura-vencimento').value = campo(proposta.vencimento);
      return;
    }

    mostrarFormulario('form-despesa');
    prepararFormDespesa();
    $('despesa-valor').value = proposta.valor_centavos ? centavosParaCampo(proposta.valor_centavos) : '';
    const [item] = proposta.itens ?? [];
    if (item?.tipo && item?.categoria) $('itens-linhas').querySelector('select').value = `${item.tipo}|${item.categoria}`;
    $('despesa-descricao').value = campo(proposta.descricao);
    $('despesa-estabelecimento').value = campo(proposta.estabelecimento);
    if (proposta.forma_pagamento) marcarOpcao('forma_pagamento', proposta.forma_pagamento);
    $('despesa-formas').dispatchEvent(new Event('change')); // mostra o campo de cartão ou de vencimento
    $('despesa-cartao').value = campo(proposta.cartao);
    $('despesa-vencimento').value = campo(proposta.vencimento);
    $('despesa-data').value = proposta.data_compra || hojeIso();
  }

  $('botao-ia').addEventListener('click', async () => {
    const texto = $('ia-texto').value.trim();
    if (!texto) {
      situacaoIA('Escreva o que comprou. Ex.: gás 125 no pix', 'ia-aviso');
      return;
    }

    $('botao-ia').disabled = true;
    situacaoIA('Pensando… leva uns 20 segundos (a primeira vez do dia pode levar 1 minuto).', 'ia-pensando');
    try {
      const { corpo } = await Api.chamar('POST', '/ia/interpretar', { texto });
      preencherComProposta(corpo.proposta);
      const segundos = (corpo.metricas.duracao_ms / 1000).toFixed(1).replace('.', ',');
      if (corpo.avisos.length) {
        situacaoIA(`Preenchi o que entendi (${segundos} s). Complete: ${corpo.avisos.join(', ').toLowerCase()}.`, 'ia-aviso');
      } else {
        situacaoIA(`Pronto (${segundos} s)! Confira os campos abaixo e toque em Salvar.`, 'ia-ok');
      }
    } catch (erro) {
      situacaoIA(erro.message, 'ia-aviso');
    } finally {
      $('botao-ia').disabled = false;
    }
  });

  criarChips($('despesa-formas'), 'forma_pagamento', FORMAS_PAGAMENTO);

  // ---------- Categorias da despesa (itens) ----------
  // Uma linha = uma categoria. Com uma linha só, o valor dela é o total da despesa.
  // Ao dividir, cada linha ganha o seu valor e a soma precisa fechar com o total.

  // Lista de categorias agrupada por tipo. O valor da opção junta os dois: "trabalho|Alimentos".
  function criarSeletorCategoria() {
    const select = criar('select', 'item-categoria');
    select.setAttribute('aria-label', 'Categoria');
    select.append(new Option('Escolha a categoria', ''));
    for (const tipo of Object.keys(CATEGORIAS)) {
      const grupo = document.createElement('optgroup');
      grupo.label = NOMES_DOS_TIPOS[tipo];
      for (const categoria of CATEGORIAS[tipo]) grupo.append(new Option(categoria, `${tipo}|${categoria}`));
      select.append(grupo);
    }
    return select;
  }

  function adicionarLinhaItem() {
    const linha = criar('div', 'item-linha');
    const valor = criar('div', 'campo-dinheiro item-valor');
    const campo = criar('input');
    campo.inputMode = 'decimal';
    campo.placeholder = '0,00';
    campo.autocomplete = 'off';
    campo.setAttribute('aria-label', 'Valor desta categoria');
    campo.addEventListener('input', atualizarItens);
    const rs = criar('span', null, 'R$');
    rs.setAttribute('aria-hidden', 'true');
    valor.append(rs, campo);

    const remover = criarBotao('botao-remover', '×');
    remover.setAttribute('aria-label', 'Remover esta categoria');
    remover.addEventListener('click', () => {
      linha.remove();
      atualizarItens();
    });

    linha.append(criarSeletorCategoria(), valor, remover);
    $('itens-linhas').append(linha);
    atualizarItens();
    return linha;
  }

  // Mostra os valores e o "×" só quando há divisão, e a soma das linhas comparada com o total.
  function atualizarItens() {
    const linhas = [...$('itens-linhas').children];
    const dividido = linhas.length > 1;
    for (const linha of linhas) {
      linha.querySelector('.item-valor').hidden = !dividido;
      linha.querySelector('.botao-remover').hidden = !dividido;
    }
    $('itens-soma').hidden = !dividido;
    if (!dividido) return;

    const total = reaisParaCentavos($('despesa-valor').value) ?? 0;
    const soma = linhas.reduce((acc, l) => acc + (reaisParaCentavos(l.querySelector('input').value) ?? 0), 0);
    const diferenca = total - soma;
    let texto = `Soma das categorias: ${centavosParaReais(soma)} de ${centavosParaReais(total)}`;
    if (diferenca > 0) texto += ` · faltam ${centavosParaReais(diferenca)}`;
    if (diferenca < 0) texto += ` · passou ${centavosParaReais(-diferenca)}`;
    if (diferenca === 0 && total > 0) texto += ' ✓';
    $('itens-soma').textContent = texto;
    $('itens-soma').classList.toggle('itens-soma-ok', diferenca === 0 && total > 0);
  }

  // Lê as linhas e devolve { itens, problemas } no formato da API.
  function lerItens(total) {
    const linhas = [...$('itens-linhas').children];
    const problemas = [];
    const itens = linhas.map((linha, i) => {
      const [tipo, categoria] = (linha.querySelector('select').value || '|').split('|');
      const valor = linhas.length === 1 ? total : reaisParaCentavos(linha.querySelector('input').value);
      if (!categoria) problemas.push(linhas.length === 1 ? 'Escolha a categoria' : `Escolha a categoria da linha ${i + 1}`);
      if (linhas.length > 1 && !valor) problemas.push(`Digite o valor da linha ${i + 1}`);
      return { tipo, categoria, valor_centavos: valor };
    });
    if (linhas.length > 1 && total && problemas.length === 0) {
      const soma = itens.reduce((acc, item) => acc + item.valor_centavos, 0);
      if (soma !== total) problemas.push(`A soma das categorias (${centavosParaReais(soma)}) precisa ser igual ao valor da despesa (${centavosParaReais(total)})`);
    }
    return { itens, problemas };
  }

  $('botao-dividir').addEventListener('click', () => adicionarLinhaItem().querySelector('select').focus());
  $('despesa-valor').addEventListener('input', atualizarItens);

  // Campo do cartão só para crédito; vencimento só para boleto.
  $('despesa-formas').addEventListener('change', () => {
    const forma = escolhido($('form-despesa'), 'forma_pagamento');
    $('grupo-cartao').hidden = forma !== 'credito';
    $('grupo-vencimento').hidden = forma !== 'boleto';
  });

  function prepararFormDespesa() {
    $('form-despesa').reset();
    $('itens-linhas').replaceChildren();
    adicionarLinhaItem();
    $('grupo-cartao').hidden = true;
    $('grupo-vencimento').hidden = true;
    $('despesa-data').value = hojeIso();
    $('despesa-data').max = hojeIso(); // não deixa escolher data no futuro
    mostrarErros($('erro-despesa'), []);
  }

  $('form-despesa').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const form = evento.target;
    const forma = escolhido(form, 'forma_pagamento');
    const valor = reaisParaCentavos($('despesa-valor').value);

    // Conferência na tela, com mensagens simples. A API confere tudo de novo (nunca confiar só na tela).
    const problemas = [];
    if (!valor) problemas.push('Digite o valor. Exemplo: 340,50');
    const { itens, problemas: problemasItens } = lerItens(valor);
    problemas.push(...problemasItens);
    if (!$('despesa-descricao').value.trim()) problemas.push('Diga o que comprou');
    if (!$('despesa-estabelecimento').value.trim()) problemas.push('Diga onde comprou');
    if (!forma) problemas.push('Escolha como pagou');
    if (forma === 'credito' && !$('despesa-cartao').value.trim()) problemas.push('Diga qual cartão de crédito');
    if (forma === 'boleto' && !$('despesa-vencimento').value) problemas.push('Escolha o vencimento do boleto');
    mostrarErros($('erro-despesa'), problemas);
    if (problemas.length) return;

    const despesa = {
      descricao: $('despesa-descricao').value.trim(),
      estabelecimento: $('despesa-estabelecimento').value.trim(),
      valor_centavos: valor,
      forma_pagamento: forma,
      data_compra: $('despesa-data').value,
      itens,
    };
    if (forma === 'credito') despesa.cartao = $('despesa-cartao').value.trim();
    if (forma === 'boleto') despesa.vencimento = $('despesa-vencimento').value;

    await enquantoSalva(form, async () => {
      try {
        await Api.chamar('POST', '/despesas', despesa);
        mostrarAviso(forma === 'boleto'
          ? `Boleto de ${centavosParaReais(valor)} salvo ✓ (vence ${dataParaBr(despesa.vencimento)})`
          : `Despesa de ${centavosParaReais(valor)} salva ✓`);
        prepararFormDespesa();
        limparIA();
        carregarSugestoes();
        $('despesa-valor').focus();
      } catch (erro) {
        mostrarErros($('erro-despesa'), problemasDoErro(erro));
      }
    });
  });

  $('form-fatura').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const form = evento.target;
    const valor = reaisParaCentavos($('fatura-valor').value);

    const problemas = [];
    if (!$('fatura-cartao').value.trim()) problemas.push('Diga qual cartão');
    if (!valor) problemas.push('Digite o valor. Exemplo: 1.250,00');
    if (!$('fatura-vencimento').value) problemas.push('Escolha o vencimento');
    mostrarErros($('erro-fatura'), problemas);
    if (problemas.length) return;

    const fatura = { cartao: $('fatura-cartao').value.trim(), valor_centavos: valor, vencimento: $('fatura-vencimento').value };

    await enquantoSalva(form, async () => {
      try {
        await Api.chamar('POST', '/faturas', fatura);
        mostrarAviso(`Fatura ${fatura.cartao} salva ✓ (vence ${dataParaBr(fatura.vencimento)})`);
        form.reset();
        limparIA();
        carregarSugestoes();
      } catch (erro) {
        mostrarErros($('erro-fatura'), problemasDoErro(erro));
      }
    });
  });

  // ---------- Nota do mercado ----------

  // A nota lida na prévia (com os produtos) e o arquivo, que é enviado de novo ao salvar:
  // os valores sempre saem do arquivo, a tela só manda as escolhas de categoria.
  let notaAtual = null;
  let arquivoDaNota = null;
  const ORIGENS = { memoria: 'lembrado', ncm: 'pelo código do produto', ia: 'sugerido pela IA' };

  criarChips($('nota-formas'), 'nota_forma', FORMAS_PAGAMENTO);
  $('nota-formas').addEventListener('change', () => {
    const forma = escolhido($('form-nota'), 'nota_forma');
    $('nota-grupo-cartao').hidden = forma !== 'credito';
    $('nota-grupo-vencimento').hidden = forma !== 'boleto';
  });

  function limparNota() {
    notaAtual = null;
    arquivoDaNota = null;
    $('form-nota').reset();
    $('nota-revisao').hidden = true;
    $('nota-situacao').textContent = '';
    mostrarErros($('erro-nota'), []);
  }

  // Soma os produtos por categoria (só para mostrar; quem calcula ao salvar é o servidor).
  function atualizarResumoDaNota() {
    const somas = new Map();
    let semCategoria = 0;
    for (const item of notaAtual.itens) {
      if (!item.categoria) { semCategoria += 1; continue; }
      const nome = `${item.categoria}${item.tipo === 'pessoal' ? ' (pessoal)' : ''}`;
      somas.set(nome, (somas.get(nome) ?? 0) + item.valor_centavos);
    }
    const linhas = [...somas].sort((a, b) => b[1] - a[1]).map(([nome, valor]) => {
      const li = criar('li', 'item-maquininha');
      li.append(criar('span', '', nome), criar('strong', '', centavosParaReais(valor)));
      return li;
    });
    const produtos = (n) => `${n} ${n === 1 ? 'produto' : 'produtos'}`;
    if (semCategoria) linhas.push(criar('li', 'nota-pendente', `${produtos(semCategoria)} sem categoria`));
    $('nota-resumo').replaceChildren(...linhas);

    const botaoIA = $('nota-botao-ia');
    botaoIA.hidden = !iaLigada || semCategoria === 0;
    botaoIA.textContent = `Sugerir com IA a categoria (${produtos(semCategoria)})`;
  }

  function linhaDoProduto(item) {
    const li = criar('li', 'produto-linha');
    const texto = criar('div', 'produto-texto');
    texto.append(
      criar('span', 'produto-descricao', `${item.numero}. ${item.descricao}`),
      criar('span', 'dica', `${centavosParaReais(item.valor_centavos)}${item.origem ? ` · ${ORIGENS[item.origem]}` : ''}`),
    );
    const select = criarSeletorCategoria();
    select.setAttribute('aria-label', `Categoria de ${item.descricao}`);
    select.value = item.categoria ? `${item.tipo}|${item.categoria}` : '';
    select.addEventListener('change', () => {
      const [tipo, categoria] = select.value ? select.value.split('|') : [null, null];
      Object.assign(item, { tipo, categoria, origem: null });
      atualizarResumoDaNota();
    });
    li.append(texto, select);
    return li;
  }

  function mostrarNota(nota) {
    notaAtual = nota;
    $('nota-cabecalho').textContent = `${nota.estabelecimento} · ${dataParaBr(nota.data_compra)} · `
      + `${centavosParaReais(nota.total_centavos)} · ${nota.itens.length} produtos`;
    $('nota-duplicada').hidden = !nota.ja_importada;
    $('nota-duplicada').textContent = nota.ja_importada
      ? `Esta nota já foi importada (compra de ${dataParaBr(nota.ja_importada.data_compra)}). Salvar de novo não é permitido.`
      : '';
    $('nota-estabelecimento').value = nota.estabelecimento;
    $('nota-pagamentos').textContent = `Na nota: ${nota.pagamentos
      .map((p) => `${p.meio.replace(/^\d+\s*-\s*/, '')} ${p.valor_centavos === null ? '' : centavosParaReais(p.valor_centavos)}`)
      .join(' + ')}`;
    const opcao = $('nota-formas').querySelector(`input[value="${nota.forma_sugerida}"]`);
    if (opcao) opcao.checked = true;
    $('nota-formas').dispatchEvent(new Event('change'));
    $('nota-produtos').replaceChildren(...nota.itens.map(linhaDoProduto));
    atualizarResumoDaNota();
    $('nota-revisao').hidden = false;
  }

  $('nota-arquivo').addEventListener('change', async (evento) => {
    const [arquivo] = evento.target.files;
    $('nota-revisao').hidden = true;
    mostrarErros($('erro-nota'), []);
    if (!arquivo) return;

    $('nota-situacao').textContent = 'Lendo a nota…';
    try {
      arquivoDaNota = { nome: arquivo.name, conteudo_base64: paraBase64(await arquivo.arrayBuffer()) };
      const { corpo } = await Api.chamar('POST', '/notas/previa', { arquivo: arquivoDaNota });
      $('nota-situacao').textContent = '';
      mostrarNota(corpo);
    } catch (erro) {
      arquivoDaNota = null;
      $('nota-situacao').textContent = '';
      mostrarErros($('erro-nota'), problemasDoErro(erro));
    }
  });

  // A IA só sugere para os produtos sem categoria; a pessoa ainda confere antes de salvar.
  $('nota-botao-ia').addEventListener('click', async () => {
    const pendentes = notaAtual.itens.filter((i) => !i.categoria).slice(0, 40);
    const botao = $('nota-botao-ia');
    botao.disabled = true;
    $('nota-situacao').textContent = `A IA está classificando ${pendentes.length} produto(s)… (pode levar até 1 minuto)`;
    try {
      const { corpo } = await Api.chamar('POST', '/ia/classificar-produtos', {
        produtos: pendentes.map(({ numero, descricao }) => ({ numero, descricao })),
      });
      for (const { numero, tipo, categoria } of corpo.sugestoes) {
        Object.assign(notaAtual.itens.find((i) => i.numero === numero), { tipo, categoria, origem: 'ia' });
      }
      $('nota-produtos').replaceChildren(...notaAtual.itens.map(linhaDoProduto));
      atualizarResumoDaNota();
      $('nota-situacao').textContent = `A IA sugeriu ${corpo.sugestoes.length} de ${pendentes.length}. Confira antes de salvar.`;
    } catch (erro) {
      $('nota-situacao').textContent = '';
      mostrarErros($('erro-nota'), problemasDoErro(erro));
    } finally {
      botao.disabled = false;
    }
  });

  $('nota-cancelar').addEventListener('click', limparNota);

  $('form-nota').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!notaAtual || !arquivoDaNota) return;
    const forma = escolhido($('form-nota'), 'nota_forma');
    const problemas = [];
    const semCategoria = notaAtual.itens.filter((i) => !i.categoria).length;
    if (semCategoria) problemas.push(`Escolha a categoria de ${semCategoria} produto(s)`);
    if (!forma) problemas.push('Escolha como pagou');
    if (forma === 'credito' && !$('nota-cartao').value.trim()) problemas.push('Diga qual cartão de crédito');
    if (forma === 'boleto' && !$('nota-vencimento').value) problemas.push('Escolha o vencimento do boleto');
    mostrarErros($('erro-nota'), problemas);
    if (problemas.length) return;

    await enquantoSalva(evento.target, async () => {
      try {
        const { corpo } = await Api.chamar('POST', '/notas', {
          arquivo: arquivoDaNota,
          classificacao: notaAtual.itens.map(({ numero, tipo, categoria }) => ({ numero, tipo, categoria })),
          estabelecimento: $('nota-estabelecimento').value,
          forma_pagamento: forma,
          cartao: forma === 'credito' ? $('nota-cartao').value : undefined,
          vencimento: forma === 'boleto' ? $('nota-vencimento').value : undefined,
        });
        mostrarAviso(`Nota salva ✓ ${centavosParaReais(corpo.valor_centavos)} em ${corpo.itens.length} categoria(s)`);
        limparNota();
        carregarSugestoes();
      } catch (erro) {
        mostrarErros($('erro-nota'), problemasDoErro(erro));
      }
    });
  });

  // ---------- Caixa do dia ----------

  // Só o que é digitado. Débito, crédito e o Pix das máquinas vêm da importação.
  const CAMPOS_CAIXA = [
    { id: 'caixa-dinheiro', campo: 'dinheiro_centavos', nome: 'Dinheiro' },
    { id: 'caixa-pix-conta', campo: 'pix_conta_centavos', nome: 'Pix direto na conta' },
  ];
  const NOMES_MAQUINAS = { stone: 'Stone', getnet: 'Getnet' };
  const NOMES_FORMAS_MAQUININHA = { debito: 'Débito', credito: 'Crédito', pix: 'Pix', voucher: 'Voucher' };

  // Total importado das maquininhas no dia aberto (somado ao digitado no "Total do dia").
  let importadoNoDia = 0;

  // Campo vazio vale zero (ex.: dia sem nenhum Pix direto).
  const valorDoCampo = (id) => ($(id).value.trim() === '' ? 0 : reaisParaCentavos($(id).value));

  function atualizarTotalCaixa() {
    const valores = CAMPOS_CAIXA.map(({ id }) => valorDoCampo(id));
    $('caixa-total').textContent = valores.includes(null)
      ? 'confira os valores'
      : centavosParaReais(valores.reduce((soma, v) => soma + v, importadoNoDia));
  }

  // Lista as vendas importadas do dia (ex.: "Stone · Débito (5 vendas)  R$ 320,00").
  function mostrarMaquininhas(vendasDoDia) {
    importadoNoDia = vendasDoDia.reduce((soma, v) => soma + v.bruto_centavos, 0);
    if (vendasDoDia.length === 0) {
      $('caixa-maquininhas').replaceChildren(criar('li', 'barras-vazio', 'Nenhuma venda importada neste dia.'));
      return;
    }
    $('caixa-maquininhas').replaceChildren(...vendasDoDia.map((v) => {
      const item = criar('li', 'item-maquininha');
      const vendas = v.quantidade === 1 ? '1 venda' : `${v.quantidade} vendas`;
      item.append(
        criar('span', '', `${NOMES_MAQUINAS[v.maquina]} · ${NOMES_FORMAS_MAQUININHA[v.forma]} (${vendas})`),
        criar('strong', '', centavosParaReais(v.bruto_centavos)),
      );
      return item;
    }));
  }

  // Ao abrir a aba ou trocar o dia: se o dia já tem caixa, mostra os valores para corrigir.
  async function carregarCaixa() {
    const campoData = $('caixa-data');
    if (!campoData.value) campoData.value = hojeIso();
    campoData.max = hojeIso();
    mostrarErros($('erro-caixa'), []);

    const data = campoData.value;
    try {
      const [{ corpo }, { corpo: vendas }] = await Promise.all([
        Api.chamar('GET', `/fechamentos?mes=${data.slice(0, 7)}`),
        Api.chamar('GET', `/vendas-maquininhas?mes=${data.slice(0, 7)}`),
      ]);
      mostrarMaquininhas(vendas.filter((v) => v.data === data));
      const existente = corpo.find((f) => f.data === data);
      for (const { id, campo } of CAMPOS_CAIXA) {
        $(id).value = existente ? centavosParaCampo(existente[campo]) : '';
      }
      // Dia criado pela importação do extrato: só o Pix veio do banco; o dinheiro ainda é zero.
      const soPix = existente && existente.dinheiro_centavos === 0 && existente.pix_conta_centavos > 0;
      $('caixa-situacao').textContent = !existente
        ? `Ainda não tem caixa salvo em ${dataParaBr(data)}.`
        : soPix
          ? `O Pix de ${dataParaBr(data)} veio do extrato. Falta digitar o dinheiro do dia.`
          : `O caixa de ${dataParaBr(data)} já foi salvo. Se precisar, corrija e salve de novo.`;
    } catch (erro) {
      $('caixa-situacao').textContent = '';
      mostrarErros($('erro-caixa'), problemasDoErro(erro));
    }
    atualizarTotalCaixa();
  }

  $('caixa-data').addEventListener('change', carregarCaixa);
  for (const { id } of CAMPOS_CAIXA) {
    $(id).addEventListener('input', atualizarTotalCaixa);
  }

  $('form-caixa').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const form = evento.target;
    const data = $('caixa-data').value;

    const problemas = [];
    if (!data) problemas.push('Escolha o dia');
    const valores = {};
    for (const { id, campo, nome } of CAMPOS_CAIXA) {
      valores[campo] = valorDoCampo(id);
      if (valores[campo] === null) problemas.push(`Valor de ${nome} inválido. Exemplo: 150,00`);
    }
    mostrarErros($('erro-caixa'), problemas);
    if (problemas.length) return;

    await enquantoSalva(form, async () => {
      try {
        const { status, corpo } = await Api.chamar('PUT', `/fechamentos/${data}`, valores);
        // 201 = criou agora; 200 = corrigiu um caixa que já existia.
        mostrarAviso(`${status === 201 ? 'Caixa salvo' : 'Caixa corrigido'} ✓ Digitado: ${centavosParaReais(corpo.total_centavos)}`);
        await carregarCaixa();
      } catch (erro) {
        mostrarErros($('erro-caixa'), problemasDoErro(erro));
      }
    });
  });

  // ---------- Importar vendas das maquininhas ----------

  // Arquivos lidos na prévia; os mesmos são enviados ao confirmar.
  let arquivosParaImportar = [];

  // Bytes do arquivo -> base64 (o JSON não carrega bytes). Em pedaços, para arquivos grandes.
  function paraBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let texto = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(texto);
  }

  function limparImportacao() {
    arquivosParaImportar = [];
    $('form-importar').reset();
    $('importar-previa').hidden = true;
    $('importar-situacao').textContent = '';
    mostrarErros($('erro-importar'), []);
  }

  // Um item da prévia por relatório: período, vendas, total por forma, taxas e o que será trocado.
  function itemDaPrevia(r) {
    const item = criar('li', 'item-previa');
    const periodo = r.periodo
      ? `${dataParaBr(r.periodo.inicio).slice(0, 5)} a ${dataParaBr(r.periodo.fim).slice(0, 5)}`
      : 'sem vendas';
    item.append(criar('strong', '', `${r.relatorio} · ${periodo}`));

    const formas = Object.entries(r.totais_centavos)
      .map(([forma, valor]) => `${NOMES_FORMAS_MAQUININHA[forma]} ${centavosParaReais(valor)}`).join(' · ');
    const vendas = r.vendas === 1 ? '1 venda' : `${r.vendas} vendas`;
    item.append(criar('p', '', `${vendas}: ${formas || 'nenhuma'}. Taxas: ${centavosParaReais(r.taxa_centavos)}.`));

    const ignoradas = Object.entries(r.ignoradas).map(([motivo, n]) => `${n} ${motivo}`).join(', ');
    if (ignoradas) item.append(criar('p', 'dica', `Não entram: ${ignoradas}.`));
    if (r.ja_importado_centavos > 0) {
      item.append(criar('p', 'dica', `Substitui ${centavosParaReais(r.ja_importado_centavos)} já importados nesse período.`));
    }
    return item;
  }

  $('importar-arquivos').addEventListener('change', async (evento) => {
    const escolhidos = [...evento.target.files];
    $('importar-previa').hidden = true;
    mostrarErros($('erro-importar'), []);
    if (escolhidos.length === 0) return;

    $('importar-situacao').textContent = 'Lendo os arquivos…';
    try {
      arquivosParaImportar = await Promise.all(escolhidos.map(async (arquivo) => ({
        nome: arquivo.name,
        conteudo_base64: paraBase64(await arquivo.arrayBuffer()),
      })));
      const { corpo } = await Api.chamar('POST', '/vendas-maquininhas/previa', { arquivos: arquivosParaImportar });
      $('importar-lista').replaceChildren(...corpo.relatorios.map(itemDaPrevia));
      $('importar-situacao').textContent = 'Confira antes de importar:';
      $('importar-previa').hidden = false;
    } catch (erro) {
      arquivosParaImportar = [];
      $('importar-situacao').textContent = '';
      mostrarErros($('erro-importar'), problemasDoErro(erro));
    }
  });

  $('importar-cancelar').addEventListener('click', limparImportacao);

  $('form-importar').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (arquivosParaImportar.length === 0) return;
    await enquantoSalva(evento.target, async () => {
      try {
        const { corpo } = await Api.chamar('POST', '/vendas-maquininhas', { arquivos: arquivosParaImportar });
        const total = corpo.relatorios.reduce((soma, r) => soma + r.bruto_centavos, 0);
        const quantos = corpo.relatorios.length === 1 ? '1 relatório' : `${corpo.relatorios.length} relatórios`;
        mostrarAviso(`${quantos} importado(s) ✓ Vendas: ${centavosParaReais(total)}`);
        limparImportacao();
        await carregarCaixa();
      } catch (erro) {
        mostrarErros($('erro-importar'), problemasDoErro(erro));
      }
    });
  });

  // ---------- Importar extrato do banco ----------

  let extratoAtual = null; // { arquivo, previa }: o arquivo vai de novo na confirmação
  const ORIGENS_EXTRATO = { memoria: 'lembrado', valor: 'mesmo valor da conta', regra: 'sugestão' };
  const dataCurta = (iso) => dataParaBr(iso).slice(0, 5);

  function limparExtrato() {
    extratoAtual = null;
    $('form-extrato').reset();
    $('extrato-previa').hidden = true;
    $('extrato-situacao').textContent = '';
    mostrarErros($('erro-extrato'), []);
  }

  function textoDoLancamento(item) {
    const texto = criar('div', 'produto-texto');
    texto.append(
      criar('span', 'produto-descricao', item.historico),
      criar('span', 'dica', `${dataCurta(item.data)} · ${centavosParaReais(Math.abs(item.valor_centavos))}`
        + `${item.sugestao.origem ? ` · ${ORIGENS_EXTRATO[item.sugestao.origem]}` : ''}`),
    );
    if (item.sugestao.alerta) texto.append(criar('span', 'alerta-extrato', item.sugestao.alerta));
    return texto;
  }

  // O que fazer com uma saída: pagar uma conta a pagar, virar despesa de uma categoria ou ignorar.
  function seletorDaSaida(item, contas) {
    const select = criar('select', 'item-categoria');
    select.setAttribute('aria-label', `O que é: ${item.historico}`);
    select.append(new Option('Escolha o que é', ''));
    if (contas.length) {
      const grupo = document.createElement('optgroup');
      grupo.label = 'Pagamento de conta a pagar';
      for (const c of contas) {
        const valor = c.valor_centavos == null ? 'valor a informar' : centavosParaReais(c.valor_centavos);
        grupo.append(new Option(`${c.descricao} (${valor})`, `conta|${c.tipo}|${c.id}`));
      }
      select.append(grupo);
    }
    for (const tipo of Object.keys(CATEGORIAS)) {
      const grupo = document.createElement('optgroup');
      grupo.label = `Despesa: ${NOMES_DOS_TIPOS[tipo]}`;
      for (const categoria of CATEGORIAS[tipo]) grupo.append(new Option(categoria, `despesa|${tipo}|${categoria}`));
      select.append(grupo);
    }
    select.append(new Option('Ignorar (já lançado ou não é despesa)', 'ignorar'));

    const s = item.sugestao;
    if (s.acao === 'pagar_conta') select.value = `conta|${s.conta.tipo}|${s.conta.id}`;
    else if (s.acao === 'despesa') select.value = `despesa|${s.tipo}|${s.categoria}`;
    else if (s.acao === 'ignorar') select.value = 'ignorar';
    select.dataset.indice = item.indice;
    return select;
  }

  function mostrarPreviaExtrato(previa) {
    const resumo = [
      `${previa.arquivo} · ${dataCurta(previa.periodo.inicio)} a ${dataCurta(previa.periodo.fim)} · ${previa.lancamentos} lançamentos`,
      `Pix recebidos (vendas): ${previa.vendas.quantidade}, ${centavosParaReais(previa.vendas.total_centavos)}`,
    ];
    if (previa.maquininha) resumo.push(`Repasses das maquininhas: ${previa.maquininha} (não entram: já vêm dos relatórios)`);
    if (previa.ja_importados) resumo.push(`Já importados antes: ${previa.ja_importados} (ficam de fora)`);
    const trocados = previa.pix_por_dia.filter((d) => d.antes_centavos > 0 && d.antes_centavos !== d.depois_centavos);
    if (trocados.length) {
      resumo.push(`Pix na conta digitado que será trocado pelo do extrato: ${trocados
        .map((d) => `${dataCurta(d.data)} ${centavosParaReais(d.antes_centavos)} → ${centavosParaReais(d.depois_centavos)}`).join('; ')}`);
    }
    $('extrato-resumo').replaceChildren(...resumo.map((t) => criar('li', 'item-previa', t)));

    const entradasParaConferir = previa.itens.filter((i) => i.valor_centavos > 0
      && ['venda', 'nao_e_venda'].includes(i.sugestao.acao) && (i.sugestao.alerta || i.sugestao.origem));
    $('extrato-bloco-pix').hidden = entradasParaConferir.length === 0;
    $('extrato-pix').replaceChildren(...entradasParaConferir.map((item) => {
      const li = criar('li', 'item-extrato');
      const rotulo = criar('label', 'marcar-extrato');
      const caixa = criar('input');
      caixa.type = 'checkbox';
      caixa.checked = item.sugestao.acao === 'nao_e_venda';
      caixa.dataset.indice = item.indice;
      rotulo.append(caixa, document.createTextNode(' Não é venda'));
      li.append(textoDoLancamento(item), rotulo);
      return li;
    }));

    const saidas = previa.itens.filter((i) => i.valor_centavos < 0);
    $('extrato-bloco-saidas').hidden = saidas.length === 0;
    $('extrato-saidas').replaceChildren(...saidas.map((item) => {
      const li = criar('li', 'item-extrato');
      li.append(textoDoLancamento(item), seletorDaSaida(item, previa.contas));
      return li;
    }));
  }

  // Decisões da tela: os Pix conferidos e o que foi escolhido em cada saída.
  function decisoesDoExtrato() {
    const decisoes = [];
    for (const caixa of $('extrato-pix').querySelectorAll('input[type=checkbox]')) {
      decisoes.push({ indice: Number(caixa.dataset.indice), acao: caixa.checked ? 'nao_e_venda' : 'venda' });
    }
    const faltando = [];
    for (const select of $('extrato-saidas').querySelectorAll('select')) {
      const indice = Number(select.dataset.indice);
      const [acao, a, b] = select.value.split('|');
      if (!select.value) faltando.push(select.getAttribute('aria-label').replace('O que é: ', ''));
      else if (acao === 'conta') decisoes.push({ indice, acao: 'pagar_conta', conta_tipo: a, conta_id: Number(b) });
      else if (acao === 'despesa') decisoes.push({ indice, acao: 'despesa', tipo: a, categoria: b });
      else decisoes.push({ indice, acao: 'ignorar' });
    }
    return { decisoes, faltando };
  }

  $('extrato-arquivo').addEventListener('change', async (evento) => {
    const [arquivo] = evento.target.files;
    $('extrato-previa').hidden = true;
    mostrarErros($('erro-extrato'), []);
    if (!arquivo) return;

    $('extrato-situacao').textContent = 'Lendo o extrato…';
    try {
      const enviado = { nome: arquivo.name, conteudo_base64: paraBase64(await arquivo.arrayBuffer()) };
      const { corpo } = await Api.chamar('POST', '/extrato/previa', { arquivo: enviado });
      extratoAtual = { arquivo: enviado, previa: corpo };
      mostrarPreviaExtrato(corpo);
      $('extrato-situacao').textContent = corpo.itens.length ? 'Confira antes de importar:' : 'Tudo deste extrato já foi importado.';
      $('extrato-previa').hidden = corpo.itens.length === 0;
    } catch (erro) {
      extratoAtual = null;
      $('extrato-situacao').textContent = '';
      mostrarErros($('erro-extrato'), problemasDoErro(erro));
    }
  });

  $('extrato-cancelar').addEventListener('click', limparExtrato);

  $('form-extrato').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!extratoAtual) return;
    const { decisoes, faltando } = decisoesDoExtrato();
    if (faltando.length) {
      mostrarErros($('erro-extrato'), faltando.map((h) => `Escolha o que é: ${h}`));
      return;
    }
    mostrarErros($('erro-extrato'), []);
    await enquantoSalva(evento.target, async () => {
      try {
        const { corpo } = await Api.chamar('POST', '/extrato', { arquivo: extratoAtual.arquivo, decisoes });
        mostrarAviso(`Extrato importado ✓ Pix de ${corpo.dias_com_pix} dia(s): ${centavosParaReais(corpo.vendas.total_centavos)}`
          + ` · ${corpo.contas_pagas} conta(s) paga(s) · ${corpo.despesas_criadas} despesa(s)`);
        limparExtrato();
        await carregarCaixa();
      } catch (erro) {
        mostrarErros($('erro-extrato'), problemasDoErro(erro));
      }
    });
  });

  // ---------- Importar fatura do cartão (PDF) ----------

  let faturaPdf = null; // { arquivo, previa }
  const OUTRO_CARTAO = 'outro';

  function limparFaturaPdf() {
    faturaPdf = null;
    $('form-fatura-pdf').reset();
    $('fatura-pdf-revisao').hidden = true;
    $('fatura-pdf-situacao').textContent = '';
    mostrarErros($('erro-fatura-pdf'), []);
  }

  function seletorDaCompra(compra) {
    const select = criarSeletorCategoria();
    select.options[0].text = 'Escolha a categoria';
    select.append(new Option('Ignorar (já lançada antes)', 'ignorar'));
    select.setAttribute('aria-label', `Categoria de ${compra.descricao}`);
    const s = compra.sugestao;
    if (s?.acao === 'despesa') select.value = `${s.tipo}|${s.categoria}`;
    else if (s?.acao === 'ignorar') select.value = 'ignorar';
    select.dataset.indice = compra.indice;
    return select;
  }

  function mostrarCompras(compras) {
    $('fatura-pdf-compras').replaceChildren(...compras.map((c) => {
      const li = criar('li', 'item-extrato');
      const texto = criar('div', 'produto-texto');
      const parcela = c.parcela ? ` · parcela ${c.parcela.numero}/${c.parcela.total}` : '';
      const origem = c.sugestao?.origem ? ` · ${ORIGENS_EXTRATO[c.sugestao.origem] ?? 'IA'}` : '';
      texto.append(
        criar('span', 'produto-descricao', c.descricao),
        criar('span', 'dica', `${dataCurta(c.data)} · ${centavosParaReais(c.valor_centavos)}${parcela}${origem}`),
      );
      li.append(texto, seletorDaCompra(c));
      return li;
    }));
    const semCategoria = compras.filter((c) => !c.sugestao).length;
    $('fatura-pdf-ia').hidden = !iaLigada || semCategoria === 0;
  }

  function mostrarPreviaFatura(p) {
    const resumo = [
      `${p.banco} · vence ${dataParaBr(p.vencimento)} · total ${centavosParaReais(p.total_centavos)}`,
      `${p.compras.length} compra(s) para importar: ${centavosParaReais(p.compras.reduce((s, c) => s + c.valor_centavos, 0))}`,
    ];
    if (p.ja_importadas) resumo.push(`Já importadas antes: ${p.ja_importadas} (ficam de fora)`);
    if (p.creditos) resumo.push(`Pagamentos e estornos: ${p.creditos} (não entram)`);
    resumo.push(p.soma_confere
      ? '✓ A soma das compras confere com o total da fatura.'
      : '⚠ A soma das compras não confere com o total do banco: confira se faltou alguma.');
    $('fatura-pdf-resumo').replaceChildren(...resumo.map((t) => criar('li', 'item-previa', t)));

    const select = $('fatura-pdf-cartao');
    select.replaceChildren(new Option('Escolha o cartão', ''),
      ...p.cartoes.map((c) => new Option(`${c.nome}${c.dia_vencimento ? ` (dia ${c.dia_vencimento})` : ''}`, String(c.id))),
      new Option('Outro cartão (não está nas contas fixas)', OUTRO_CARTAO));
    select.value = p.cartao_sugerido ? String(p.cartao_sugerido) : '';
    $('fatura-pdf-outro').hidden = true;
    mostrarCompras(p.compras);
  }

  $('fatura-pdf-cartao').addEventListener('change', () => {
    $('fatura-pdf-outro').hidden = $('fatura-pdf-cartao').value !== OUTRO_CARTAO;
  });

  $('fatura-pdf-arquivo').addEventListener('change', async (evento) => {
    const [arquivo] = evento.target.files;
    $('fatura-pdf-revisao').hidden = true;
    mostrarErros($('erro-fatura-pdf'), []);
    if (!arquivo) return;
    $('fatura-pdf-situacao').textContent = 'Lendo a fatura…';
    try {
      const enviado = { nome: arquivo.name, conteudo_base64: paraBase64(await arquivo.arrayBuffer()) };
      const { corpo } = await Api.chamar('POST', '/importar-fatura/previa', { arquivo: enviado });
      faturaPdf = { arquivo: enviado, previa: corpo };
      mostrarPreviaFatura(corpo);
      $('fatura-pdf-situacao').textContent = corpo.compras.length ? 'Confira antes de importar:' : 'Todas as compras desta fatura já foram importadas.';
      $('fatura-pdf-revisao').hidden = corpo.compras.length === 0;
    } catch (erro) {
      faturaPdf = null;
      $('fatura-pdf-situacao').textContent = '';
      mostrarErros($('erro-fatura-pdf'), problemasDoErro(erro));
    }
  });

  // A IA sugere a categoria das compras ainda sem categoria (pela descrição, até 40 de uma vez).
  $('fatura-pdf-ia').addEventListener('click', async () => {
    const selects = [...$('fatura-pdf-compras').querySelectorAll('select')].filter((s) => !s.value).slice(0, 40);
    const porIndice = new Map(faturaPdf.previa.compras.map((c) => [c.indice, c]));
    $('fatura-pdf-ia').disabled = true;
    $('fatura-pdf-situacao').textContent = 'A IA está sugerindo as categorias…';
    try {
      const { corpo } = await Api.chamar('POST', '/ia/classificar-produtos', {
        produtos: selects.map((s) => ({ numero: Number(s.dataset.indice) + 1, descricao: porIndice.get(Number(s.dataset.indice)).descricao })),
      });
      for (const { numero, tipo, categoria } of corpo.sugestoes) {
        const select = selects.find((s) => Number(s.dataset.indice) === numero - 1);
        if (select) select.value = `${tipo}|${categoria}`;
      }
      $('fatura-pdf-situacao').textContent = `A IA sugeriu ${corpo.sugestoes.length} de ${selects.length}. Confira antes de importar.`;
    } catch (erro) {
      $('fatura-pdf-situacao').textContent = '';
      mostrarErros($('erro-fatura-pdf'), problemasDoErro(erro));
    } finally {
      $('fatura-pdf-ia').disabled = false;
    }
  });

  $('fatura-pdf-cancelar').addEventListener('click', limparFaturaPdf);

  $('form-fatura-pdf').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!faturaPdf) return;
    const problemas = [];
    const escolhido = $('fatura-pdf-cartao').value;
    const destino = escolhido === OUTRO_CARTAO ? { cartao: $('fatura-pdf-outro').value.trim() } : { conta_fixa_id: Number(escolhido) };
    if (!escolhido || (escolhido === OUTRO_CARTAO && !destino.cartao)) problemas.push('Diga de qual cartão é a fatura');
    const decisoes = [];
    for (const select of $('fatura-pdf-compras').querySelectorAll('select')) {
      const indice = Number(select.dataset.indice);
      if (!select.value) problemas.push(`Escolha a categoria: ${select.getAttribute('aria-label').replace('Categoria de ', '')}`);
      else if (select.value === 'ignorar') decisoes.push({ indice, acao: 'ignorar' });
      else {
        const [tipo, categoria] = select.value.split('|');
        decisoes.push({ indice, acao: 'despesa', tipo, categoria });
      }
    }
    mostrarErros($('erro-fatura-pdf'), problemas.slice(0, 8));
    if (problemas.length) return;

    await enquantoSalva(evento.target, async () => {
      try {
        const { corpo } = await Api.chamar('POST', '/importar-fatura', { arquivo: faturaPdf.arquivo, ...destino, decisoes });
        mostrarAviso(`Fatura importada ✓ ${corpo.despesas_criadas} despesa(s) no ${corpo.cartao} · ${corpo.conta}`);
        limparFaturaPdf();
      } catch (erro) {
        mostrarErros($('erro-fatura-pdf'), problemasDoErro(erro));
      }
    });
  });

  // ---------- Início ----------

  // Data de hoje no topo, por extenso (ex.: "quinta-feira, 3 de dezembro").
  $('hoje-texto').textContent = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long',
  });

  Api.aoPerderLogin = () => mostrarLogin('Seu login expirou. Entre de novo.');
  prepararFormDespesa();

  if (Api.estaLogado()) {
    mostrarSistema();
  } else {
    mostrarLogin();
  }
})();
