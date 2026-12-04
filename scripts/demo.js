// demo.js: sobe o sistema em MODO DEMONSTRAÇÃO ("npm run demo").
//
// Usa um banco separado (data/demo.db), outra porta (3001) e uma senha pública de demonstração.
// Serve para testar a tela e tirar prints sem tocar nos dados reais nem na senha real.
// As variáveis definidas aqui têm prioridade sobre o .env (o Node não sobrescreve as que já existem).

const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const SENHA_DEMO = 'demonstracao';

process.env.PORT = '3001';
process.env.DATABASE_URL = 'file:data/demo.db';
process.env.SENHA_HASH = bcrypt.hashSync(SENHA_DEMO, 10);
// Segredo novo a cada vez: um login da demonstração nunca vale no sistema real.
process.env.JWT_SEGREDO = crypto.randomBytes(48).toString('base64url');

console.log(`MODO DEMONSTRAÇÃO: banco data/demo.db, senha "${SENHA_DEMO}"`);
require('../src/server');
