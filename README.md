# 💰 Caixa em Dia

[![Testes](https://github.com/Letslets2/caixa-em-dia/actions/workflows/testes.yml/badge.svg)](https://github.com/Letslets2/caixa-em-dia/actions/workflows/testes.yml)

Controle financeiro simples para pequenos comércios: contas a pagar, caixa do dia e lucro do mês, com uma IA local que lança despesas por frase, explica o mês e responde perguntas sobre as finanças.

Criado para o comércio da minha família, que não tinha controle das contas e não sabia dizer se estava lucrando. O maior prejuízo vinha de contas esquecidas. Por isso o sistema precisa ser simples a ponto de ser usado no celular por quem não é da área de tecnologia.

**Situação:** funcional e testado (217 testes automáticos, rodando no GitHub a cada envio). O próximo passo é colocar em uso no comércio.

## Destaques

- **Contas a pagar em primeiro lugar**: boletos e faturas pendentes, com o que está vencido ou vence em até 7 dias em destaque.
- **Lucro do mês de verdade**: entradas (caixa do dia) menos saídas por categoria, pelo regime de competência.
- **IA que roda no próprio computador** (Ollama + Qwen 3 de 4B), com os dados financeiros sem sair da máquina:
  - **Preencher com IA**: "comprei 340 de carne no frigorífico, boleto pra dia 15" vira um formulário preenchido para conferir.
  - **Explicar o mês**: o sistema calcula os números e a IA escreve 2 ou 3 frases simples, conferidas valor por valor.
  - **Agente de perguntas**: "quanto gastei com bebida no mês passado?". A IA escolhe ferramentas só de leitura, o sistema executa e a resposta é conferida.
- **IA medida com números**: avaliações próprias com casos de resposta conhecida. Preencher com IA: 13 de 15 frases certas e 100% nos valores. Agente: 10 de 11 perguntas certas e a ferramenta certa em todas.
- **O sistema funciona sem a IA**: com o Ollama desligado, as funções de IA somem da tela e o resto continua igual.

## Telas

Feitas primeiro para o celular. Prints do modo demonstração, com **dados fictícios**.

| Contas a pagar | Lançar despesa | Caixa do dia | Resumo do mês |
|---|---|---|---|
| ![Contas a pagar](docs/prints/contas.png) | ![Lançar despesa](docs/prints/lancar.png) | ![Caixa do dia](docs/prints/caixa.png) | ![Resumo do mês](docs/prints/resumo.png) |

| Preencher com IA | Explicar o mês | Perguntar (agente) |
|---|---|---|
| ![Preencher com IA](docs/prints/preencher-ia.png) | ![Explicar o mês](docs/prints/explicar-mes.png) | ![Perguntar](docs/prints/perguntar.png) |

## Como a IA é usada

As três funções seguem as mesmas regras:

1. **A IA extrai e escreve; o código calcula e confere.** Datas, centavos, totais e comparações são feitos em JavaScript. A IA nunca faz conta.
2. **Formato de resposta fixo.** O Ollama recebe um JSON Schema e o modelo é obrigado a responder exatamente nesse formato, com opções limitadas às do sistema. A temperatura 0 deixa as respostas previsíveis.
3. **Nada é salvo pela IA.** Ela preenche o formulário e quem confere e salva é a pessoa. O agente só tem ferramentas de leitura.
4. **Toda resposta com números é conferida.** Cada valor em R$ precisa ter vindo do sistema. Se a IA errar um, a resposta é recusada ou trocada por um texto montado pelo código.
5. **Medida com avaliações, não com "parece bom".** `npm run avaliar-ia` e `npm run avaliar-agente` rodam casos com resposta conhecida contra o modelo real e mostram o acerto e o tempo. Foi assim que o modelo de 4B foi escolhido no lugar do de 1,7B, que era 3 vezes mais rápido mas inventava dados.

**O agente por dentro:**

```
pergunta → IA escolhe a ferramenta → código confere os parâmetros e executa
         → resultado volta para a IA → (até 3 consultas) → resposta
         → código confere os valores → resposta aprovada ou recusada → registro
```

Ferramentas: `resumo_do_mes`, `contas_a_pagar` e `buscar_despesas`. Cada pergunta fica registrada (`GET /ia/registros`) com as ferramentas, os parâmetros, o tempo de cada passo e se a resposta foi aprovada.

## Tecnologias

- **Node.js + Express**: API REST
- **SQLite** (via libSQL): banco de dados
- **HTML, CSS e JavaScript puro**: tela mobile-first servida pelo próprio Express, sem framework
- **bcrypt + JWT**: senha de acesso guardada só como hash e login por token
- **Ollama + Qwen 3 (4B)**: IA local, rodando no processador de um notebook comum
- **Jest + supertest**: testes de unidade e de integração
- **GitHub Actions**: roda os testes automaticamente a cada envio, no Node 20 e 22 (CI)

## Arquitetura

O código é organizado em camadas, cada uma com uma responsabilidade:

```
Rota        → recebe a requisição HTTP e devolve a resposta
Serviço     → regras do negócio e validação
Repositório → acesso ao banco (todo o SQL fica aqui)
```

```
src/
  app.js, server.js   montagem da API / liga o servidor
  rotas/              HTTP de cada parte
  servicos/           regras do negócio (inclusive o serviço de IA)
  repositorios/       SQL
  ia/                 provedor do Ollama, prompts, conferências, agente e ferramentas
public/               a tela (HTML, CSS e JS puro)
scripts/              senha (gerar-hash), modo demonstração e avaliações da IA
tests/                testes de integração (API) e de unidade
```

Erros são tratados em um único lugar: validação responde **400**, falta de login **401**, recurso inexistente **404**, conflito **409**, excesso de tentativas de login **429**, IA indisponível **503** e falhas inesperadas **500**, sem expor detalhes internos.

## Como rodar

Requisitos: Node.js 20.12 ou superior.

```bash
npm install
npm run gerar-hash   # pede a senha de acesso e cria o arquivo .env
npm run dev
npm test             # roda os testes
```

Abra `http://localhost:3000` no navegador (ou no celular, pelo IP do computador na mesma rede Wi-Fi). Para conferir se a API está no ar: `GET /health`. Sem a senha configurada, o servidor não sobe.

**Modo demonstração** (banco separado, recriado a cada vez com um mês de dados fictícios; porta 3001, senha `demonstracao`):

```bash
npm run demo
```

**IA (opcional):** instale o [Ollama](https://ollama.com) e baixe o modelo. Com o Ollama ligado, aparecem o campo "Escreva do seu jeito" na aba Lançar e a aba Perguntar. "Explicar o mês" funciona sempre: sem IA, usa um texto montado pelo sistema.

```bash
ollama pull qwen3:4b
```

Para usar outro modelo ou outro endereço, defina `OLLAMA_MODELO` e `OLLAMA_URL` no `.env`.

**Avaliações da IA** (precisam do Ollama ligado; não rodam no CI). Passe outro modelo para comparar:

```bash
npm run avaliar-ia                 # 15 frases: acerto por campo, tempo e erros
npm run avaliar-ia -- qwen3:1.7b
npm run avaliar-agente             # 11 perguntas sobre um banco fictício: ferramenta, filtros, valores
```

## Acesso

O comércio tem uma senha de acesso. `POST /login` com `{ "senha": "..." }` devolve um token válido por 30 dias, que deve ir em todas as outras requisições no cabeçalho `Authorization: Bearer <token>`. Só `/health` e `/login` são abertas. Depois de 5 senhas erradas em 15 minutos, o login fica bloqueado temporariamente.

## Rotas

| Método | Rota | Descrição |
|---|---|---|
| GET | `/health` | Verifica se a API está no ar (aberta) |
| POST | `/login` | Troca a senha por um token de acesso (aberta) |
| POST | `/despesas` | Cadastra uma despesa |
| GET | `/despesas?status=pendente\|paga` | Lista as despesas, com filtro opcional |
| GET | `/despesas/:id` | Mostra uma despesa |
| PATCH | `/despesas/:id/pagar` | Marca um boleto como pago |
| DELETE | `/despesas/:id` | Apaga uma despesa |
| PUT | `/fechamentos/:data` | Registra ou corrige o caixa do dia (cartão, Pix e dinheiro) |
| GET | `/fechamentos?mes=AAAA-MM` | Lista os fechamentos do mês |
| GET | `/resumo?mes=AAAA-MM` | Entradas, saídas por categoria e lucro do mês |
| POST | `/faturas` | Cadastra a fatura de um cartão (lembrete de pagamento) |
| GET | `/faturas?status=pendente\|paga` | Lista as faturas, em ordem de vencimento |
| GET | `/faturas/:id` | Mostra uma fatura |
| PATCH | `/faturas/:id/pagar` | Marca uma fatura como paga |
| DELETE | `/faturas/:id` | Apaga uma fatura |
| GET | `/contas-a-pagar` | Boletos e faturas pendentes, com vencidas e próximas do vencimento em destaque |
| GET | `/ia/status` | Diz se a IA está ligada e qual modelo usa |
| POST | `/ia/interpretar` | Transforma uma frase (`{ "texto": "gás 125 no pix" }`) numa proposta de despesa ou fatura, sem salvar |
| GET | `/ia/resumo?mes=AAAA-MM` | Explica o mês em 2 ou 3 frases simples (texto da IA conferido, ou texto padrão) |
| POST | `/ia/perguntar` | Agente: responde uma pergunta (`{ "pergunta": "quanto gastei com bebida em novembro?" }`) consultando o sistema |
| GET | `/ia/registros?limite=20` | O que o agente fez em cada pergunta: ferramentas, parâmetros, tempo e situação |

Exemplo de despesa:

```json
{
  "descricao": "Carne e frango",
  "categoria": "Alimentos",
  "estabelecimento": "Distribuidora Exemplo",
  "valor_centavos": 120000,
  "forma_pagamento": "boleto",
  "vencimento": "2026-12-15"
}
```

**Regras:** boleto nasce pendente; dinheiro, Pix e cartão nascem pagos. Valores em centavos e datas no formato AAAA-MM-DD.

**Lucro do mês** = entradas (fechamentos de caixa) − saídas (despesas pela data da compra). Pode ser negativo. Faturas de cartão não entram no lucro.

**Contas a pagar:** cada conta vem com os dias até o vencimento e uma situação: `vencida` (já passou), `vence_em_breve` (de hoje até 7 dias) ou `em_dia`.

**Preencher com IA:** a resposta traz a `proposta` (os campos do formulário), `avisos` (o que faltou, ex.: "Escolha a categoria") e `metricas` (modelo, tempo e tokens).

**Explicar o mês:** o campo `fonte` diz se o texto veio da IA (`ia`) ou do sistema (`padrao`), e `motivo` explica por quê (IA desligada, texto recusado ou mês sem lançamentos).

**Agente:** `aprovada` diz se a resposta passou na conferência e `ferramentas_usadas` lista o que foi consultado. Os registros guardam horários em UTC.

## Decisões técnicas

### Dados e regras do negócio

- **Valores em centavos (inteiros)**: evita erros de ponto flutuante do JavaScript (`0.1 + 0.2 !== 0.3`).
- **Datas no padrão ISO (AAAA-MM-DD)**: ficam em ordem cronológica e são fáceis de filtrar por mês; o formato brasileiro aparece só na tela.
- **Lucro por regime de competência**: a compra no cartão conta no mês em que foi feita; a fatura é só um lembrete de pagamento, para não contar duas vezes.
- **Fechamento com PUT na data**: cada dia tem um único fechamento; enviar de novo corrige em vez de duplicar (idempotência).
- **Total do caixa calculado, não guardado**: evita que o total fique diferente da soma de cartão, Pix e dinheiro.
- **Contas a pagar com `UNION ALL`**: boletos e faturas ficam em tabelas diferentes, mas o banco junta e ordena as duas numa lista só.
- **Diferença de dias em UTC**: no horário local um dia pode ter 23 ou 25 horas (horário de verão), o que faria a conta errar por um dia.
- **Data de hoje como parâmetro**: a regra de "vencida / vence em breve" recebe a data de hoje, então os testes simulam qualquer dia, inclusive os limites (0, 7 e 8 dias).
- **SQLite**: o sistema é usado por poucas pessoas em um comércio pequeno; não exige servidor de banco e simplifica testes e deploy. Como o SQL está isolado no repositório, migrar para MySQL ou PostgreSQL mexeria só nessa camada.

### Arquitetura e testes

- **`app.js` separado de `server.js`**: o `app.js` define as rotas e o `server.js` só liga o servidor. Assim os testes usam a API sem abrir uma porta de rede.
- **Dependências injetadas**: o app recebe o banco e o provedor de IA de fora. Os testes usam um banco em memória e um provedor de IA falso, rápidos e sem tocar nos dados reais nem precisar de IA instalada.
- **CI no Node 20 e 22**: garante que o código no GitHub sempre passa nos testes, nas duas versões suportadas.

### Segurança

- **Senha só como hash bcrypt**: o sistema nunca guarda a senha. O bcrypt é lento de propósito e usa salt, o que torna inviável descobrir a senha a partir do hash.
- **Login por token JWT**: a API não guarda sessões; o token é assinado com um segredo do servidor, vale 30 dias (para não pedir senha toda hora no celular) e o algoritmo é fixado na verificação.
- **Segredos fora do código**: hash e segredo ficam no `.env` (fora do Git); o repositório só tem o `.env.example`. Sem configuração, o servidor se recusa a subir (falha cedo) em vez de ficar aberto.
- **Limite de tentativas no login**: dificulta adivinhar a senha testando várias.
- **Proteção contra XSS**: textos digitados entram na página só com `textContent` (nunca `innerHTML`) e o cabeçalho Content-Security-Policy só permite scripts do próprio servidor.
- **Dados reais fora do repositório**: o banco local fica no `.gitignore`; exemplos e prints usam dados fictícios.

### Tela

- **Sem framework**: são poucas telas e o Express já entrega os arquivos; sem etapa de build e sem segundo deploy. O CSS é escrito primeiro para o celular.
- **Reais para centavos pelo texto**: "340,50" é separado na vírgula e vira 34050, sem multiplicar por 100 (em ponto flutuante, 0,29 × 100 dá 28,999...). As funções de formato rodam no navegador e nos testes do Jest.

### IA

- **IA local (Ollama)**: os dados financeiros não saem do computador e não há custo por uso. A troca é a velocidade: 20 a 60 segundos por resposta no processador.
- **Provedor de IA como interface**: o serviço depende de `gerarJSON` e `estaDisponivel`, não do Ollama; trocar de provedor mexe num arquivo só.
- **Conferência contra alucinação**: no "Explicar o mês", o texto só é aceito se cada valor e porcentagem citados estiverem entre os calculados, se não trocar lucro por prejuízo e se não chamar de parcial um mês completo (ou o contrário).
- **Agente com laço próprio em JSON Schema**: o "tool calling" nativo do Ollama fez o qwen3:4b pensar em voz alta mesmo com `think: false` (quase 5 minutos numa pergunta). Com cada passo em formato fixo (`usar_ferramenta` ou `responder`), a pergunta leva cerca de 45 segundos. O conceito é o mesmo: a IA decide, o código executa.
- **Filtros que a pergunta não pediu são descartados**: nos testes com o modelo real, a IA inventou um filtro de lugar ("bar do dono"), a busca voltou vazia e a resposta dizia "você não gastou com bebidas", com números verdadeiros para o filtro errado. Agora o código só mantém a categoria ou o lugar se a pergunta falar dele.
- **Totais já somados nas ferramentas**: para "onde comprei mais?", a ferramenta devolve o total por lugar e por categoria; a IA compara, mas não soma.
- **O obrigatório fica no código, não no prompt**: quando o mês ainda está em andamento, o código garante que a resposta diga que os números são parciais, mesmo que a IA esqueça.
- **Registros (observabilidade)**: cada pergunta ao agente guarda as ferramentas, os parâmetros, o tempo de cada passo e se a resposta foi aprovada, para entender e corrigir o que ele faz.

## Como usei IA no desenvolvimento

Desenvolvi o projeto com a ajuda de um assistente de programação com IA (Claude Code), como num trabalho em dupla:

- Cada etapa começava com o plano explicado, e só seguia depois da minha aprovação.
- Revisei, testei e aprovei cada commit. Nada foi enviado sem passar pelos testes automáticos e pelo meu ok.
- As regras do negócio vieram das conversas com meus pais e da minha experiência no atendimento do comércio: as categorias de despesa, as formas de pagamento, o caixa do dia e o tratamento das faturas dos cartões.
- Ao fim de cada etapa, fiz um resumo de estudo para entender e conseguir explicar as decisões técnicas.

## Limitações conhecidas

- **Velocidade da IA**: de 20 a 60 segundos por resposta, porque o modelo roda no processador. Uma placa de vídeo ou um modelo na nuvem deixariam bem mais rápido, ao custo de privacidade ou dinheiro.
- **A IA depende do computador ligado**: o Ollama roda no notebook. O resto do sistema funciona sem ela.
- **Agente ao listar contas**: às vezes cita a conta e o vencimento, mas não o valor.
- **Um único acesso**: uma senha para o comércio, sem usuários separados (suficiente para um negócio familiar).
