// src/store/unsavedEdits.ts
//
// Which settings cards hold an edit not yet saved (§167), so the setup
// screen can ask before Next or Finish later throws it away. Each card
// marks itself in its own edit / save / cancel handlers (events, never an
// effect). A card shared with Settings marks there too, which is harmless:
// only the setup screen reads it, and it clears the marks when it moves on.

import { create } from 'zustand';

export type UnsavedCard = 'business' | 'rates' | 'fitRules';

interface UnsavedEdits {
  cards: Partial<Record<UnsavedCard, true>>;
  mark: (card: UnsavedCard, unsaved: boolean) => void;
  clear: () => void;
}

export const useUnsavedEdits = create<UnsavedEdits>((set) => ({
  cards: {},
  mark: (card, unsaved) =>
    set((s) => {
      const cards = { ...s.cards };
      if (unsaved) cards[card] = true;
      else delete cards[card];
      return { cards };
    }),
  clear: () => set({ cards: {} }),
}));
