// Cambia el avatar del bot Traductor por ../traductor-avatar.png
// Uso: node set-avatar.mjs  (nunca imprime el token)
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const b64 = readFileSync(join(__dirname, '..', 'traductor-avatar.png')).toString('base64');
const r = await fetch('https://discord.com/api/v10/users/@me', {
  method: 'PATCH',
  headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ avatar: `data:image/png;base64,${b64}` }),
});
const d = await r.json();
console.log('status', r.status, '| usuario:', d.username, '| avatar:', d.avatar);
