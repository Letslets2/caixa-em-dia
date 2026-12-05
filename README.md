# 💰 Caixa em Dia

[![Testes](https://github.com/Letslets2/caixa-em-dia/actions/workflows/testes.yml/badge.svg)](https://github.com/Letslets2/caixa-em-dia/actions/workflows/testes.yml)

Controle financeiro simples para pequenos comércios: contas a pagar, caixa do dia e lucro do mês.

Criado para o comércio da minha família, que hoje não tem nenhum controle das contas e não sabe dizer se está lucrando. O sistema precisa ser simples a ponto de ser usado no celular por quem não é da área de tecnologia.

> 🚧 **Em desenvolvimento.** Este README é atualizado a cada etapa.

## Telas

Feitas primeiro para o celular. Prints do modo demonstração, com **dados fictícios**.

| Contas a pagar | Lançar despesa | Caixa do dia | Resumo do mês |
|---|---|---|---|
| ![Contas a pagar](docs/prints/contas.png) | ![Lançar despesa](docs/prints/lancar.png) | ![Caixa do dia](docs/prints/caixa.png) | ![Resumo do mês](docs/prints/resumo.png) |

## Tecnologias

- **Node.js + Express**: API REST
- **SQLite** (via libSQL): banco de dados
- **HTML, CSS e JavaScript puro**: tela mobile-first servida pelo próprio Express, sem framework
- **bcrypt + JWT**: senha de acesso guardada só como hash e login por token
- **Jest + supertest**: testes de unidade e de integração
- **GitHub Actions**: roda os testes automaticamente a cada envio (CI)
- **Ollama + Qwen 3 (4B)**: IA que roda no próprio computador, para lançar despesas escrevendo uma frase

## Arquitetura

O código é organizado em camadas, cada uma com uma responsabilidade:

```
Rota        → recebe a requisição HTTP e devolve a resposta
Serviço     → regras do negócio e validação
Repositório → acesso ao banco (todo o SQL fica aqui)
```

Erros são tratados em um único lugar: validação responde **400**, falta de login **401**, recurso inexistente **404**, conflito **409**, excesso de tentativas de login **429**, IA indisponível **503** e falhas inesperadas **500**, sem expor detalhes internos.

## Como rodar

Requisitos: Node.js 20.12 ou superior.

```bash
npm install
npm run gerar-hash   # pede a senha de acesso e cria o arquivo .env
npm run dev
```

Abra `http://localhost:3000` no navegador (ou no celular, pelo IP do computador na mesma rede Wi-Fi). Para conferir se a API está no ar: `GET /health`. Sem a senha configurada, o servidor não sobe.

**Modo demonstração** (banco separado, recriado a cada vez com um mês de dados fictícios; porta 3001, senha `demonstracao`):

```bash
npm run demo
```

**IA (opcional):** instale o [Ollama](https://ollama.com) e baixe o modelo. Com o Ollama ligado, aparece na aba Lançar o campo "Escreva do seu jeito". Sem ele, o sistema funciona normalmente e o campo fica escondido.

```bash
ollama pull qwen3:4b
```

Para usar outro modelo ou outro endereço, defina `OLLAMA_MODELO` e `OLLAMA_URL` no `.env`.

**Avaliação da IA** (precisa do Ollama ligado; não roda no CI): 15 frases com a resposta esperada, mostrando o acerto por campo, o tempo e os erros. Passe outro modelo para comparar.

```bash
npm run avaliar-ia
npm run avaliar-ia -- qwen3:1.7b
```

**Avaliação do agente** (também precisa do Ollama): monta um banco na memória com dados fictícios conhecidos e faz 11 perguntas, conferindo a ferramenta escolhida, os filtros, os valores da resposta e se ela foi aprovada.

```bash
npm run avaliar-agente
```

## Acesso

O comércio tem uma senha de acesso. `POST /login` com `{ "senha": "..." }` devolve um token válido por 30 dias, que deve ir em todas as outras requisições no cabeçalho `Authorization: Bearer <token>`. Só `/health` e `/login` são abertas. Depois de 5 senhas erradas em 15 minutos, o login fica bloqueado temporariamente.

```bash
npm test
```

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
| GET | `/ia/resumo?mes=AAAA-MM` | Explica o mês em 2 ou 3 frases simples (texto da IA conferido, ou texto padrão) |
| POST | `/ia/perguntar` | Agente: responde uma pergunta (`{ "pergunta": "quanto gastei com bebida em novembro?" }`) consultando o sistema |
| GET | `/ia/registros?limite=20` | O que o agente fez em cada pergunta: ferramentas, parâmetros, tempo e situação |
| POST | `/ia/interpretar` | Transforma uma frase (`{ "texto": "gás 125 no pix" }`) numa proposta de despesa ou fatura, sem salvar |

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

**Preencher com IA:** a resposta traz a `proposta` (os campos do formulário), `avisos` (o que faltou, ex.: "Escolha a categoria") e `metricas` (modelo, tempo e tokens). Nada é salvo: a pessoa confere na tela e toca em Salvar.

**Explicar o mês:** o sistema calcula os números (lucro, maior gasto, comparação com o mês anterior) e a IA só escreve o texto. Todo valor em reais e toda porcentagem do texto são conferidos com os números calculados; se a IA errar um, ou estiver desligada, a resposta usa um texto montado pelo próprio sistema. O campo `fonte` diz qual foi usado (`ia` ou `padrao`).

**Agente de perguntas:** a IA escolhe, passo a passo, qual ferramenta usar (`resumo_do_mes`, `contas_a_pagar` ou `buscar_despesas`), o sistema executa e devolve o resultado, e a IA escreve a resposta. As ferramentas são só de leitura, têm os parâmetros conferidos e devolvem valores já formatados; a resposta só é aceita se todo valor em R$ tiver vindo de uma ferramenta. No máximo 3 consultas por pergunta. Se a consulta for do mês atual, a resposta sempre diz que os números são parciais. Cada pergunta fica registrada em `registros_ia` (horários em UTC), inclusive as recusadas e as que deram erro. Na tela, a aba Perguntar (que só aparece com a IA ligada) tem sugestões de perguntas para tocar.

**Contas a pagar:** cada conta vem com os dias até o vencimento e uma situação: `vencida` (já passou), `vence_em_breve` (de hoje até 7 dias) ou `em_dia`.

## Planejamento

- [x] Servidor, rota de saúde e testes
- [x] Banco de dados e contas a pagar
- [x] Validação, camadas e tratamento de erros
- [x] Caixa do dia e lucro do mês
- [x] Faturas dos cartões e lista de contas a pagar
- [x] Senha de acesso e testes automáticos no GitHub (CI)
- [x] Tela mobile-first
- [x] Lançamento por texto livre com IA local (Ollama)
- [x] Resumo do mês explicado pela IA, com avaliação da IA
- [x] Agente para perguntas sobre as finanças, com tela (aba Perguntar) e avaliação

## Decisões técnicas

- **`app.js` separado de `server.js`**: o `app.js` define as rotas e o `server.js` só liga o servidor. Assim os testes usam a API sem abrir uma porta de rede.
- **Dados reais fora do repositório**: o banco local fica no `.gitignore`; exemplos e prints usam dados fictícios.
- **Valores em centavos (inteiros)**: evita erros de ponto flutuante do JavaScript (`0.1 + 0.2 !== 0.3`).
- **Datas no padrão ISO (AAAA-MM-DD)**: ficam em ordem cronológica e são fáceis de filtrar por mês; o formato brasileiro aparece só na tela.
- **SQLite**: o sistema é usado por poucas pessoas em um comércio pequeno; não exige servidor de banco e simplifica testes e deploy. Como o SQL está isolado no repositório, migrar para MySQL ou PostgreSQL mexeria só nessa camada.
- **Banco injetado no app**: os testes usam um banco em memória (e um banco falso para simular falhas), sem tocar nos dados reais.
- **Lucro por regime de competência**: a compra no cartão conta no mês em que foi feita; a fatura é só um lembrete de pagamento.
- **Fechamento com PUT na data**: cada dia tem um único fechamento; enviar de novo corrige em vez de duplicar (idempotência).
- **Total do caixa calculado, não guardado**: evita que o total fique diferente da soma de cartão, Pix e dinheiro.
- **Contas a pagar com `UNION ALL`**: boletos e faturas ficam em tabelas diferentes, mas o banco junta e ordena as duas numa lista só.
- **Diferença de dias em UTC**: no horário local um dia pode ter 23 ou 25 horas (horário de verão), o que faria a conta errar por um dia.
- **Senha só como hash bcrypt**: o sistema nunca guarda a senha. O bcrypt é lento de propósito e usa salt, o que torna inviável descobrir a senha a partir do hash.
- **Login por token JWT**: a API não guarda sessões; o token é assinado com um segredo do servidor, vale 30 dias (para não pedir senha toda hora no celular) e o algoritmo é fixado na verificação.
- **Segredos fora do código**: hash e segredo ficam no `.env` (fora do Git); o repositório só tem o `.env.example`. Sem configuração, o servidor se recusa a subir (falha cedo) em vez de ficar aberto.
- **Limite de tentativas no login**: dificulta adivinhar a senha testando várias.
- **CI no Node 20 e 22**: garante que o código no GitHub sempre passa nos testes, nas duas versões suportadas.
- **Tela sem framework**: são poucas telas e o Express já entrega os arquivos; sem etapa de build e sem segundo deploy. O CSS é escrito primeiro para o celular.
- **Reais para centavos pelo texto**: "340,50" é separado na vírgula e vira 34050, sem multiplicar por 100 (em ponto flutuante, 0,29 × 100 dá 28,999...). As funções de formato rodam no navegador e nos testes do Jest.
- **Proteção contra XSS**: textos digitados entram na página só com `textContent` (nunca `innerHTML`) e o cabeçalho Content-Security-Policy só permite scripts do próprio servidor.
- **Data de hoje como parâmetro**: a regra de "vencida / vence em breve" recebe a data de hoje, então os testes simulam qualquer dia, inclusive os limites (0, 7 e 8 dias).
- **IA local (Ollama)**: os dados financeiros não saem do computador e não há custo por uso. O modelo de 4B parâmetros roda no processador de um notebook comum.
- **A IA extrai, o código calcula**: o modelo só separa o que foi dito ("ontem", "dia 15", "340"); datas, centavos e validação são feitos em JavaScript, que não erra conta. Um valor que a IA inventar fora das opções válidas é descartado e vira aviso.
- **Resposta em formato fixo (JSON Schema)**: o Ollama obriga o modelo a responder exatamente no formato pedido, com categorias e formas de pagamento limitadas às opções do sistema. Temperatura 0 deixa a resposta previsível.
- **Humano no circuito**: a IA só preenche o formulário; quem confere e salva é a pessoa.
- **Provedor de IA como interface**: o serviço depende de `gerarJSON` e `estaDisponivel`, não do Ollama. Os testes usam um provedor falso, rápidos e sem IA instalada; trocar de provedor mexe num arquivo só.
- **Conferência contra alucinação**: no "Explicar o mês", o texto da IA só é aceito se cada número citado estiver entre os valores calculados e se não trocar lucro por prejuízo. Caso contrário, entra um texto padrão, sempre correto.
- **Avaliação com casos fixos**: um conjunto de frases com resposta esperada mede a IA com números (acerto por campo e tempo), em vez de "parece bom". Foi assim que o modelo de 4B foi escolhido no lugar do de 1,7B, mais rápido mas que inventava dados.
- **Agente com laço próprio em JSON Schema**: o "tool calling" nativo do Ollama fez o qwen3:4b pensar em voz alta mesmo com `think: false` (quase 5 minutos numa pergunta). Com cada passo em formato fixo (`usar_ferramenta` ou `responder`), a mesma pergunta leva cerca de 50 segundos. O conceito é o mesmo: a IA decide, o código executa.
- **Ferramentas só de leitura**: o agente não tem como salvar, pagar ou apagar nada; o pior que uma resposta errada pode fazer é ser recusada.
- **Filtros que a pergunta não pediu são descartados**: nos testes com o modelo real, a IA inventou um filtro de lugar ("bar do dono"), a busca voltou vazia e a resposta dizia "você não gastou com bebidas", com números verdadeiros para o filtro errado. Agora o código só mantém a categoria ou o lugar se a pergunta falar dele.
- **Totais já somados nas ferramentas**: para "onde comprei mais?", a ferramenta devolve o total por lugar e por categoria; a IA compara, mas não soma.
- **Registros (observabilidade)**: cada pergunta guarda as ferramentas, os parâmetros, o tempo de cada passo e se a resposta foi aprovada, para entender e corrigir o que o agente faz.
- **Avaliação do agente**: 10 de 11 perguntas certas e ferramenta certa em 11 de 11 (qwen3:4b, cerca de 45 s por pergunta). Limitação conhecida: ao listar contas, às vezes a IA cita a conta e o vencimento, mas não o valor.
- **Sistema funciona sem IA**: se o Ollama estiver desligado, a API responde 503 com uma mensagem clara e a tela esconde o campo.
