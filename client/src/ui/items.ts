import type { ItemId } from '../game/types';

// GDD §6 names and flavor text.
export const ITEMS: Record<Exclude<ItemId, 0>, { name: string; effect: string; flavor: string }> = {
  1: { name: 'Rudolph Goggles', effect: 'Privately peek at the next snowball. Only you learn it.', flavor: 'Red-nose vision. Sees through snow, not through your bad choices.' },
  2: { name: 'Snow Compress', effect: 'Remove 1 bump. No effect at 0 bumps.', flavor: 'Cold. Wet. Medically questionable.' },
  3: { name: 'Magic Carrot', effect: 'Swap the next snowball: rock becomes plain, plain becomes rock.', flavor: 'Wave it at the cannon. Things get… swapped.' },
  4: { name: 'Hair Dryer', effect: 'Melt the next snowball out. Everyone sees what it was. Your turn continues.', flavor: "Plugged into what, exactly? Don't ask." },
  5: { name: 'Lullaby Music Box', effect: 'Santa dozes off and skips his next turn.', flavor: 'Plays the most boring song ever written.' },
  6: { name: 'One-Ton Weight', effect: "Next snowball gets a 1T weight packed in: if it's a rock, 2 bumps. Wasted on plain snow.", flavor: 'Borrowed from a cartoon. Do not drop on toes.' },
};
