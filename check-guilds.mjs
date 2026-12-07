// Detecta si el bot Traductor fue añadido a servidores nuevos.
// Uso: node check-guilds.mjs
// - Primera vez: guarda la lista actual como base e imprime SIN_CAMBIOS.
// - Despues: imprime "NUEVO: <nombre> (<id>)" por cada servidor nuevo
//   y actualiza la base; si no hay nuevos, imprime SIN_CAMBIOS.
// Nunca imprime el token.
import 'dotenv/config';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FILE = join(__dirname, 'data', 'guilds-conocidos.json');

const token = process.env.DISCORD_TOKEN;
if (!token) { console.log('ERROR: sin token'); process.exit(1); }

const r = await fetch('https://discord.com/api/v10/users/@me/guilds', {
  headers: { Authorization: `Bot ${token}` },
});
if (!r.ok) { console.log(`ERROR: Discord API ${r.status}`); process.exit(1); }
const guilds = await r.json();
const actuales = guilds.map((g) => ({ id: g.id, name: g.name }));

let conocidos = null;
try { conocidos = JSON.parse(readFileSync(FILE, 'utf8')); } catch { /* primera vez */ }

mkdirSync(dirname(FILE), { recursive: true });
writeFileSync(FILE, JSON.stringify(actuales, null, 2));

if (!conocidos) {
  console.log(`SIN_CAMBIOS (base creada con ${actuales.length} servidores)`);
  process.exit(0);
}
const ids = new Set(conocidos.map((g) => g.id));
const nuevos = actuales.filter((g) => !ids.has(g.id));
if (nuevos.length === 0) {
  console.log(`SIN_CAMBIOS (sigue en ${actuales.length} servidores)`);
} else {
  for (const g of nuevos) console.log(`NUEVO: ${g.name} (${g.id})`);
  console.log(`TOTAL: ${actuales.length} servidores`);
}
