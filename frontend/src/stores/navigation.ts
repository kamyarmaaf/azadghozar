import { create } from 'zustand';
import { buildPageUrl, parseLegacyHash, parsePageLocation, type PageId } from '@/lib/routes';

export { allPageIds, type PageId } from '@/lib/routes';

interface NavigationState {
  currentPage: PageId;
  previousPages: PageId[];
  pageData: Record<string, unknown> | null;
  isReady: boolean;
  locationVersion: number;
  navigateTo: (page: PageId, data?: Record<string, unknown>) => void;
  goBack: () => void;
  setCurrentPage: (page: PageId) => void;
}

export const useNavigation = create<NavigationState>((set, get) => ({
  currentPage: 'home',
  previousPages: [],
  pageData: null,
  isReady: false,
  locationVersion: 0,

  navigateTo: (page, data = {}) => {
    const url = buildPageUrl(page, data);
    const parsedUrl = new URL(url, 'http://router.local');
    const location = parsePageLocation(parsedUrl.pathname, parsedUrl.search);

    if (typeof window !== 'undefined') {
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (currentUrl !== url) {
        const currentIndex = window.history.state?.azadgozarIndex ?? 0;
        window.history.pushState({ ...window.history.state, azadgozarIndex: currentIndex + 1 }, '', url);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    set({
      currentPage: location.page,
      previousPages: [...get().previousPages, get().currentPage],
      // Transient UI context stays in memory; route parameters survive refresh.
      pageData: Object.keys(data).length ? { ...data, ...location.data } : location.data,
      isReady: true,
    });
  },

  goBack: () => {
    if (typeof window !== 'undefined' && (window.history.state?.azadgozarIndex ?? 0) > 0) {
      window.history.back();
    } else {
      get().navigateTo('home');
    }
  },

  setCurrentPage: (page) => get().navigateTo(page),
}));

export function initRouter() {
  const syncLocation = () => {
    const legacy = parseLegacyHash(window.location.hash);
    const location = legacy ?? parsePageLocation(window.location.pathname, window.location.search);
    const state = { ...window.history.state, azadgozarIndex: window.history.state?.azadgozarIndex ?? 0 };
    // Replace old bookmarks rather than adding an extra Back entry.
    window.history.replaceState(state, '', legacy
      ? buildPageUrl(legacy.page, legacy.data ?? {})
      : `${window.location.pathname}${window.location.search}${window.location.hash}`);
    useNavigation.setState({ currentPage: location.page, pageData: location.data, isReady: true, locationVersion: useNavigation.getState().locationVersion + 1 });
  };

  syncLocation();
  window.addEventListener('popstate', syncLocation);
  window.addEventListener('hashchange', syncLocation);
  return () => {
    window.removeEventListener('popstate', syncLocation);
    window.removeEventListener('hashchange', syncLocation);
  };
}

// Existing integrations importing this name continue to work.
export const initHashRouter = initRouter;
