# 💰 Caixa em Dia

Controle financeiro simples para pequenos comércios: contas a pagar, caixa do dia e lucro do mês.

Criado para o comércio da minha família, que hoje não tem nenhum controle das contas e não sabe dizer se está lucrando. O sistema precisa ser simples a ponto de ser usado no celular por quem não é da área de tecnologia.

> 🚧 **Em desenvolvimento.** Este README é atualizado a cada etapa.

## Tecnologias

- **Node.js + Express**: API REST
- **SQLite** (via libSQL): banco de dados
- **Jest + supertest**: testes de unidade e de integração

## Arquitetura

O código é organizado em camadas, cada uma com uma responsabilidade:

```
Rota        → recebe a requisição HTTP e devolve a resposta
Serviço     → regras do negócio e validação
Repositório → acesso ao banco (todo o SQL fica aqui)
```

Erros são tratados em um único lugar: validação responde **400**, recurso inexistente **404**, conflito **409** e falhas inesperadas **500**, sem expor detalhes internos.

## Como rodar

Requisitos: Node.js 20 ou superior.

```bash
npm install
npm run dev
```

A API sobe em `http://localhost:3000`. Para conferir se está no ar: `GET /health`.

```bash
npm test
```

## Rotas

| Método | Rota | Descrição |
|---|---|---|
| GET | `/health` | Verifica se a API está no ar |
| POST | `/despesas` | Cadastra uma despesa |
| GET | `/despesas?status=pendente\|paga` | Lista as despesas, com filtro opcional |
| GET | `/despesas/:id` | Mostra uma despesa |
| PATCH | `/despesas/:id/pagar` | Marca um boleto como pago |
| DELETE | `/despesas/:id` | Apaga uma despesa |
| PUT | `/fechamentos/:data` | Registra ou corrige o caixa do dia (cartão, Pix e dinheiro) |
| GET | `/fechamentos?mes=AAAA-MM` | Lista os fechamentos do mês |
| GET | `/resumo?mes=AAAA-MM` | Entradas, saídas por categoria e lucro do mês |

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

**Lucro do mês** = entradas (fechamentos de caixa) − saídas (despesas pela data da compra). Pode ser negativo.

## Planejamento

- [x] Servidor, rota de saúde e testes
- [x] Banco de dados e contas a pagar
- [x] Validação, camadas e tratamento de erros
- [x] Caixa do dia e lucro do mês
- [ ] Faturas dos cartões e lista de contas a pagar
- [ ] Senha de acesso e testes automáticos no GitHub (CI)
- [ ] Tela mobile-first
- [ ] Lançamento por texto livre com IA local (Ollama)
- [ ] Agente para perguntas sobre as finanças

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
