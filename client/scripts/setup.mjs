import { copyFileSync, existsSync } from 'node:fs';
if (!existsSync('.env')) {
  copyFileSync('.env.example', '.env');
  console.log('Created local .env.');
} else console.log('Existing .env preserved.');
