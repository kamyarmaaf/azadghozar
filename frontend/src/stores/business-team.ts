import { createStore } from 'zustand/vanilla';
import { addBusinessMember, fetchBusinessMembers, removeBusinessMember, updateBusinessMember,
  type BusinessMember } from '@/lib/business-api';

type MemberInput = Parameters<typeof addBusinessMember>[0];
type MemberUpdate = Parameters<typeof updateBusinessMember>[1];
interface TeamState {
  members: BusinessMember[]; next: string | null; loaded: boolean; loading: boolean;
  saving: boolean; retryReset: boolean; loadError: string; mutationError: string;
  load: (reset?: boolean) => Promise<void>;
  add: (input: MemberInput) => Promise<BusinessMember | null>;
  update: (id: number, input: MemberUpdate) => Promise<BusinessMember | null>;
  remove: (id: number) => Promise<boolean>;
}
const message = (error: unknown) => error instanceof Error ? error.message : 'ارتباط با سرور ناموفق بود؛ دوباره تلاش کنید.';
const merge = (rows: BusinessMember[]) => Array.from(new Map(rows.map(row => [row.id, row])).values());

// Each mounted account/business gets its own store. Delayed responses remain in that scope.
export function createBusinessTeamStore() {
  return createStore<TeamState>()((set, get) => ({
    members: [], next: null, loaded: false, loading: false, saving: false, retryReset: true, loadError: '', mutationError: '',
    load: async (reset = false) => {
      const state = get();
      if (!reset && state.loadError) reset = state.retryReset;
      if (state.loading || state.saving || (!reset && state.loaded && !state.next)) return;
      set({ loading: true, loadError: '', retryReset: reset });
      try {
        const page = await fetchBusinessMembers(reset ? null : state.next);
        set({ members: merge(reset ? page.results : [...get().members, ...page.results]), next: page.next, loaded: true });
      } catch (error) { set({ loadError: message(error) }); }
      finally { set({ loading: false }); }
    },
    add: async (input) => {
      if (get().saving || get().loading) return null;
      set({ saving: true, mutationError: '' });
      try {
        const member = await addBusinessMember(input);
        set({ members: [member, ...get().members.filter(row => row.id !== member.id)] });
        return member;
      } catch (error) { set({ mutationError: message(error) }); return null; }
      finally { set({ saving: false }); }
    },
    update: async (id, input) => {
      if (get().saving || get().loading) return null;
      set({ saving: true, mutationError: '' });
      try {
        const member = await updateBusinessMember(id, input);
        set({ members: get().members.map(row => row.id === id ? member : row) });
        return member;
      } catch (error) { set({ mutationError: message(error) }); return null; }
      finally { set({ saving: false }); }
    },
    remove: async (id) => {
      if (get().saving || get().loading) return false;
      set({ saving: true, mutationError: '' });
      try {
        await removeBusinessMember(id);
        set({ members: get().members.filter(row => row.id !== id) });
        return true;
      } catch (error) { set({ mutationError: message(error) }); return false; }
      finally { set({ saving: false }); }
    },
  }));
}
