# 💰 Caixa em Dia

Controle financeiro simples para pequenos comércios: contas a pagar, caixa do dia e lucro do mês.

Criado para o comércio da minha família, que hoje não tem nenhum controle das contas e não sabe dizer se está lucrando. O sistema precisa ser simples a ponto de ser usado no celular por quem não é da área de tecnologia.

> 🚧 **Em desenvolvimento.** Este README é atualizado a cada etapa.

## Tecnologias

- **Node.js + Express**: API REST
- **Jest + supertest**: testes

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

## Planejamento

- [x] Servidor, rota de saúde e testes
- [ ] Banco de dados e contas a pagar
- [ ] Validação, camadas e tratamento de erros
- [ ] Caixa do dia e lucro do mês
- [ ] Senha de acesso e testes automáticos no GitHub (CI)
- [ ] Tela mobile-first
- [ ] Lançamento por texto livre com IA local (Ollama)
- [ ] Agente para perguntas sobre as finanças

## Decisões técnicas

- **`app.js` separado de `server.js`**: o `app.js` define as rotas e o `server.js` só liga o servidor. Assim os testes usam a API sem abrir uma porta de rede.
- **Dados reais fora do repositório**: o banco local fica no `.gitignore`; exemplos e prints usam dados fictícios.
