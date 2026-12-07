// ============================================================
//  Freemium de Traductor:
//   - Servidores gratis: FREE_DAILY_LIMIT traducciones/dia y solo
//     los idiomas FREE_LANGS (banderas y /translate).
//   - Premium: ilimitado, los 19 idiomas y modo automatico.
//   - Premium se activa listando el id del servidor en la
//     variable PREMIUM_GUILDS del .env (separados por comas).
//  El uso se guarda en data/uso.json -> { guildId: {dia,count,...} }
// ============================================================
import 'dotenv/config';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FILE = join(__dirname, '..', 'data', 'uso.json');

export const FREE_LANGS = ['es', 'en', 'fr', 'pt', 'it', 'de'];
export const FREE_DAILY_LIMIT = 300;
export const SUPPORT_INVITE = 'https://discord.gg/NATjWmt3JM';

const PREMIUM = new Set(
  (process.env.PREMIUM_GUILDS || '').split(',').map((s) => s.trim()).filter(Boolean),
);
export const esPremium = (guildId) => !!guildId && PREMIUM.has(guildId);

function cargar() {
  try { return JSON.parse(readFileSync(FILE, 'utf8')); } catch { return {}; }
}
function guardar(obj) {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(obj, null, 2));
}

let uso = cargar();
const hoy = () => new Date().toISOString().slice(0, 10);

function reg(guildId) {
  const d = hoy();
  if (!uso[guildId] || uso[guildId].dia !== d) {
    uso[guildId] = { dia: d, count: 0, avisoLimite: false, avisoIdioma: false };
  }
  return uso[guildId];
}

/**
 * Revisa si un servidor puede traducir a `destino`.
 * Devuelve { ok:true } o { ok:false, motivo:'limite'|'idioma', avisar }.
 * `avisar` es true solo la primera vez al dia (para no hacer spam).
 */
export function permisoTraduccion(guildId, destino) {
  if (!guildId || esPremium(guildId)) return { ok: true };
  const r = reg(guildId);
  if (!FREE_LANGS.includes(destino)) {
    const avisar = !r.avisoIdioma;
    r.avisoIdioma = true; guardar(uso);
    return { ok: false, motivo: 'idioma', avisar };
  }
  if (r.count >= FREE_DAILY_LIMIT) {
    const avisar = !r.avisoLimite;
    r.avisoLimite = true; guardar(uso);
    return { ok: false, motivo: 'limite', avisar };
  }
  return { ok: true };
}

export function registrarUso(guildId) {
  if (!guildId || esPremium(guildId)) return;
  const r = reg(guildId);
  r.count += 1; guardar(uso);
}

export function avisoPremium(motivo) {
  if (motivo === 'idioma') {
    return '🌟 That language is part of **Traductor Premium** — all 19 languages, unlimited translations and automatic mode. ' +
      'Free servers include 🇪🇸 🇬🇧 🇫🇷 🇵🇹 🇮🇹 🇩🇪. ' +
      `To unlock Premium for this server, join our support server: ${SUPPORT_INVITE}`;
  }
  return `🌟 This server reached today's free limit (${FREE_DAILY_LIMIT} translations). ` +
    '**Traductor Premium** removes the limit and unlocks all 19 languages plus automatic mode. ' +
    `Get it here: ${SUPPORT_INVITE}`;
}
