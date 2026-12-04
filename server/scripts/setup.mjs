import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
if (!existsSync('.env')) {
  let env = readFileSync('.env.example', 'utf8');
  env = env.replace('replace-with-a-random-secret-at-least-32-characters', randomBytes(32).toString('hex'))
    .replace('replace-with-a-random-secret-at-least-32-characters', randomBytes(32).toString('hex'))
    .replace('replace-with-a-strong-password', randomBytes(12).toString('base64url'));
  writeFileSync('.env', env);
  console.log('Created local .env. The administrator password is in ADMIN_PASSWORD; keep it private.');
} else console.log('Existing .env preserved.');
