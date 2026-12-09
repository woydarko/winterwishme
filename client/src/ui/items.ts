import type { ItemId } from '../game/types';

// GDD §6 names. Copy kept short and plain (owner).
export const ITEMS: Record<Exclude<ItemId, 0>, { name: string; effect: string; flavor: string }> = {
  1: { name: 'Rudolph Goggles', effect: 'Shows you if the next snowball is a rock or snow. Only you see it.', flavor: 'Red nose, clear view.' },
  2: { name: 'Snow Compress', effect: 'Gives you back 1 gingerbread.', flavor: 'Cold, but it helps.' },
  3: { name: 'Magic Carrot', effect: 'Flips the next snowball: a rock becomes snow, snow becomes a rock.', flavor: 'Wave it at the cannon.' },
  4: { name: 'Hair Dryer', effect: 'Melts the next snowball so everyone sees what it was. It is thrown away and you keep your turn.', flavor: "Don't ask where it's plugged in." },
  5: { name: 'Lullaby Music Box', effect: 'Santa falls asleep and misses his next turn.', flavor: 'The most boring song at the North Pole.' },
  6: { name: 'One-Ton Weight', effect: 'If the next snowball is a rock, it takes 2 gingerbread instead of 1.', flavor: 'Mind your toes.' },
};

let iconOf: (id: ItemId) => string | null = () => null;
/** main.ts wires in the scene's renders of the 3D item models (scene.itemIcon). */
export const setItemIcons = (f: typeof iconOf) => { iconOf = f; };
/** `<img>` of the item's 3D model, or '' before the scene is ready. */
export const itemIcon = (id: ItemId, cls = 'item-icon') => {
  const src = iconOf(id);
  return src ? `<img class="${cls}" src="${src}" alt="" aria-hidden="true">` : '';
};
