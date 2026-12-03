'use client';

import { create } from 'zustand';
import { addListingFavorite, fetchFavoriteStatuses, removeListingFavorite } from '@/lib/listing-api';

export const FAVORITE_STATUS_LIMIT = 256;
interface FavoritesState {
  favoriteIds: number[];
  knownIds: number[];
  mutatingIds: number[];
  revision: number;
  checkFavorites: (ids: number[], signal: AbortSignal) => Promise<void>;
  rememberFavorites: (ids: number[]) => void;
  toggleFavorite: (listing: { id: number }) => Promise<boolean>;
  removeFavorite: (listingId: number) => Promise<void>;
  reset: () => void;
}
const initialState = { favoriteIds: [] as number[], knownIds: [] as number[], mutatingIds: [] as number[], revision: 0 };
let sessionVersion = 0;
let mutationVersion = 0;

// Only small membership flags are shared. Full favorite pages live in the mounted view.
function remember(state: FavoritesState, ids: number[], favorites: number[]) {
  const knownIds = [...state.knownIds.filter(id => !ids.includes(id)), ...ids].slice(-FAVORITE_STATUS_LIMIT);
  const changed = new Set(ids), saved = new Set(favorites);
  return { knownIds, favoriteIds: knownIds.filter(id => changed.has(id) ? saved.has(id) : state.favoriteIds.includes(id)) };
}
export const useFavorites = create<FavoritesState>((set, get) => ({
  ...initialState,
  checkFavorites: async (ids, signal) => {
    const requested = [...new Set(ids)].filter(id => Number.isSafeInteger(id) && id > 0 && !get().mutatingIds.includes(id));
    if (!requested.length || signal.aborted) return;
    const session = sessionVersion, revision = mutationVersion;
    const saved = await fetchFavoriteStatuses(requested, signal);
    if (!signal.aborted && session === sessionVersion && revision === mutationVersion) set(state => remember(state, requested, saved));
  },
  rememberFavorites: ids => set(state => {
    const available = ids.filter(id => !state.mutatingIds.includes(id));
    return remember(state, available, available);
  }),
  toggleFavorite: async ({ id }) => {
    const state = get();
    if (state.mutatingIds.includes(id)) return state.favoriteIds.includes(id);
    const session = sessionVersion;
    mutationVersion++;
    set({ mutatingIds: [...state.mutatingIds, id] });
    try {
      // A heart may be clicked before its membership read finishes, or after cache eviction.
      const isFavorite = state.knownIds.includes(id) ? state.favoriteIds.includes(id) : (await fetchFavoriteStatuses([id])).includes(id);
      if (session !== sessionVersion) return false;
      if (isFavorite) await removeListingFavorite(id);
      else await addListingFavorite(id);
      if (session !== sessionVersion) return false;
      set(current => remember(current, [id], isFavorite ? [] : [id]));
      return !isFavorite;
    } finally {
      if (session === sessionVersion) {
        mutationVersion++;
        set(current => ({ mutatingIds: current.mutatingIds.filter(value => value !== id), revision: current.revision + 1 }));
      }
    }
  },
  removeFavorite: async id => {
    if (get().mutatingIds.includes(id)) return;
    const session = sessionVersion;
    mutationVersion++;
    set(state => ({ mutatingIds: [...state.mutatingIds, id] }));
    try {
      await removeListingFavorite(id);
      if (session === sessionVersion) set(state => remember(state, [id], []));
    } finally {
      if (session === sessionVersion) {
        mutationVersion++;
        set(state => ({ mutatingIds: state.mutatingIds.filter(value => value !== id), revision: state.revision + 1 }));
      }
    }
  },
  reset: () => { sessionVersion++; mutationVersion++; set(initialState); },
}));
