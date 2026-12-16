// Backup diário: uma cópia por dia, guardando só as mais recentes. Usa uma pasta temporária.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createClient } = require('@libsql/client');
const { criarBanco } = require('../../src/db');
const { fazerBackupDoDia, pastaDoBackup } = require('../../src/utils/backup');

let pasta;
let db;

beforeEach(async () => {
  pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'caixa-backup-'));
  db = await criarBanco(`file:${path.join(pasta, 'caixa.db').replace(/\\/g, '/')}`);
});

afterEach(() => {
  db.close();
  // No Windows o arquivo do banco pode ficar preso por um instante depois de fechado:
  // tenta de novo algumas vezes e, se não der, deixa a pasta temporária para o sistema limpar.
  try {
    fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    // pasta temporária: não atrapalha os testes
  }
});

const copias = () => fs.readdirSync(path.join(pasta, 'backups')).sort();

it('grava uma cópia do banco com os dados, e só uma por dia', async () => {
  await db.execute("INSERT INTO faturas (cartao, valor_centavos, vencimento) VALUES ('Cartão Exemplo', 100, '2026-12-20')");

  const primeira = await fazerBackupDoDia({ db, pasta: path.join(pasta, 'backups'), dataHoje: '2026-12-12' });
  const segunda = await fazerBackupDoDia({ db, pasta: path.join(pasta, 'backups'), dataHoje: '2026-12-12' });

  expect(primeira).toMatch(/caixa-2026-12-12\.db$/);
  expect(segunda).toBeNull(); // a de hoje já existia
  const copia = createClient({ url: `file:${primeira.replace(/\\/g, '/')}` });
  const { rows } = await copia.execute('SELECT cartao FROM faturas');
  copia.close();
  expect(rows[0].cartao).toBe('Cartão Exemplo');
});

it('guarda só as cópias mais recentes', async () => {
  for (const dia of ['01', '02', '03', '04']) {
    await fazerBackupDoDia({ db, pasta: path.join(pasta, 'backups'), dataHoje: `2026-12-${dia}`, manter: 2 });
  }

  expect(copias()).toEqual(['caixa-2026-12-03.db', 'caixa-2026-12-04.db']);
});

it('grava numa pasta com espaços no nome (como as do OneDrive), criando a pasta se não existir', async () => {
  const destino = path.join(pasta, 'Nuvem Exemplo', 'Backups do caixa');

  const copia = await fazerBackupDoDia({ db, pasta: destino, dataHoje: '2026-12-12' });

  expect(copia).toBe(path.join(destino, 'caixa-2026-12-12.db'));
  expect(fs.existsSync(copia)).toBe(true);
});

it('usa a pasta do BACKUP_PASTA, ou data/backups quando não configurada', () => {
  expect(pastaDoBackup({ BACKUP_PASTA: 'C:/Nuvem/Backups do caixa' })).toBe('C:/Nuvem/Backups do caixa');
  expect(pastaDoBackup({ BACKUP_PASTA: '  ' })).toBe('data/backups');
  expect(pastaDoBackup({})).toBe('data/backups');
});
