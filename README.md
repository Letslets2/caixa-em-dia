# Caixa em Dia

[![Testes](https://github.com/Letslets2/caixa-em-dia/actions/workflows/testes.yml/badge.svg)](https://github.com/Letslets2/caixa-em-dia/actions/workflows/testes.yml)

Controle financeiro para pequenos comércios: contas a pagar, fechamento de caixa, importação das vendas das maquininhas e da nota fiscal do mercado, e lucro operacional do mês. Tem uma IA local que lança despesas por frase, classifica produtos, explica o mês e responde perguntas sobre as finanças.

Criado para o comércio da minha família, que não tinha controle das contas e não sabia dizer se estava lucrando. O maior prejuízo vinha de contas esquecidas e de gastos que ninguém anotava. Por isso o sistema tenta dar o mínimo de trabalho: o que já existe em arquivo (relatórios das maquininhas, nota fiscal) é importado, e não digitado.

**Situação:** funcional e testado (377 testes automáticos, rodando no GitHub a cada envio) e em uso com os dados reais do comércio. Próximos passos: conferir se os repasses das maquininhas que caem no extrato batem com as vendas menos as taxas, e um lugar só para importar todos os arquivos.

![Visão geral no notebook](docs/prints/notebook-visao-geral.png)

## Destaques

- **Contas a pagar em primeiro lugar:** boletos, faturas e contas fixas pendentes, com o que está vencido ou vence em até 7 dias em destaque.
- **Contas fixas do mês:** faturas, plano de saúde, condomínio, internet, luz em débito automático... Cadastradas uma vez, o sistema cria a conta de cada mês sozinho (7 dias antes do vencimento). Dá para informar o valor quando chega e marcar como paga.
- **Lucro operacional de verdade, pelo regime de competência:** receitas menos despesas operacionais, inclusive as taxas das maquininhas. Os gastos da casa (retiradas pessoais) ficam separados e só entram no saldo do mês.
- **Importação das vendas das maquininhas (Stone e Getnet):** os relatórios em CSV viram receitas por dia, máquina e forma (débito, crédito, Pix), com a taxa de cada venda. Primeiro uma prévia, depois a confirmação; importar de novo o mesmo período substitui, não duplica.
- **Importação da nota fiscal do mercado (NFC-e):** a página da nota, salva pelo QR code do cupom, vira uma despesa dividida por categoria. Cada produto é classificado pela memória do sistema, pelo código fiscal (NCM) ou, só no que sobrar, pela IA. O que a pessoa corrige, o sistema lembra na próxima nota.
- **Importação do extrato do banco (Santander, Excel ou CSV):** os Pix recebidos viram o Pix na conta de cada dia; as saídas pagam a conta a pagar de mesmo valor ou viram despesas com categoria. O sistema lembra o que cada lançamento é (ex.: um Pix que "não é venda") e importar de novo, ou um extrato que repete dias, não duplica.
- **Importação da fatura do cartão (Itaú e Santander, PDF):** o PDF é lido com a posição de cada texto, para separar as colunas; cada compra vira uma despesa no crédito, com a categoria escolhida (ou lembrada), e o total vira a conta a pagar do cartão. A soma das compras é conferida com o total escrito pelo banco.
- **IA que roda no próprio computador** (Ollama + Qwen 3 de 4B), com os dados financeiros sem sair da máquina:
  - **Preencher com IA:** "comprei 340 de carne no frigorífico, boleto pra dia 28" vira um formulário preenchido para conferir.
  - **Classificar produtos da nota:** só os que a memória e o NCM não resolveram.
  - **Explicar o mês:** o sistema calcula os números e a IA escreve 2 ou 3 frases, conferidas valor por valor.
  - **Assistente:** "quanto gastei com bebida este mês?". A IA escolhe ferramentas só de leitura, o sistema executa e a resposta é conferida.
- **IA medida com números:** avaliações próprias com casos de resposta conhecida. Preencher com IA: 16 de 18 frases certas. Assistente: 11 de 13 perguntas certas e a ferramenta certa em todas.
- **Funciona sem a IA:** com o Ollama desligado, as funções de IA somem da tela e o resto continua igual.
- **Backup diário automático** do banco, guardando as 7 cópias mais recentes. As cópias podem ir para uma pasta do OneDrive (`BACKUP_PASTA`), para ter uma cópia fora do computador; o banco em uso fica fora da pasta sincronizada.

## Telas

Prints do modo demonstração, com **dados fictícios**. No notebook, menu lateral e blocos lado a lado; no celular, barra de abas embaixo.

| Nota fiscal do mercado | Preencher com IA |
|---|---|
| ![Nota fiscal do mercado](docs/prints/notebook-nota-fiscal.png) | ![Preencher com IA](docs/prints/notebook-preencher-ia.png) |

| Extrato do banco | Fatura do cartão em PDF |
|---|---|
| ![Extrato do banco](docs/prints/notebook-extrato.png) | ![Fatura do cartão em PDF](docs/prints/notebook-fatura.png) |

| Fechamento de caixa | Contas a pagar |
|---|---|
| ![Fechamento de caixa](docs/prints/notebook-caixa.png) | ![Contas a pagar](docs/prints/notebook-contas.png) |

| Assistente | Celular: visão geral | Celular: explicar o mês |
|---|---|---|
| ![Assistente](docs/prints/notebook-assistente.png) | ![Visão geral no celular](docs/prints/celular-visao-geral.png) | ![Explicar o mês](docs/prints/celular-explicar.png) |

| Celular: contas | Celular: contas fixas |
|---|---|
| ![Contas no celular](docs/prints/celular-contas.png) | ![Contas fixas no celular](docs/prints/celular-contas-fixas.png) |

## Como a IA é usada

Todas as funções seguem as mesmas regras:

1. **A IA extrai e escreve; o código calcula e confere.** Datas, centavos, totais e comparações são feitos em JavaScript. A IA nunca faz conta.
2. **Formato de resposta fixo.** O Ollama recebe um JSON Schema e o modelo é obrigado a responder exatamente nesse formato, com opções limitadas às do sistema (categorias, formas de pagamento). A temperatura 0 deixa as respostas previsíveis.
3. **Nada é salvo pela IA.** Ela preenche ou sugere, e quem confere e salva é a pessoa. O assistente só tem ferramentas de leitura.
4. **Toda resposta com números é conferida.** Cada valor em R$ precisa ter vindo do sistema. Se a IA errar um, a resposta é recusada ou trocada por um texto montado pelo código.
5. **A IA é a última opção, não a primeira.** Na nota fiscal, a ordem é memória → regra pelo NCM → IA → pessoa. A IA recebe só o número e a descrição dos produtos que sobraram.
6. **Medida com avaliações, não com "parece bom".** `npm run avaliar-ia` e `npm run avaliar-agente` rodam casos com resposta conhecida contra o modelo real e mostram o acerto e o tempo. Foi assim que o modelo de 4B foi escolhido no lugar do de 1,7B, que era 3 vezes mais rápido mas inventava dados.

**O assistente por dentro:**

```
pergunta → IA escolhe a ferramenta → código confere os parâmetros e executa
         → resultado volta para a IA → (até 3 consultas) → resposta
         → código confere os valores → resposta aprovada ou recusada → registro
```

Ferramentas: `resumo_do_mes`, `contas_a_pagar` e `buscar_despesas`. Cada pergunta fica registrada (`GET /ia/registros`) com as ferramentas, os parâmetros, o tempo de cada passo e se a resposta foi aprovada.

## Tecnologias

- **Node.js + Express:** API REST
- **SQLite** (via libSQL): banco de dados
- **HTML, CSS e JavaScript puro:** tela responsiva (celular e notebook) servida pelo próprio Express, sem framework
- **bcrypt + JWT:** senha de acesso guardada só como hash e login por token
- **Ollama + Qwen 3 (4B):** IA local, rodando no processador de um notebook comum
- **pdfjs-dist:** leitura do texto das faturas em PDF (sem executar nada do arquivo)
- **Jest + supertest:** testes de unidade e de integração
- **GitHub Actions:** roda os testes automaticamente a cada envio, no Node 20 e 22 (CI)

Os leitores de CSV, do Excel (.xlsx) e da nota fiscal (HTML) foram escritos sem bibliotecas, com testes sobre arquivos fictícios no mesmo formato dos reais.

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
  importacao/         leitores de CSV (maquininhas) e da nota fiscal, classificação por NCM
  ia/                 provedor do Ollama, prompts, conferências, agente e ferramentas
  utils/              datas, arquivos enviados, backup
public/               a tela (HTML, CSS e JS puro)
scripts/              senha (gerar-hash), modo demonstração e avaliações da IA
tests/                testes de integração (API), de unidade e arquivos fictícios
```

Erros são tratados em um único lugar: validação responde **400**, falta de login **401**, recurso inexistente **404**, conflito **409** (ex.: nota já importada), arquivo grande demais **413**, excesso de tentativas de login **429**, IA indisponível **503** e falhas inesperadas **500**, sem expor detalhes internos.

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

**IA (opcional):** instale o [Ollama](https://ollama.com) e baixe o modelo. Com o Ollama ligado, aparecem o campo "Escreva do seu jeito" em Lançamentos, a sugestão de categoria na nota fiscal e a aba Assistente. "Explicar o mês" funciona sempre: sem IA, usa um texto montado pelo sistema.

```bash
ollama pull qwen3:4b
```

Para usar outro modelo ou outro endereço, defina `OLLAMA_MODELO` e `OLLAMA_URL` no `.env`.

**Backup na nuvem (opcional):** para as cópias diárias irem para uma pasta do OneDrive, coloque no `.env` a linha `BACKUP_PASTA=` com o caminho da pasta (ex.: `BACKUP_PASTA=C:/Users/SeuUsuario/OneDrive/Backups do caixa`). Sem ela, as cópias ficam em `data/backups`.

**Avaliações da IA** (precisam do Ollama ligado; não rodam no CI). Passe outro modelo para comparar:

```bash
npm run avaliar-ia                 # 18 frases: acerto por campo, tempo e erros
npm run avaliar-ia -- qwen3:1.7b
npm run avaliar-agente             # 13 perguntas sobre um banco fictício: ferramenta, filtros, valores
```

## Acesso

O comércio tem uma senha de acesso. `POST /login` com `{ "senha": "..." }` devolve um token válido por 30 dias, que deve ir em todas as outras requisições no cabeçalho `Authorization: Bearer <token>`. Só `/health` e `/login` são abertas. Depois de 5 senhas erradas em 15 minutos, o login fica bloqueado temporariamente.

## Rotas

| Método | Rota | Descrição |
|---|---|---|
| GET | `/health` | Verifica se a API está no ar (aberta) |
| POST | `/login` | Troca a senha por um token de acesso (aberta) |
| POST | `/despesas` | Cadastra uma despesa, com uma ou mais categorias (comércio ou pessoal) |
| GET | `/despesas?status=pendente\|paga` | Lista as despesas, com filtro opcional |
| GET | `/despesas/:id` | Mostra uma despesa |
| PATCH | `/despesas/:id/pagar` | Marca um boleto como pago |
| DELETE | `/despesas/:id` | Apaga uma despesa |
| PUT | `/fechamentos/:data` | Registra ou corrige o caixa do dia (dinheiro e Pix direto na conta) |
| GET | `/fechamentos?mes=AAAA-MM` | Lista os fechamentos do mês |
| POST | `/vendas-maquininhas/previa` | Lê os relatórios CSV da Stone e da Getnet e mostra o que seria importado, sem salvar |
| POST | `/vendas-maquininhas` | Importa os relatórios (substitui o mesmo período) |
| GET | `/vendas-maquininhas?mes=AAAA-MM` | Vendas importadas do mês, por dia, máquina e forma |
| POST | `/notas/previa` | Lê a nota fiscal (HTML) e sugere a categoria de cada produto, sem salvar |
| POST | `/notas` | Salva a nota como despesa, com a classificação revisada (409 se já importada) |
| GET | `/resumo?mes=AAAA-MM` | Receitas, despesas por categoria, taxas, lucro operacional e saldo do mês |
| POST | `/faturas` | Cadastra a fatura de um cartão (lembrete de pagamento) |
| GET | `/faturas?status=pendente\|paga` | Lista as faturas, em ordem de vencimento |
| GET | `/faturas/:id` | Mostra uma fatura |
| PATCH | `/faturas/:id/pagar` | Marca uma fatura como paga |
| DELETE | `/faturas/:id` | Apaga uma fatura |
| GET | `/contas-a-pagar` | Boletos, faturas e contas fixas pendentes, com vencidas e próximas do vencimento em destaque |
| GET / POST | `/contas-fixas` | Lista ou cadastra as contas que se repetem todo mês |
| DELETE | `/contas-fixas/:id` | Para de criar a conta fixa (o que já foi pago continua) |
| PATCH | `/contas-fixas/mes/:id/valor` | Informa o valor da conta do mês |
| POST | `/contas-fixas/mes/:id/pagar` | Paga a conta do mês (vira despesa paga ou fatura paga) |
| POST | `/contas-fixas/mes/:id/pular` | Pula a conta neste mês |
| POST | `/extrato/previa` | Lê o extrato do banco (Excel ou CSV) e sugere o que cada lançamento é, sem salvar |
| POST | `/extrato` | Importa o extrato com as decisões da pessoa (não duplica) |
| POST | `/importar-fatura/previa` | Lê a fatura do cartão (PDF) e sugere a categoria das compras, sem salvar |
| POST | `/importar-fatura` | Importa as compras da fatura e preenche a conta a pagar do cartão (não duplica) |
| GET | `/ia/status` | Diz se a IA está ligada e qual modelo usa |
| POST | `/ia/interpretar` | Transforma uma frase (`{ "texto": "gás 125 no pix" }`) numa proposta de despesa ou fatura, sem salvar |
| POST | `/ia/classificar-produtos` | Sugere a categoria dos produtos da nota que ficaram sem sugestão, sem salvar |
| GET | `/ia/resumo?mes=AAAA-MM` | Explica o mês em 2 ou 3 frases (texto da IA conferido, ou texto padrão) |
| POST | `/ia/perguntar` | Assistente: responde uma pergunta consultando o sistema |
| GET | `/ia/registros?limite=20` | O que o assistente fez em cada pergunta: ferramentas, parâmetros, tempo e situação |

Os arquivos (CSV, Excel, HTML e PDF) vão em JSON como base64: `{ "arquivos": [{ "nome": "...", "conteudo_base64": "..." }] }`. Só essas rotas aceitam corpos maiores (15 MB e 5 MB), e só depois do login; as outras ficam no limite padrão de 100 KB.

Exemplo de despesa:

```json
{
  "descricao": "Carne e frango",
  "estabelecimento": "Distribuidora Exemplo",
  "valor_centavos": 120000,
  "itens": [{ "tipo": "trabalho", "categoria": "Alimentos", "valor_centavos": 120000 }],
  "forma_pagamento": "boleto",
  "vencimento": "2026-12-15"
}
```

**Regras:** boleto nasce pendente; dinheiro, Pix e cartão nascem pagos. Valores em centavos e datas no formato AAAA-MM-DD. A soma das categorias tem que bater com o valor da despesa.

**Lucro operacional** = receitas (caixa do dia + vendas das maquininhas) − despesas operacionais (pela data da compra, incluindo as taxas das maquininhas). **Saldo do mês** = lucro operacional − retiradas pessoais. Faturas de cartão não entram: cada compra no crédito já conta no dia em que foi feita.

## Decisões técnicas

### Dados e regras do negócio

- **Valores em centavos (inteiros):** evita erros de ponto flutuante do JavaScript (`0.1 + 0.2 !== 0.3`). Nos arquivos importados, "1.234,56" vira centavos pelo texto, nunca multiplicando por 100.
- **Datas no padrão ISO (AAAA-MM-DD):** ficam em ordem cronológica e são fáceis de filtrar por mês; o formato brasileiro aparece só na tela.
- **Lucro por regime de competência:** a compra no cartão conta no mês em que foi feita; a fatura é só um lembrete de pagamento, para não contar duas vezes.
- **Comércio e casa separados:** uma compra no mercado pode ter as duas coisas. Cada despesa tem itens com tipo (trabalho ou pessoal) e categoria; o lucro considera só o comércio.
- **Importações idempotentes:** importar de novo o mesmo relatório substitui o período dentro de uma transação, e a nota fiscal tem índice único pela chave de acesso de 44 dígitos (o banco recusa a segunda cópia, mesmo que duas telas salvem ao mesmo tempo).
- **Impressão de cada lançamento:** o extrato e a fatura não têm um código por linha. Cada lançamento ganha um hash dos seus campos, guardado com chave primária; importar de novo ignora o que já existe, e o Pix do dia é recalculado a partir do que está gravado (nunca somado em cima).
- **Excel lido sem biblioteca:** um .xlsx é um ZIP com XML dentro. O leitor acha a lista de arquivos no fim do ZIP, descompacta só a planilha e os textos (com o zlib do Node) e entrega as mesmas linhas do CSV. O mesmo lançamento tem a mesma impressão nos dois formatos, então trocar de formato não duplica nada.
- **PDF lido pela posição:** a fatura tem duas colunas; o texto corrido do PDF mistura as duas. O leitor separa os textos pelo x e junta as linhas pelo y. Os testes usam faturas fictícias montadas no mesmo layout, e um PDF gerado no próprio teste.
- **Migração de categorias:** o SQLite não altera um CHECK; quando uma categoria nova entra, o banco antigo tem as tabelas recriadas com o CHECK novo, copiando os dados.
- **Prévia sem estado:** a prévia e a confirmação leem o mesmo arquivo de novo; o servidor não guarda nada entre um passo e outro, e os valores sempre vêm do arquivo, nunca da tela.
- **Desconto da nota rateado sem perder centavo:** o desconto é distribuído entre os produtos pelo método do maior resto, para a soma das categorias bater exatamente com o total da nota.
- **Memória de categorias:** a escolha da pessoa fica guardada pelo código de barras (ou pela descrição), e a próxima nota já vem classificada. O sistema melhora com o uso sem treinar nenhum modelo.
- **Fechamento com PUT na data:** cada dia tem um único fechamento; enviar de novo corrige em vez de duplicar.
- **Contas a pagar com `UNION ALL`:** boletos e faturas ficam em tabelas diferentes, mas o banco junta e ordena as duas numa lista só.
- **SQLite:** o sistema é usado por poucas pessoas em um comércio pequeno; não exige servidor de banco e simplifica testes e deploy. Como o SQL está isolado no repositório, migrar para MySQL ou PostgreSQL mexeria só nessa camada.

### Arquitetura e testes

- **`app.js` separado de `server.js`:** os testes usam a API sem abrir uma porta de rede.
- **Dependências injetadas:** o app recebe o banco e o provedor de IA de fora. Os testes usam um banco em memória e um provedor de IA falso, rápidos e sem tocar nos dados reais.
- **Arquivos fictícios no formato dos reais:** os leitores de CSV e de nota fiscal são testados com arquivos inventados que imitam a codificação (UTF-8 com BOM, Latin-1), o separador e as colunas dos relatórios de verdade.
- **CI no Node 20 e 22:** garante que o código no GitHub sempre passa nos testes, nas duas versões suportadas.

### Segurança

- **Senha só como hash bcrypt** e **login por token JWT**, com o algoritmo fixado na verificação.
- **Segredos fora do código:** hash e segredo ficam no `.env` (fora do Git). Sem configuração, o servidor se recusa a subir.
- **Limite de tentativas no login** e **limite de tamanho por rota:** corpos grandes só nas rotas de arquivo, depois do login.
- **Proteção contra XSS:** textos (inclusive o conteúdo dos arquivos importados) entram na página só com `textContent`, e o cabeçalho Content-Security-Policy só permite scripts do próprio servidor.
- **Dados reais fora do repositório:** o banco e os backups ficam no `.gitignore`; exemplos, testes e prints usam dados fictícios.

### Tela

- **Sem framework:** são poucas telas e o Express já entrega os arquivos; sem etapa de build.
- **Responsiva, mobile-first:** o CSS base é o do celular, e a partir de 1024 px a mesma página ganha menu lateral e blocos lado a lado com CSS Grid.
- **Paleta sóbria (60-30-10):** 60% neutro, 30% marrom, 10% mostarda só em destaques; verde e vermelho só para valores. A identidade do comércio foi mantida, mas os números é que chamam atenção. Nenhuma informação depende só da cor (lucro tem seta e palavra, aba ativa tem traço e negrito).

### IA

- **IA local (Ollama):** os dados financeiros não saem do computador e não há custo por uso. A troca é a velocidade: 20 a 80 segundos por resposta no processador.
- **Provedor de IA como interface:** o serviço depende de `gerarJSON` e `estaDisponivel`, não do Ollama; trocar de provedor mexe num arquivo só.
- **A categoria decide o tipo:** quando a IA sugere uma categoria que só existe para o comércio (ou só para a casa), o código corrige o tipo, em vez de confiar nos dois campos separados.
- **Conferência contra alucinação:** no "Explicar o mês", o texto só é aceito se cada valor e porcentagem citados estiverem entre os calculados e se não trocar lucro por prejuízo.
- **Agente com laço próprio em JSON Schema:** o "tool calling" nativo do Ollama fez o qwen3:4b pensar em voz alta mesmo com `think: false` (quase 5 minutos numa pergunta). Com cada passo em formato fixo (`usar_ferramenta` ou `responder`), a pergunta leva cerca de 1 minuto.
- **Filtros que a pergunta não pediu são descartados:** nos testes com o modelo real, a IA inventou um filtro de lugar, a busca voltou vazia e a resposta dizia "você não gastou com bebidas". Agora o código só mantém a categoria ou o lugar se a pergunta falar dele.
- **Registros (observabilidade):** cada pergunta ao assistente guarda as ferramentas, os parâmetros, o tempo de cada passo e se a resposta foi aprovada.

## Como usei IA no desenvolvimento

Desenvolvi o projeto com a ajuda de um assistente de programação com IA (Claude Code), como num trabalho em dupla:

- Cada etapa começava com o plano explicado, e só seguia depois da minha aprovação.
- Revisei, testei e aprovei cada commit. Nada foi enviado sem passar pelos testes automáticos e pelo meu ok.
- As regras do negócio vieram das conversas com meus pais e da minha experiência no atendimento do comércio: as categorias, as formas de pagamento, as maquininhas, o caixa do dia e a separação entre os gastos do comércio e os da casa.
- Os leitores de arquivo foram conferidos com os relatórios reais do comércio, sem que nenhum dado real entrasse no repositório.
- Ao fim de cada etapa, fiz um resumo de estudo para entender e conseguir explicar as decisões técnicas.

## Limitações conhecidas

- **Velocidade da IA:** de 20 a 80 segundos por resposta, porque o modelo roda no processador. Uma placa de vídeo ou um modelo na nuvem deixariam bem mais rápido, ao custo de privacidade ou dinheiro.
- **A IA depende do computador ligado:** o Ollama roda no notebook. O resto do sistema funciona sem ela.
- **Assistente ao listar contas:** às vezes cita a conta e o vencimento, mas não o valor.
- **Formatos de arquivo fixos:** os leitores conhecem os relatórios da Stone e da Getnet e a página de consulta da NFC-e no layout usado pela Fazenda estadual. Outro formato precisa de um leitor novo.
- **Um único acesso:** uma senha para o comércio, sem usuários separados (suficiente para um negócio familiar).
