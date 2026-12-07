// ============================================================
//  Bot de Discord "Traductor de canal".
//  Flujo: cada persona elige el idioma en el que quiere LEER (con /idioma,
//  que muestra un menu de banderas). Cada mensaje se traduce a todos los
//  idiomas elegidos. Es bidireccional.
// ============================================================
import 'dotenv/config';
// El WebSocket de Discord (libreria ws) no usa el proxy del entorno por si
// solo: sin esto, en servidores detras de un proxy la conexion al gateway
// falla con EPROTO. global-agent conecta http/https (y el handshake de ws)
// a las variables HTTP_PROXY/HTTPS_PROXY del sistema. En un PC normal sin
// proxy, simplemente no hace nada.
import { createGlobalProxyAgent } from 'global-agent';
if (process.env.HTTPS_PROXY || process.env.https_proxy) {
  try { createGlobalProxyAgent({ environmentVariableNamespace: '' }); } catch { /* sin proxy */ }
}
import {
  Client, GatewayIntentBits, Events, EmbedBuilder, MessageFlags,
  REST, Routes, SlashCommandBuilder,
  StringSelectMenuBuilder, ActionRowBuilder, Partials,
} from 'discord.js';
import { traducir, norm } from './translate.js';
import { permisoTraduccion, registrarUso, esPremium, avisoPremium, SUPPORT_INVITE } from './premium.js';
import { setIdioma, getIdiomas } from './store.js';

// Limpia valores del entorno: quita espacios, saltos de linea y comillas que
// a veces se cuelan al pegar en el panel del hosting (y provocan el error
// "invalid Authorization header" al conectar con Discord).
const limpiar = (v) => (v || '').trim().replace(/^["']|["']$/g, '').trim();

const TOKEN = limpiar(process.env.DISCORD_TOKEN);
const GUILD_ID = limpiar(process.env.GUILD_ID);
const CHANNEL_ID = limpiar(process.env.CHANNEL_ID); // opcional: limita a un canal
const DEFAULTS = (process.env.TARGET_LANGS || 'es,en')
  .split(',').map((s) => norm(s)).filter(Boolean);

// ---- Catalogo de idiomas (unica fuente de la verdad) ----
// c = codigo, n = nombre, f = bandera. De aqui salen tanto las etiquetas
// bonitas como las opciones del menu desplegable.
const LANGS = [
  { c: 'es', n: 'Español', f: '🇪🇸' }, { c: 'en', n: 'English', f: '🇬🇧' },
  { c: 'pt', n: 'Português', f: '🇧🇷' }, { c: 'fr', n: 'Français', f: '🇫🇷' },
  { c: 'de', n: 'Deutsch', f: '🇩🇪' }, { c: 'it', n: 'Italiano', f: '🇮🇹' },
  { c: 'nl', n: 'Nederlands', f: '🇳🇱' }, { c: 'pl', n: 'Polski', f: '🇵🇱' },
  { c: 'ru', n: 'Русский', f: '🇷🇺' }, { c: 'uk', n: 'Українська', f: '🇺🇦' },
  { c: 'tr', n: 'Türkçe', f: '🇹🇷' }, { c: 'sv', n: 'Svenska', f: '🇸🇪' },
  { c: 'no', n: 'Norsk', f: '🇳🇴' }, { c: 'da', n: 'Dansk', f: '🇩🇰' },
  { c: 'fi', n: 'Suomi', f: '🇫🇮' }, { c: 'cs', n: 'Čeština', f: '🇨🇿' },
  { c: 'sk', n: 'Slovenčina', f: '🇸🇰' }, { c: 'ro', n: 'Română', f: '🇷🇴' },
  { c: 'hu', n: 'Magyar', f: '🇭🇺' }, { c: 'el', n: 'Ελληνικά', f: '🇬🇷' },
  { c: 'bg', n: 'Български', f: '🇧🇬' }, { c: 'hr', n: 'Hrvatski', f: '🇭🇷' },
  { c: 'sr', n: 'Српски', f: '🇷🇸' }, { c: 'is', n: 'Íslenska', f: '🇮🇸' },
  { c: 'zh', n: '中文', f: '🇨🇳' }, { c: 'ja', n: '日本語', f: '🇯🇵' },
  { c: 'ko', n: '한국어', f: '🇰🇷' }, { c: 'hi', n: 'हिन्दी', f: '🇮🇳' },
  { c: 'bn', n: 'বাংলা', f: '🇧🇩' }, { c: 'ta', n: 'தமிழ்', f: '🇮🇳' },
  { c: 'te', n: 'తెలుగు', f: '🇮🇳' }, { c: 'ur', n: 'اردو', f: '🇵🇰' },
  { c: 'fa', n: 'فارسی', f: '🇮🇷' }, { c: 'ar', n: 'العربية', f: '🇸🇦' },
  { c: 'he', n: 'עברית', f: '🇮🇱' }, { c: 'th', n: 'ไทย', f: '🇹🇭' },
  { c: 'vi', n: 'Tiếng Việt', f: '🇻🇳' }, { c: 'id', n: 'Indonesia', f: '🇮🇩' },
  { c: 'ms', n: 'Melayu', f: '🇲🇾' }, { c: 'tl', n: 'Filipino', f: '🇵🇭' },
  { c: 'my', n: 'မြန်မာ', f: '🇲🇲' }, { c: 'km', n: 'ខ្មែរ', f: '🇰🇭' },
  { c: 'sw', n: 'Kiswahili', f: '🇰🇪' }, { c: 'af', n: 'Afrikaans', f: '🇿🇦' },
  { c: 'sq', n: 'Shqip', f: '🇦🇱' }, { c: 'lt', n: 'Lietuvių', f: '🇱🇹' },
  { c: 'lv', n: 'Latviešu', f: '🇱🇻' }, { c: 'et', n: 'Eesti', f: '🇪🇪' },
];

const INFO = Object.fromEntries(LANGS.map((l) => [l.c, [l.n, l.f]]));
const etiqueta = (c) => {
  const i = INFO[norm(c)];
  return i ? `${i[1]} ${i[0]}` : c;
};

// ---- Modo banderas (como iTranslator) ----
// Reaccionar a un mensaje con una bandera traduce ESE mensaje a ese idioma.
// Se arma desde el catalogo LANGS + alias extra (🇺🇸 = ingles, 🇵🇹 = portugues).
const FLAG2LANG = {};
for (const l of LANGS) FLAG2LANG[l.f] = l.c;
FLAG2LANG['🇺🇸'] = 'en';
FLAG2LANG['🇵🇹'] = 'pt';
FLAG2LANG['🇬🇧'] = 'en';

// Traduccion automatica de cada mensaje (el diseno original). Se puede apagar
// con AUTO_TRANSLATE=off para servidores donde solo se quiere el modo banderas.
const AUTO = (process.env.AUTO_TRANSLATE || 'on').toLowerCase() !== 'off';

// Claves "mensajeId:idioma" ya traducidas por bandera en esta sesion,
// para no repetir la misma traduccion si entra mas de un evento.
const banderasHechas = new Set();

if (!TOKEN) {
  console.error('❌ Falta DISCORD_TOKEN en el archivo .env (copia .env.example a .env).');
  process.exit(1);
}

// Idiomas activos = los del .env  +  los que la gente eligio con /idioma.
function idiomasActivos() {
  return [...new Set([...DEFAULTS, ...getIdiomas().map(norm)])];
}

// Menus desplegables con banderas (Discord permite max 25 opciones por menu,
// asi que partimos el catalogo en varios menus dentro del mismo mensaje).
function menusDeIdioma() {
  const filas = [];
  for (let k = 0; k < LANGS.length; k += 25) {
    const grupo = LANGS.slice(k, k + 25);
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`sel_idioma_${k}`)
      .setPlaceholder('🌐 Elige tu idioma...')
      .addOptions(grupo.map((l) => ({ label: `${l.f} ${l.n}`, value: l.c })));
    filas.push(new ActionRowBuilder().addComponents(menu));
  }
  return filas;
}

// ---------- Slash commands ----------
const comandos = [
  new SlashCommandBuilder()
    .setName('idioma')
    .setDescription('Elige el idioma en el que quieres LEER los mensajes')
    .addStringOption((o) => o
      .setName('codigo')
      .setDescription('Opcional: codigo ISO (es, en, pl...). Si lo dejas vacio, te muestro un menu.')
      .setRequired(false))
    .toJSON(),
  new SlashCommandBuilder()
    .setName('idiomas')
    .setDescription('Muestra a que idiomas se esta traduciendo ahora')
    .toJSON(),
  new SlashCommandBuilder()
    .setName('panel')
    .setDescription('Publica un panel fijo para que TODOS elijan su idioma')
    .toJSON(),
  new SlashCommandBuilder()
    .setName('translate')
    .setDescription('Translate a text into another language')
    .addStringOption((o) => o
      .setName('texto')
      .setDescription('The text to translate')
      .setRequired(true))
    .addStringOption((o) => o
      .setName('idioma')
      .setDescription('Target language')
      .setRequired(true)
      .addChoices(
        { name: '🇪🇸 Español', value: 'es' },
        { name: '🇬🇧 English', value: 'en' },
        { name: '🇫🇷 Français', value: 'fr' },
        { name: '🇵🇹 Português', value: 'pt' },
        { name: '🇮🇹 Italiano', value: 'it' },
        { name: '🇩🇪 Deutsch', value: 'de' },
      ))
    .toJSON(),
  new SlashCommandBuilder()
    .setName('premium')
    .setDescription('See what Traductor Premium unlocks for this server')
    .toJSON(),
];

async function registrarComandos(appId) {
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  // Registramos en los servidores donde el bot REALMENTE esta (no dependemos de
  // un GUILD_ID escrito a mano, que es facil de equivocar). Es instantaneo.
  const guilds = [...client.guilds.cache.values()];
  console.log(`🏠 El bot esta en ${guilds.length} servidor(es): ` +
    (guilds.map((g) => `${g.name} (${g.id})`).join('  |  ') || '(ninguno)'));

  if (guilds.length === 0) {
    console.log('⚠️  No hay servidores donde registrar. Invita el bot y reinicia.');
    return;
  }
  for (const g of guilds) {
    try {
      await rest.put(Routes.applicationGuildCommands(appId, g.id), { body: comandos });
      console.log(`✓ Comandos registrados en "${g.name}"`);
    } catch (e) {
      console.error(`✗ Fallo en "${g.name}" (${g.id}): ${e.message}`);
      console.error('   → Re-invita el bot A ESE servidor con scope applications.commands.');
    }
  }
}

// ---------- Cliente ----------
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions, // para el modo banderas
    GatewayIntentBits.MessageContent, // PRIVILEGIADO: activar en el portal
  ],
  // Sin partials, las reacciones en mensajes viejos (no cacheados) no llegan.
  partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User],
});

client.once(Events.ClientReady, async (c) => {
  console.log(`🤖 Bot conectado como ${c.user.tag}`);
  console.log(`🌐 Idiomas por defecto: ${idiomasActivos().join(', ')}`);
  console.log(`🗂️  Idiomas disponibles en el menu: ${LANGS.length}`);
  try {
    await registrarComandos(c.user.id);
  } catch (e) {
    console.error('No se pudieron registrar los comandos:', e.message);
    console.error('   → Re-invita el bot con el scope "applications.commands" y reinicia.');
  }
});

client.on(Events.InteractionCreate, async (i) => {
  try {
    // Comando /idioma  (con codigo directo o mostrando el menu)
    if (i.isChatInputCommand() && i.commandName === 'idioma') {
      const code = i.options.getString('codigo');
      if (code) {
        const c = norm(code);
        setIdioma(i.user.id, c);
        await i.reply({
          content: `✅ Listo. Ahora recibirás los mensajes en **${etiqueta(c)}**.`,
          flags: MessageFlags.Ephemeral,
        });
      } else {
        await i.reply({
          content: '🌐 Elige el idioma en el que quieres **leer** los mensajes:',
          components: menusDeIdioma(),
          flags: MessageFlags.Ephemeral,
        });
      }
      return;
    }

    // Comando /idiomas
    if (i.isChatInputCommand() && i.commandName === 'idiomas') {
      await i.reply({
        content: `🌐 Ahora mismo se traduce a: ${idiomasActivos().map(etiqueta).join('  ·  ')}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // Comando /panel  -> publica el selector PUBLICO en el canal (para todos)
    if (i.isChatInputCommand() && i.commandName === 'panel') {
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('🌐 Elige tu idioma · Choose your language')
        .setDescription(
          'Selecciona en el menú el idioma en el que quieres **leer** los mensajes.\n' +
          'Todo lo que se escriba en este canal se traducirá automáticamente para ti.',
        );
      await i.reply({ embeds: [embed], components: menusDeIdioma() });
      return;
    }

    // Comando /premium -> explica el plan gratis vs Premium de este servidor.
    if (i.isChatInputCommand() && i.commandName === 'premium') {
      const ya = esPremium(i.guildId);
      const embed = new EmbedBuilder()
        .setColor(0xf1c40f)
        .setTitle('🌟 Traductor Premium')
        .setDescription(ya
          ? '✅ **This server already has Premium.** Unlimited translations, all 19 languages and automatic mode are unlocked. Enjoy!'
          : '**Free** (this server): flag reactions and /translate, 300 translations/day, 6 languages (🇪🇸 🇬🇧 🇫🇷 🇵🇹 🇮🇹 🇩🇪).\n\n' +
            '**Premium**: unlimited translations, all **19 languages**, and automatic mode (everyone reads in their own language, no reactions needed) — for less than the big translator bots.\n\n' +
            `To get Premium for your server, join our support server: ${SUPPORT_INVITE}`);
      await i.reply({ embeds: [embed] });
      return;
    }

    // Comando /translate -> traduce un texto suelto al idioma elegido (publico,
    // como hacia iTranslator: lo ve todo el canal).
    if (i.isChatInputCommand() && i.commandName === 'translate') {
      const texto = i.options.getString('texto');
      const destino = norm(i.options.getString('idioma'));
      await i.deferReply();
      const permiso = permisoTraduccion(i.guildId, destino);
      if (!permiso.ok) {
        await i.editReply(avisoPremium(permiso.motivo));
        return;
      }
      try {
        const { texto: traducido, origen } = await traducir(texto, destino);
        if (norm(origen) === destino || traducido.trim().toLowerCase() === texto.trim().toLowerCase()) {
          await i.editReply('🤔 That text is already in that language.');
          return;
        }
        const embed = new EmbedBuilder()
          .setColor(0x5865f2)
          .setAuthor({ name: i.user.username, iconURL: i.user.displayAvatarURL() })
          .setDescription(`${etiqueta(destino)} — ${traducido}`)
          .setFooter({ text: `Original: ${texto.slice(0, 200)}` });
        await i.editReply({ embeds: [embed] });
        registrarUso(i.guildId);
      } catch (e) {
        console.error('Error en /translate:', e.message);
        await i.editReply('❌ Could not translate that right now, try again in a moment.');
      }
      return;
    }

    // El usuario eligio idioma en el menu (sirve igual en /idioma y en el panel).
    // Responde en PRIVADO y no toca el panel, para que siga disponible para todos.
    if (i.isStringSelectMenu() && i.customId.startsWith('sel_idioma')) {
      const c = norm(i.values[0]);
      setIdioma(i.user.id, c);
      await i.reply({
        content: `✅ Listo. Ahora recibirás los mensajes en **${etiqueta(c)}**.`,
        flags: MessageFlags.Ephemeral,
      });
    }
  } catch (e) {
    console.error('Error en interacción:', e.message);
  }
});

client.on(Events.MessageCreate, async (msg) => {
  try {
    if (!AUTO) return;                                 // modo banderas: no auto-traducir
    if (!esPremium(msg.guild?.id)) return;             // el modo automatico es Premium
    if (msg.author.bot || msg.system) return;        // ignora bots y avisos
    if (!msg.guild) return;                            // solo en servidores
    if (CHANNEL_ID && msg.channelId !== CHANNEL_ID) return;

    const texto = msg.content?.trim();
    if (!texto) return;                                // adjuntos sin texto
    if (/^[/!.]/.test(texto)) return;                  // parece un comando

    const objetivos = idiomasActivos();
    const lineas = [];
    let origen = null;

    for (const destino of objetivos) {
      try {
        const { texto: traducido, origen: src } = await traducir(texto, destino);
        if (origen === null) origen = src;
        if (norm(destino) === norm(src)) continue;     // no traducir al mismo idioma
        if (traducido.trim().toLowerCase() === texto.toLowerCase()) continue;
        lineas.push(`${etiqueta(destino)} — ${traducido}`);
      } catch (e) {
        console.error(`Error traduciendo a ${destino}:`, e.message);
      }
    }

    if (!lineas.length) return; // nada que aportar (todos hablaban ese idioma)

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setAuthor({
        name: msg.member?.displayName || msg.author.username,
        iconURL: msg.author.displayAvatarURL(),
      })
      .setDescription(lineas.join('\n'))
      .setFooter({ text: origen ? `Idioma detectado: ${etiqueta(origen)}` : 'Traducción automática' });

    await msg.reply({ embeds: [embed], allowedMentions: { repliedUser: false } });
  } catch (e) {
    console.error('Error en messageCreate:', e.message);
  }
});

// ---------- Modo banderas: reaccionar 🇪🇸 🇫🇷 🇬🇧... traduce el mensaje ----------
client.on(Events.MessageReactionAdd, async (reaction, user) => {
  try {
    if (user.bot) return;
    const destino = FLAG2LANG[reaction.emoji.name];
    if (!destino) return;                              // no es una bandera del catalogo

    if (reaction.partial) await reaction.fetch();
    const msg = reaction.message;
    if (msg.partial) await msg.fetch();
    if (!msg.guild || msg.author?.bot) return;         // solo mensajes de personas

    // Si la bandera ya tenia reacciones, la traduccion ya se pidio antes.
    if ((reaction.count ?? 1) > 1) return;
    const clave = `${msg.id}:${destino}`;
    if (banderasHechas.has(clave)) return;
    banderasHechas.add(clave);

    const texto = msg.content?.trim();
    if (!texto) return;                                // sin texto no hay nada que traducir

    // Freemium: servidores gratis tienen tope diario e idiomas base.
    const permiso = permisoTraduccion(msg.guild.id, destino);
    if (!permiso.ok) {
      if (permiso.avisar) {
        await msg.reply({ content: avisoPremium(permiso.motivo), allowedMentions: { repliedUser: false } }).catch(() => {});
      }
      return;
    }

    const { texto: traducido, origen } = await traducir(texto, destino);
    if (norm(origen) === norm(destino)) return;        // ya esta en ese idioma
    if (traducido.trim().toLowerCase() === texto.toLowerCase()) return;

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setAuthor({
        name: msg.member?.displayName || msg.author.username,
        iconURL: msg.author.displayAvatarURL(),
      })
      .setDescription(`${etiqueta(destino)} — ${traducido}`)
      .setFooter({ text: '🌐 Flag translation' });

    await msg.reply({ embeds: [embed], allowedMentions: { repliedUser: false } });
    registrarUso(msg.guild.id);
  } catch (e) {
    console.error('Error en reacción de bandera:', e.message);
  }
});

client.login(TOKEN);
