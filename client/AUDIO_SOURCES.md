# Audio sources

All game audio in `public/audio/` was generated with the ElevenLabs API by `scripts/gen-audio.mjs`
(it reads the key from `ELEVENLABS_API_KEY`; no key is stored in the repo). No third-party samples,
recordings or TTS voices are used. Santa and player voices are non-verbal sound-effect generations.

- Sound effects: `POST /v1/sound-generation`, model `eleven_text_to_sound_v3` (newest listed in the API
  reference), `prompt_influence` 0.5, `loop: true` for the loop files.
- Music: `POST /v1/music`, model `music_v2_5` (newest listed), `force_instrumental: true`, prompts ask for
  original melodies (no carols or existing tunes).
- `suspense_loop` (the drum roll layer) is a looping sound effect, kept in `music/` because it plays on the music bus.

Processing (ffmpeg, same script): one-shots trimmed of leading silence below -55 dB and trailing silence below
-70 dB with a 60 ms fade-out (re-run 2026-12-08 so short decays such as `santa_hiccup` and `panel_close` are no longer clipped); `menu_theme` and `match_bgm`
made seamless by crossfading the last 2 s into the first 2 s; one static gain per file to -16 LUFS (music)
or -14 LUFS (SFX), capped at -1 dBTP; encoded to Opus `.ogg` (80k stereo music / 48k mono SFX) with an
`.mp3` fallback (112k / 64k). The client picks `.ogg` where the browser can play Opus, `.mp3` otherwise.

## Licence (as checked in the ElevenLabs docs, 2026-12-08)

- Music docs: Eleven Music is "cleared for nearly all commercial uses", listing gaming among the examples;
  per-plan rights are in the Eleven Music terms. The Music API is for paid subscribers.
- The sound-effects docs page does not state licensing. The pricing page lists a "Commercial License"
  from the Starter plan upward; the Free plan's feature list has none (attribution terms not stated there).
  The game is fine for a non-commercial jam demo; confirm the account's plan before any commercial release.

## Files

Generation date is UTC. "Asked" is the requested length; "Final" is after trimming / loop crossfade.

| File (`.ogg` + `.mp3`) | Final | Model | Asked | Generated | Prompt |
|---|---|---|---|---|---|
| `music/victory` | 5.16 s | music_v2_5 | 5 s | 2026-12-07 | Short triumphant cartoon victory jingle: bright brass fanfare with sleigh bells and glockenspiel, ends on a happy major chord. Instrumental. |
| `sfx/ui_click` | 0.42 s | eleven_text_to_sound_v3 | 0.5 s | 2026-12-07 | Soft cozy wooden UI button click with a tiny snow crunch, short and crisp |
| `music/menu_theme` | 73.06 s (loop) | music_v2_5 | 75 s | 2026-12-07 | Cozy whimsical winter title theme for a cartoon game. Warm celesta and glockenspiel melody, soft pizzicato strings, gentle sleigh bells, brushed snare, oompah tuba bass, 100 BPM, major key, playful and a little tipsy. Instrumental, original melody, steady groove from the first beat, no fade-in, no fade-out, no ending. |
| `music/match_bgm` | 103.04 s (loop) | music_v2_5 | 105 s | 2026-12-07 | Jaunty bouncy winter duel music for a cartoon snowball-cannon game. Sleigh bells, pizzicato strings, oompah tuba bass, clarinet and xylophone melody, light snare, 120 BPM, mischievous cozy-absurd mood. Instrumental, original melody, consistent energy throughout, no fade-in, no fade-out, no ending. |
| `music/defeat` | 3.87 s | music_v2_5 | 5 s | 2026-12-07 | Short comedic defeat jingle: tuba and slide whistle descending in a silly sad way, a gentle sleigh bell shake at the end, cartoon winter. Instrumental. |
| `music/suspense_loop` | 12.01 s (loop) | eleven_text_to_sound_v3 | 12 s | 2026-12-07 | Tense steady snare drum roll with a soft timpani rumble underneath, cartoon suspense, continuous |
| `sfx/ui_hover` | 0.29 s | eleven_text_to_sound_v3 | 0.5 s | 2026-12-07 | Very short tiny glassy tick, soft ice tap, subtle UI hover sound |
| `sfx/panel_open` | 0.73 s | eleven_text_to_sound_v3 | 0.8 s | 2026-12-07 | Soft paper whoosh with a tiny sleigh bell jingle, UI menu panel opening |
| `sfx/panel_close` | 0.36 s | eleven_text_to_sound_v3 | 0.7 s | 2026-12-07 | Soft short muted paper swish, UI menu panel closing |
| `sfx/cannon_fire` | 1.44 s | eleven_text_to_sound_v3 | 1.5 s | 2026-12-07 | Cartoon snow cannon firing: a deep soft puffy poomf thump with a burst of powdery snow, no explosion, no gunshot |
| `sfx/stand_spin` | 1.82 s | eleven_text_to_sound_v3 | 2 s | 2026-12-07 | Wooden cake stand spinning quickly on a table, whirring ratchet clicks slowing down to a stop with a small clunk |
| `sfx/fuse_loop` | 4.01 s (loop) | eleven_text_to_sound_v3 | 4 s | 2026-12-07 | Burning cannon fuse sizzling and crackling with small sparks, continuous |
| `sfx/whoosh` | 1.01 s | eleven_text_to_sound_v3 | 1 s | 2026-12-07 | Fast cartoon snowball flying past, short airy whoosh |
| `sfx/snow_hit` | 1.01 s | eleven_text_to_sound_v3 | 1 s | 2026-12-07 | Soft snowball splatting on a face, wet powdery fwump, cartoon |
| `sfx/rock_bonk` | 0.84 s | eleven_text_to_sound_v3 | 1 s | 2026-12-07 | Cartoon BONK, hard hollow wooden bonk on a head, comedic, short ringing tail |
| `sfx/bump_boing` | 0.75 s | eleven_text_to_sound_v3 | 1 s | 2026-12-07 | Cartoon boing spring sound of a bump swelling up on a head, comedic |
| `sfx/player_hurt` | 0.95 s | eleven_text_to_sound_v3 | 1 s | 2026-12-07 | Short non-verbal grunt of pain from a young man, comedic cartoon ugh, no words |
| `sfx/santa_laugh` | 2.91 s | eleven_text_to_sound_v3 | 3 s | 2026-12-07 | Deep jolly belly laugh of a fat old man, hearty chuckling, slightly tipsy, non-verbal, no words |
| `sfx/santa_hiccup` | 0.84 s | eleven_text_to_sound_v3 | 1 s | 2026-12-07 | Single deep comedic tipsy hiccup from a fat old man, non-verbal |
| `sfx/santa_yawn` | 2.49 s | eleven_text_to_sound_v3 | 2.5 s | 2026-12-07 | Big long lazy yawn from a fat old man ending in a contented sigh, non-verbal |
| `sfx/santa_snore_loop` | 5.01 s (loop) | eleven_text_to_sound_v3 | 5 s | 2026-12-07 | Deep comedic snoring of a fat old man, slow rhythmic snore with a whistle on the exhale, continuous |
| `sfx/santa_think` | 2.61 s | eleven_text_to_sound_v3 | 3 s | 2026-12-07 | Deep thoughtful hmmm humming of a fat old man pondering, comedic, non-verbal, no words |
| `sfx/santa_oof` | 0.75 s | eleven_text_to_sound_v3 | 0.8 s | 2026-12-07 | Deep comedic oof grunt of a fat old man hit in the belly, non-verbal |
| `sfx/ko_thud` | 1.40 s | eleven_text_to_sound_v3 | 1.5 s | 2026-12-07 | Heavy body falling backwards into deep soft snow, big muffled thud and a snow poof |
| `sfx/santa_chuckle` | 2.01 s | eleven_text_to_sound_v3 | 2 s | 2026-12-07 | Smug low short chuckle of a fat jolly old man, satisfied, non-verbal, no words |
| `sfx/reload_rattle` | 0.88 s | eleven_text_to_sound_v3 | 1.5 s | 2026-12-07 | Snowballs tumbling and rattling down a wooden hopper into a cannon, soft thuds |
| `sfx/item_goggles` | 1.00 s | eleven_text_to_sound_v3 | 1.5 s | 2026-12-07 | Rubber goggles squeaking onto a face, then a soft breathy lens-fogging hiss |
| `sfx/item_compress` | 1.23 s | eleven_text_to_sound_v3 | 1.5 s | 2026-12-07 | Wet cold gel pack squishing, followed by a short icy cold hiss |
| `sfx/item_carrot` | 1.24 s | eleven_text_to_sound_v3 | 1.5 s | 2026-12-07 | Crunchy carrot bite, then a magical sparkly twinkling chime |
| `sfx/dryer_loop` | 3.01 s (loop) | eleven_text_to_sound_v3 | 3 s | 2026-12-07 | Small electric hair dryer whirring, steady fan blowing, continuous |
| `sfx/melt_sizzle` | 1.49 s | eleven_text_to_sound_v3 | 1.5 s | 2026-12-07 | Snowball melting with a hot sizzle and dripping water, short steamy hiss |
| `sfx/item_musicbox` | 3.95 s | eleven_text_to_sound_v3 | 4 s | 2026-12-07 | Music box winding crank clicking, then a slow sleepy simple original lullaby tinkling on the music box |
| `sfx/item_mitten` | 0.94 s | eleven_text_to_sound_v3 | 1.2 s | 2026-12-07 | Woolen mitten squishing and firmly packing a snowball, crunchy snow compression |
| `sfx/item_weight_lift` | 1.48 s | eleven_text_to_sound_v3 | 1.6 s | 2026-12-08 | Heavy cast iron weight slowly lifted off a wooden table, grinding iron scrape and a long strained creaking metal groan, comedic cartoon effort, no voice |
| `sfx/item_weight_drop` | 1.47 s | eleven_text_to_sound_v3 | 1.5 s | 2026-12-08 | Huge cartoon one-ton iron weight landing with a massive deep THUD and metallic CLONK, followed by a springy wobbly boing, comedic |
| `sfx/peek_reveal` | 0.92 s | eleven_text_to_sound_v3 | 1 s | 2026-12-07 | Soft magical lens focus ping with a small sparkle, short |
| `sfx/zzz_chime` | 1.49 s | eleven_text_to_sound_v3 | 1.5 s | 2026-12-07 | Soft dreamy descending chime, sleepy magical twinkle |
| `sfx/round_bell` | 1.49 s | eleven_text_to_sound_v3 | 1.5 s | 2026-12-07 | Single bright boxing ring bell ding for a round start, with a sleigh bell shimmer |
| `sfx/funded_chime` | 1.45 s | eleven_text_to_sound_v3 | 1.5 s | 2026-12-07 | Cheerful sparkly sleigh bell chime, success notification |
| `sfx/error_blip` | 0.32 s | eleven_text_to_sound_v3 | 0.6 s | 2026-12-07 | Short soft low double blip, gentle muted error notification |
| `sfx/musicbox_lullaby` | 7.01 s (loop) | eleven_text_to_sound_v3 | 7 s | 2026-12-07 | Gentle music box slowly playing a sleepy original lullaby melody, delicate tinkling steel comb notes, simple tune in a major key, soft and dreamy, steady tempo, continuous, no winding, no clicks |
