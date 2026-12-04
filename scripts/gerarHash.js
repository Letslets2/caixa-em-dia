// gerarHash.js: configura a senha de acesso do sistema ("npm run gerar-hash").
//
// Pede a senha (sem mostrar na tela), gera o hash bcrypt e um segredo aleatório para o JWT.
// Se ainda não existir, cria o arquivo .env (que está no .gitignore e nunca vai para o GitHub).
// A senha em si não é guardada em lugar nenhum.

const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const CUSTO_BCRYPT = 12; // quanto maior, mais lento (e mais difícil de quebrar). 12 leva ~0,3 s.
const TAMANHO_MINIMO_SENHA = 8;

// Lê o que é digitado sem mostrar na tela (mostra * no lugar).
function lerSenhaOculta(pergunta) {
  return new Promise((resolve) => {
    const entrada = process.stdin;
    process.stdout.write(pergunta);
    entrada.setRawMode(true);
    entrada.resume();
    entrada.setEncoding('utf8');

    let senha = '';
    const aoDigitar = (tecla) => {
      if (tecla === '\u0003') process.exit(1); // Ctrl+C cancela
      if (tecla === '\r' || tecla === '\n') {
        entrada.setRawMode(false);
        entrada.pause();
        entrada.removeListener('data', aoDigitar);
        process.stdout.write('\n');
        resolve(senha);
      } else if (tecla === '\u0008' || tecla === '\u007f') { // Backspace
        if (senha.length > 0) {
          senha = senha.slice(0, -1);
          process.stdout.write('\b \b');
        }
      } else {
        senha += tecla;
        process.stdout.write('*'.repeat(tecla.length));
      }
    };
    entrada.on('data', aoDigitar);
  });
}

async function principal() {
  if (!process.stdin.isTTY) {
    console.error('Rode este comando direto num terminal: npm run gerar-hash');
    process.exit(1);
  }

  const senha = await lerSenhaOculta('Nova senha de acesso: ');
  if (senha.length < TAMANHO_MINIMO_SENHA) {
    console.error(`A senha precisa ter pelo menos ${TAMANHO_MINIMO_SENHA} caracteres.`);
    process.exit(1);
  }
  if (await lerSenhaOculta('Repita a senha: ') !== senha) {
    console.error('As senhas não conferem.');
    process.exit(1);
  }

  const linhas = [
    `SENHA_HASH='${await bcrypt.hash(senha, CUSTO_BCRYPT)}'`,
    `JWT_SEGREDO='${crypto.randomBytes(48).toString('base64url')}'`,
  ];

  if (fs.existsSync('.env')) {
    console.log('\nJá existe um arquivo .env. Troque estas duas linhas nele:\n');
    console.log(linhas.join('\n'));
  } else {
    fs.writeFileSync('.env', `${linhas.join('\n')}\n`);
    console.log('\nPronto: arquivo .env criado. Reinicie o servidor (npm run dev).');
  }
  console.log('Obs.: trocar o JWT_SEGREDO desconecta todos os celulares (precisam entrar de novo).');
}

principal();
