// Generates the game audio with ElevenLabs, then normalizes/encodes it with ffmpeg into public/audio/.
// Usage: ELEVENLABS_API_KEY=... node scripts/gen-audio.mjs <rawDir> [--process-only] [--only a,b]
// Raw files already in <rawDir> are reused (no new API call). Stops on the first quota/auth error.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const SFX_MODEL = 'eleven_text_to_sound_v3';
const MUSIC_MODEL = 'music_v2_5';

// [name, kind, prompt, seconds, loop?]. kind: sfx | music (song endpoint) | loop-music (song, crossfaded into a loop)
const SPECS = [
  ['menu_theme', 'loop-music', 'Cozy whimsical winter title theme for a cartoon game. Warm celesta and glockenspiel melody, soft pizzicato strings, gentle sleigh bells, brushed snare, oompah tuba bass, 100 BPM, major key, playful and a little tipsy. Instrumental, original melody, steady groove from the first beat, no fade-in, no fade-out, no ending.', 75],
  ['match_bgm', 'loop-music', 'Jaunty bouncy winter duel music for a cartoon snowball-cannon game. Sleigh bells, pizzicato strings, oompah tuba bass, clarinet and xylophone melody, light snare, 120 BPM, mischievous cozy-absurd mood. Instrumental, original melody, consistent energy throughout, no fade-in, no fade-out, no ending.', 105],
  ['victory', 'music', 'Short triumphant cartoon victory jingle: bright brass fanfare with sleigh bells and glockenspiel, ends on a happy major chord. Instrumental.', 5],
  ['defeat', 'music', 'Short comedic defeat jingle: tuba and slide whistle descending in a silly sad way, a gentle sleigh bell shake at the end, cartoon winter. Instrumental.', 5],
  ['suspense_loop', 'sfx', 'Tense steady snare drum roll with a soft timpani rumble underneath, cartoon suspense, continuous', 12, true],
  ['ui_click', 'sfx', 'Soft cozy wooden UI button click with a tiny snow crunch, short and crisp', 0.5],
  ['ui_hover', 'sfx', 'Very short tiny glassy tick, soft ice tap, subtle UI hover sound', 0.5],
  ['panel_open', 'sfx', 'Soft paper whoosh with a tiny sleigh bell jingle, UI menu panel opening', 0.8],
  ['panel_close', 'sfx', 'Soft short muted paper swish, UI menu panel closing', 0.7],
  ['cannon_fire', 'sfx', 'Cartoon snow cannon firing: a deep soft puffy poomf thump with a burst of powdery snow, no explosion, no gunshot', 1.5],
  ['stand_spin', 'sfx', 'Wooden cake stand spinning quickly on a table, whirring ratchet clicks slowing down to a stop with a small clunk', 2],
  ['fuse_loop', 'sfx', 'Burning cannon fuse sizzling and crackling with small sparks, continuous', 4, true],
  ['whoosh', 'sfx', 'Fast cartoon snowball flying past, short airy whoosh', 1],
  ['snow_hit', 'sfx', 'Soft snowball splatting on a face, wet powdery fwump, cartoon', 1],
  ['rock_bonk', 'sfx', 'Cartoon BONK, hard hollow wooden bonk on a head, comedic, short ringing tail', 1],
  ['bump_boing', 'sfx', 'Cartoon boing spring sound of a bump swelling up on a head, comedic', 1],
  ['player_hurt', 'sfx', 'Short non-verbal grunt of pain from a young man, comedic cartoon ugh, no words', 1],
  ['santa_laugh', 'sfx', 'Deep jolly belly laugh of a fat old man, hearty chuckling, slightly tipsy, non-verbal, no words', 3],
  ['santa_hiccup', 'sfx', 'Single deep comedic tipsy hiccup from a fat old man, non-verbal', 1],
  ['santa_yawn', 'sfx', 'Big long lazy yawn from a fat old man ending in a contented sigh, non-verbal', 2.5],
  ['santa_snore_loop', 'sfx', 'Deep comedic snoring of a fat old man, slow rhythmic snore with a whistle on the exhale, continuous', 5, true],
  ['santa_think', 'sfx', 'Deep thoughtful hmmm humming of a fat old man pondering, comedic, non-verbal, no words', 3],
  ['santa_oof', 'sfx', 'Deep comedic oof grunt of a fat old man hit in the belly, non-verbal', 0.8],
  ['ko_thud', 'sfx', 'Heavy body falling backwards into deep soft snow, big muffled thud and a snow poof', 1.5],
  ['santa_chuckle', 'sfx', 'Smug low short chuckle of a fat jolly old man, satisfied, non-verbal, no words', 2],
  ['reload_rattle', 'sfx', 'Snowballs tumbling and rattling down a wooden hopper into a cannon, soft thuds', 1.5],
  ['item_goggles', 'sfx', 'Rubber goggles squeaking onto a face, then a soft breathy lens-fogging hiss', 1.5],
  ['item_compress', 'sfx', 'Wet cold gel pack squishing, followed by a short icy cold hiss', 1.5],
  ['item_carrot', 'sfx', 'Crunchy carrot bite, then a magical sparkly twinkling chime', 1.5],
  ['dryer_loop', 'sfx', 'Small electric hair dryer whirring, steady fan blowing, continuous', 3, true],
  ['melt_sizzle', 'sfx', 'Snowball melting with a hot sizzle and dripping water, short steamy hiss', 1.5],
  ['item_musicbox', 'sfx', 'Music box winding crank clicking, then a slow sleepy simple original lullaby tinkling on the music box', 4],
  ['item_mitten', 'sfx', 'Woolen mitten squishing and firmly packing a snowball, crunchy snow compression', 1.2],
  ['item_weight_lift', 'sfx', 'Heavy cast iron weight slowly lifted off a wooden table, grinding iron scrape and a long strained creaking metal groan, comedic cartoon effort, no voice', 1.6],
  ['item_weight_drop', 'sfx', 'Huge cartoon one-ton iron weight landing with a massive deep THUD and metallic CLONK, followed by a springy wobbly boing, comedic', 1.5],
  ['musicbox_lullaby', 'sfx', 'Gentle music box slowly playing a sleepy original lullaby melody, delicate tinkling steel comb notes, simple tune in a major key, soft and dreamy, steady tempo, continuous, no winding, no clicks', 7, true],
  ['peek_reveal', 'sfx', 'Soft magical lens focus ping with a small sparkle, short', 1],
  ['zzz_chime', 'sfx', 'Soft dreamy descending chime, sleepy magical twinkle', 1.5],
  ['round_bell', 'sfx', 'Single bright boxing ring bell ding for a round start, with a sleigh bell shimmer', 1.5],
  ['funded_chime', 'sfx', 'Cheerful sparkly sleigh bell chime, success notification', 1.5],
  ['error_blip', 'sfx', 'Short soft low double blip, gentle muted error notification', 0.6],
];

const raw = resolve(process.argv[2] ?? 'audio-raw');
const out = resolve(import.meta.dirname, '../public/audio');
const processOnly = process.argv.includes('--process-only');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
mkdirSync(raw, { recursive: true });
const manifestPath = join(raw, 'manifest.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};

async function generate([name, kind, prompt, seconds, loop]) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error('ELEVENLABS_API_KEY is not set');
  const isSfx = kind === 'sfx';
  const url = isSfx ? 'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128'
    : 'https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128';
  const body = isSfx
    ? { text: prompt, model_id: SFX_MODEL, duration_seconds: seconds, loop: !!loop, prompt_influence: 0.5 }
    : { prompt, model_id: MUSIC_MODEL, music_length_ms: Math.round(seconds * 1000), force_instrumental: true };
  const res = await fetch(url, { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const text = (await res.text()).slice(0, 400);
    const err = new Error(`${name}: HTTP ${res.status} ${text}`);
    err.fatal = [401, 402, 403, 429].includes(res.status) || /quota|limit|credit/i.test(text);
    throw err;
  }
  writeFileSync(join(raw, `${name}.mp3`), Buffer.from(await res.arrayBuffer()));
  manifest[name] = { model: isSfx ? SFX_MODEL : MUSIC_MODEL, prompt, seconds, loop: !!loop || kind === 'loop-music', date: new Date().toISOString().slice(0, 10) };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
}

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr.slice(-800));
  return r.stderr;
};
const XFADE = 2; // seconds of the song's tail crossfaded into its head to make the loop seamless

function encode([name, kind, , , loop]) {
  const src = join(raw, `${name}.mp3`);
  const wav = join(raw, `${name}.wav`);
  const isMusic = kind !== 'sfx' || name === 'suspense_loop';
  // Head trimmed at -55 dB; the tail only below -70 dB with a 60 ms fade, so short decays (hiccup, swish) are kept.
  const trim = 'silenceremove=start_periods=1:start_threshold=-55dB,areverse,silenceremove=start_periods=1:start_threshold=-70dB,afade=t=in:d=0.06,areverse';
  if (kind === 'loop-music') {
    // body = [XFADE, end]; its last XFADE s fade into the song's first XFADE s, so the end flows into body's start.
    ff(['-i', src, '-filter_complex',
      `[0:a]asplit[a][b];[a]atrim=start=${XFADE},asetpts=PTS-STARTPTS[body];[b]atrim=0:${XFADE},asetpts=PTS-STARTPTS[head];[body][head]acrossfade=d=${XFADE}:c1=qsin:c2=qsin`,
      '-ar', '48000', wav]);
  } else {
    ff(['-i', src, ...(loop ? [] : ['-af', trim]), '-ar', '48000', wav]);
  }
  // Loop-safe two-pass loudness: measure, then one static gain (capped to keep true peak <= -1 dBTP).
  const target = isMusic ? -16 : -14;
  const m = JSON.parse(ff(['-i', wav, '-af', 'loudnorm=print_format=json', '-f', 'null', '-']).match(/\{[\s\S]*\}/)[0]);
  const measured = Number(m.input_i) > -60 ? Number(m.input_i) : target;
  const gain = Math.min(target - measured, -1 - Number(m.input_tp));
  const ch = isMusic ? '2' : '1';
  const dir = join(out, isMusic ? 'music' : 'sfx');
  mkdirSync(dir, { recursive: true });
  const vol = ['-af', `volume=${gain.toFixed(2)}dB`, '-ac', ch];
  ff(['-i', wav, ...vol, '-c:a', 'libopus', '-b:a', isMusic ? '80k' : '48k', join(dir, `${name}.ogg`)]);
  ff(['-i', wav, ...vol, '-c:a', 'libmp3lame', '-b:a', isMusic ? '112k' : '64k', join(dir, `${name}.mp3`)]);
}

let used = 0, failed = 0;
for (const spec of SPECS.filter((x) => !only || only.includes(x[0]))) {
  if (!processOnly && !existsSync(join(raw, `${spec[0]}.mp3`))) {
    try { await generate(spec); used++; console.log('generated', spec[0]); }
    catch (e) { console.error(e.message); if (e.fatal || ++failed >= 3) { console.error('stopping'); break; } continue; }
  }
  if (existsSync(join(raw, `${spec[0]}.mp3`))) encode(spec);
}
console.log(`done, ${used} new generations`);
