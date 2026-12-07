# Audio sources

All game audio is synthesized at runtime with the Web Audio API in `src/audio.ts`
(oscillators, filtered white noise, gain envelopes). There are no audio files in
the repo and no third-party samples, so there is nothing to license or attribute.

| Cue | How it is made |
|---|---|
| poomf (cannon) | band-passed noise burst at 180 Hz + sine drop 140 to 50 Hz |
| fwump (plain snow) | band-passed noise at 900 Hz |
| bonk (rock) | square 520 to 180 Hz + sine 900 to 300 Hz |
| boing (bump) | triangle sweep 220 to 660 Hz |
| melt (hair dryer reveal) | high noise + falling sine |
| sparkle (item use) | four-note triangle arpeggio |
| peek (goggles) | short rising sine |
| snore (music box) | two low sawtooth wobbles |
| reload | three-note triangle arpeggio |
| win / lose | four-note rising / falling triangle phrases |
| fuse hiss, hair dryer whirr (loops) | looped band-passed noise at 5 kHz / 1.4 kHz |
