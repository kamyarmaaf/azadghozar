'use client';

import { create } from 'zustand';
import {
  addListingFavorite,
  fetchListingFavorites,
  removeListingFavorite,
  type VehicleListing,
} from '@/lib/listing-api';

interface FavoritesState {
  listings: VehicleListing[];
  favoriteIds: number[];
  mutatingIds: number[];
  isLoading: boolean;
  hasLoaded: boolean;
  error: string;
  loadFavorites: (force?: boolean) => Promise<void>;
  toggleFavorite: (listing: { id: number }) => Promise<boolean>;
  removeFavorite: (listingId: number) => Promise<void>;
  reset: () => void;
}

const initialState = {
  listings: [],
  favoriteIds: [],
  mutatingIds: [],
  isLoading: false,
  hasLoaded: false,
  error: '',
};

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'دریافت علاقه‌مندی‌ها انجام نشد.';
}

let sessionVersion = 0;
let mutationVersion = 0;

export const useFavorites = create<FavoritesState>((set, get) => ({
  ...initialState,

  loadFavorites: async (force = false) => {
    if (get().isLoading || (get().hasLoaded && !force)) return;
    if (get().mutatingIds.length) return;
    const session = sessionVersion;
    const revision = mutationVersion;
    set({ isLoading: true, error: '' });
    try {
      let page = 1;
      const byId = new Map<number, VehicleListing>();
      while (session === sessionVersion) {
        const response = await fetchListingFavorites(page++);
        for (const favorite of response.results) byId.set(favorite.listing.id, favorite.listing);
        if (!response.next) break;
      }
      if (session !== sessionVersion || revision !== mutationVersion) return;
      const listings = [...byId.values()];
      set({
        listings,
        favoriteIds: listings.map((listing) => listing.id),
        hasLoaded: true,
      });
    } catch (error) {
      if (session !== sessionVersion) return;
      set({ error: errorMessage(error), hasLoaded: false });
      throw error;
    } finally {
      if (session === sessionVersion) {
        set({ isLoading: false });
        if (revision !== mutationVersion) void get().loadFavorites(true).catch(() => undefined);
      }
    }
  },

  toggleFavorite: async (listing) => {
    const isFavorite = get().favoriteIds.includes(listing.id);
    if (get().mutatingIds.includes(listing.id)) return isFavorite;
    const session = sessionVersion;
    mutationVersion++;
    set((state) => ({
      mutatingIds: [...new Set([...state.mutatingIds, listing.id])],
      error: '',
    }));
    try {
      if (isFavorite) {
        await removeListingFavorite(listing.id);
        if (session !== sessionVersion) return false;
        set((state) => ({
          listings: state.listings.filter((item) => item.id !== listing.id),
          favoriteIds: state.favoriteIds.filter((id) => id !== listing.id),
        }));
        return false;
      }

      const favorite = await addListingFavorite(listing.id);
      if (session !== sessionVersion) return false;
      set((state) => ({
        listings: [
          favorite.listing,
          ...state.listings.filter((item) => item.id !== listing.id),
        ],
        favoriteIds: [
          listing.id,
          ...state.favoriteIds.filter((id) => id !== listing.id),
        ],
      }));
      return true;
    } catch (error) {
      if (session !== sessionVersion) return false;
      set({ error: errorMessage(error) });
      throw error;
    } finally {
      if (session === sessionVersion) {
        set((state) => ({ mutatingIds: state.mutatingIds.filter((id) => id !== listing.id) }));
        if (!get().hasLoaded) void get().loadFavorites(true).catch(() => undefined);
      }
    }
  },

  removeFavorite: async (listingId) => {
    if (get().mutatingIds.includes(listingId)) return;
    const session = sessionVersion;
    mutationVersion++;
    set((state) => ({
      mutatingIds: [...state.mutatingIds, listingId],
      error: '',
    }));
    try {
      await removeListingFavorite(listingId);
      if (session !== sessionVersion) return;
      set((state) => ({
        listings: state.listings.filter((item) => item.id !== listingId),
        favoriteIds: state.favoriteIds.filter((id) => id !== listingId),
      }));
    } catch (error) {
      if (session !== sessionVersion) return;
      set({ error: errorMessage(error) });
      throw error;
    } finally {
      if (session === sessionVersion) {
        set((state) => ({ mutatingIds: state.mutatingIds.filter((id) => id !== listingId) }));
        if (!get().hasLoaded) void get().loadFavorites(true).catch(() => undefined);
      }
    }
  },

  reset: () => { sessionVersion++; mutationVersion++; set(initialState); },
}));
