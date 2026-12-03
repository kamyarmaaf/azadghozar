import { createStore } from 'zustand/vanilla';
import { addBusinessMember, fetchBusinessMembers, removeBusinessMember, updateBusinessMember,
  type BusinessMember } from '@/lib/business-api';

type MemberInput = Parameters<typeof addBusinessMember>[0];
type MemberUpdate = Parameters<typeof updateBusinessMember>[1];
interface TeamState {
  members: BusinessMember[]; next: string | null; previous: string | null;
  cursor: string | null; query: string; loaded: boolean; loading: boolean;
  saving: boolean; loadError: string; mutationError: string;
  load: (input?: { cursor?: string | null; query?: string }) => Promise<void>;
  cancel: () => void;
  add: (input: MemberInput) => Promise<BusinessMember | null>;
  update: (id: number, input: MemberUpdate) => Promise<BusinessMember | null>;
  remove: (id: number) => Promise<boolean>;
}
const message = (error: unknown) => error instanceof Error ? error.message : 'ارتباط با سرور ناموفق بود؛ دوباره تلاش کنید.';

// A store belongs to exactly one mounted account/business. Only one read can win.
export function createBusinessTeamStore() {
  let controller: AbortController | null = null;
  let version = 0;
  let paused = false;
  return createStore<TeamState>()((set, get) => ({
    members: [], next: null, previous: null, cursor: null, query: '', loaded: false,
    loading: false, saving: false, loadError: '', mutationError: '',
    cancel: () => {
      paused = true; version++; controller?.abort(); controller = null;
      set({ loading: false });
    },
    load: async (input = {}) => {
      if (get().saving) return;
      paused = false; controller?.abort();
      const request = new AbortController(); controller = request;
      const current = ++version;
      const query = input.query === undefined ? get().query : input.query.trim();
      const cursor = input.cursor === undefined ? get().cursor : input.cursor;
      set({ query, cursor, members: [], next: null, previous: null, loaded: false, loading: true, loadError: '' });
      try {
        const page = await fetchBusinessMembers({ cursor, query, signal: request.signal });
        if (request.signal.aborted || version !== current) return;
        if (page.results.length === 0 && cursor) {
          await get().load({ cursor: null, query });
          return;
        }
        set({ members: page.results, next: page.next, previous: page.previous, loaded: true });
      } catch (error) {
        if (!request.signal.aborted && version === current) set({ loadError: message(error) });
      } finally {
        if (version === current) { set({ loading: false }); controller = null; }
      }
    },
    add: async input => {
      if (get().saving || get().loading) return null;
      set({ saving: true, mutationError: '' });
      try {
        const member = await addBusinessMember(input);
        set({ saving: false });
        if (!paused) await get().load();
        return member;
      } catch (error) { set({ mutationError: message(error) }); return null; }
      finally { set({ saving: false }); }
    },
    update: async (id, input) => {
      if (get().saving || get().loading) return null;
      set({ saving: true, mutationError: '' });
      try {
        const member = await updateBusinessMember(id, input);
        set({ saving: false });
        if (!paused) await get().load();
        return member;
      } catch (error) { set({ mutationError: message(error) }); return null; }
      finally { set({ saving: false }); }
    },
    remove: async id => {
      if (get().saving || get().loading) return false;
      set({ saving: true, mutationError: '' });
      try {
        await removeBusinessMember(id);
        set({ saving: false });
        if (!paused) await get().load();
        return true;
      } catch (error) { set({ mutationError: message(error) }); return false; }
      finally { set({ saving: false }); }
    },
  }));
}
