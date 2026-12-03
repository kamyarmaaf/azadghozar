'use client';

import { create } from 'zustand';
import { ApiError, getAuthSessionVersion, getRefreshToken, REFRESH_TOKEN_KEY } from '@/lib/api';
import { persist } from 'zustand/middleware';
import { toast } from 'sonner';
import {
  claimReferralReward,
  clearSession,
  revokeSession,
  completeSignup,
  createRoleChange,
  fetchCurrentUser,
  fetchMyRoleChanges,
  fetchReferralStats,
  passwordLogin,
  requestLoginOtp,
  requestSignupOtp,
  updateCurrentUserProfile,
  updateBusinessMedia,
  updateProfilePhoto,
  verifyLoginOtp,
  verifySignupOtp,
  type AuthUser,
  type ReferralRecord,
  type ReferralState,
  type RoleChangeRequest,
  type ProfileUpdateInput,
  type SignupCompleteInput,
  type UserRole,
} from '@/lib/account-api';
import { useNotifications } from '@/stores/notifications';
import { useFavorites } from '@/stores/favorites';
import { acceptPhoneChangeSession, verifyPhoneChangeCode } from '@/lib/phone-change-api';

export type { AuthUser, ReferralRecord, ReferralState, UserRole };
export type PendingRoleChange = RoleChangeRequest;

export const roleLabels: Record<UserRole, string> = {
  buyer: 'خریدار',
  seller: 'فروشنده شخصی',
  gallery: 'نمایشگاه‌دار',
  agency: 'نمایندگی',
  expert: 'کارشناس خودرو',
  admin: 'مدیر سامانه',
  org: 'مدیریت سازمان منطقه آزاد',
  free_zone_supervisor: 'پنل نظارت منطقه آزاد',
  smart_id_operator: 'اپراتور شناسنامه هوشمند',
};

export const roleColors: Record<UserRole, string> = {
  buyer: 'text-blue-500',
  seller: 'text-green-500',
  gallery: 'text-purple-500',
  agency: 'text-indigo-500',
  expert: 'text-cyan-600',
  admin: 'text-red-500',
  org: 'text-amber-600',
  free_zone_supervisor: 'text-orange-600',
  smart_id_operator: 'text-teal-600',
};

const defaultReferralState: ReferralState = {
  referralCount: 0,
  totalEarnings: 0,
  availableCredit: 0,
  unclaimedRewards: 0,
  referralRecords: [],
};

interface AuthState {
  currentUser: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  _hasHydrated: boolean;
  referral: ReferralState;
  pendingRoleChange: PendingRoleChange | null;
  setHasHydrated: () => void;
  requestRegistrationOtp: (
    phoneNumber: string,
    role: UserRole,
    referralCode?: string,
  ) => Promise<void>;
  confirmRegistrationOtp: (
    phoneNumber: string,
    otp: string,
  ) => Promise<AuthUser>;
  finishRegistration: (input: SignupCompleteInput) => Promise<AuthUser>;
  loginWithPassword: (
    identifier: string,
    password: string,
  ) => Promise<AuthUser>;
  requestSmsLogin: (phoneNumber: string) => Promise<{ resendIn: number }>;
  confirmSmsLogin: (
    phoneNumber: string,
    otp: string,
  ) => Promise<AuthUser>;
  refreshSession: () => Promise<AuthUser | null>;
  updateProfile: (input: ProfileUpdateInput) => Promise<AuthUser>;
  updateBusinessImages: (input: {
    businessLogo?: File;
    businessCover?: File;
  }) => Promise<AuthUser>;
  updateProfilePhoto: (photo: File) => Promise<AuthUser>;
  confirmPhoneChange: (id: string, otp: string, signal?: AbortSignal) => Promise<AuthUser>;
  logout: () => void;
  updateRole: (newRole: UserRole) => void;
  setPendingRoleChange: (request: PendingRoleChange | null) => void;
  submitRoleChange: (
    toRole: UserRole,
    reason: string,
  ) => Promise<PendingRoleChange>;
  loadRoleChanges: () => Promise<PendingRoleChange | null>;
  loadReferralState: () => Promise<void>;
  claimReward: (recordId: string) => Promise<void>;
}

function authenticatedState(user: AuthUser) {
  return {
    currentUser: user,
    isAuthenticated: true,
    isLoading: false,
  };
}

function closeServerSession(refresh: string, loggedOutVersion: string): void {
  void revokeSession(refresh).catch(() => {
    if (getAuthSessionVersion() !== loggedOutVersion) return;
    toast.error('خروج روی این دستگاه انجام شد، اما بستن نشست در سرور کامل نشد.', {
      id: 'server-session-logout',
      action: { label: 'تلاش دوباره', onClick: () => closeServerSession(refresh, loggedOutVersion) },
    });
  });
}

let profileMutation: Promise<void> = Promise.resolve();
let profileMutationVersion: string | null = null;
let profileRevision = 0;
export function queueAccountProfileTask<T>(operation: () => Promise<T>): Promise<T> {
  const version = getAuthSessionVersion();
  if (profileMutationVersion !== version) {
    profileMutation = Promise.resolve();
    profileMutationVersion = version;
  }
  const pending = profileMutation.then(async () => {
    if (version !== getAuthSessionVersion()) throw new ApiError("نشست تغییر کرده است.", 409, null);
    profileRevision++;
    try {
      const result = await operation();
      if (version !== getAuthSessionVersion()) throw new ApiError("نشست تغییر کرده است.", 409, null);
      return result;
    } finally {
      // A cancelled write from the previous account must not invalidate the
      // new account's refresh that started after the storage/session switch.
      if (version === getAuthSessionVersion()) profileRevision++;
    }
  });
  profileMutation = pending.then(() => {}, () => {});
  return pending;
}
function queueProfileMutation(operation: () => Promise<AuthUser>, apply: (user: AuthUser) => void) {
  const version = getAuthSessionVersion();
  return queueAccountProfileTask(async () => {
    const user = await operation();
    if (version !== getAuthSessionVersion()) throw new ApiError("نشست تغییر کرده است.", 409, null);
    apply(user);
    return user;
  });
}

export const useAuth = create<AuthState>()(
  persist(
    (set, get) => ({
      currentUser: null,
      isAuthenticated: false,
      isLoading: false,
      _hasHydrated: false,
      referral: defaultReferralState,
      pendingRoleChange: null,

      setHasHydrated: () => set({ _hasHydrated: true }),

      requestRegistrationOtp: async (phoneNumber, role, referralCode) => {
        set({ isLoading: true });
        try {
          await requestSignupOtp({ phoneNumber, role, referralCode });
        } finally {
          set({ isLoading: false });
        }
      },

      confirmRegistrationOtp: async (phoneNumber, otp) => {
        set({ isLoading: true });
        try {
          const user = await verifySignupOtp(phoneNumber, otp);
          set(authenticatedState(user));
          return user;
        } finally {
          set({ isLoading: false });
        }
      },

      finishRegistration: async (input) => {
        set({ isLoading: true });
        try {
          const result = await completeSignup(input);
          if (result.sessionVersion !== getAuthSessionVersion()) throw new ApiError("نشست تغییر کرده است.", 409, null);
          set(authenticatedState(result.user));
          return result.user;
        } finally {
          set({ isLoading: false });
        }
      },

      loginWithPassword: async (identifier, password) => {
        set({ isLoading: true });
        try {
          const user = await passwordLogin(identifier, password);
          set(authenticatedState(user));
          void get().loadReferralState().catch(() => {});
          void get().loadRoleChanges().catch(() => {});
          return user;
        } finally {
          set({ isLoading: false });
        }
      },

      requestSmsLogin: async (phoneNumber) => {
        set({ isLoading: true });
        try {
          return await requestLoginOtp(phoneNumber);
        } finally {
          set({ isLoading: false });
        }
      },

      confirmSmsLogin: async (phoneNumber, otp) => {
        set({ isLoading: true });
        try {
          const user = await verifyLoginOtp(phoneNumber, otp);
          set(authenticatedState(user));
          void get().loadReferralState().catch(() => {});
          void get().loadRoleChanges().catch(() => {});
          return user;
        } finally {
          set({ isLoading: false });
        }
      },

      refreshSession: async () => {
        const userId = get().currentUser?.id;
        const revision = profileRevision;
        const version = getAuthSessionVersion();
        try {
          const user = await fetchCurrentUser();
          if (version !== getAuthSessionVersion() || revision !== profileRevision) return null;
          set(authenticatedState(user));
          return user;
        } catch (error) {
          if (version !== getAuthSessionVersion() && !(
            error instanceof ApiError && [401, 403].includes(error.status) &&
            !getRefreshToken() && get().currentUser?.id === userId
          )) return null;
          // A temporary network/server failure must not log the user out.
          if (!(error instanceof ApiError) || ![401, 403].includes(error.status)) return null;
          clearSession();
          useFavorites.getState().reset();
          set({
            currentUser: null,
            isAuthenticated: false,
            isLoading: false,
            referral: defaultReferralState,
            pendingRoleChange: null,
          });
          return null;
        }
      },

      updateProfile: async (input) => {
        set({ isLoading: true });
        try {
          return await queueProfileMutation(() => updateCurrentUserProfile(input), user => set(authenticatedState(user)));
        } finally {
          set({ isLoading: false });
        }
      },

      updateBusinessImages: async (input) => {
        set({ isLoading: true });
        try {
          return await queueProfileMutation(() => updateBusinessMedia(input), user => set(authenticatedState(user)));
        } finally {
          set({ isLoading: false });
        }
      },

      updateProfilePhoto: async (photo) => {
        return queueProfileMutation(() => updateProfilePhoto(photo), user => set(authenticatedState(user)));
      },

      confirmPhoneChange: async (id, otp, signal) => {
        const version = getAuthSessionVersion();
        const ownerId = get().currentUser?.id;
        if (!ownerId) throw new ApiError('ابتدا وارد حساب شوید.', 401, null);
        const result = await queueAccountProfileTask(() => verifyPhoneChangeCode(id, 'new', otp, signal));
        if (get().currentUser?.id !== ownerId) throw new ApiError('حساب کاربری تغییر کرده است.', 409, null);
        const user = acceptPhoneChangeSession(result, version, ownerId);
        profileRevision++;
        set(authenticatedState(user));
        return user;
      },

      logout: () => {
        const refresh = getRefreshToken();
        set({ isLoading: false });
        clearSession();
        useFavorites.getState().reset();
        set({
          currentUser: null,
          isAuthenticated: false,
          referral: defaultReferralState,
          pendingRoleChange: null,
        });
        if (refresh) closeServerSession(refresh, getAuthSessionVersion());
      },

      updateRole: (newRole) => {
        const currentUser = get().currentUser;
        if (!currentUser) return;
        set({ currentUser: { ...currentUser, role: newRole } });
      },

      setPendingRoleChange: (pendingRoleChange) => {
        set({ pendingRoleChange });
      },

      submitRoleChange: async (toRole, reason) => {
        const version = getAuthSessionVersion();
        const request = await createRoleChange({ toRole, reason });
        if (version !== getAuthSessionVersion()) throw new ApiError("نشست تغییر کرده است.", 409, null);
        set({ pendingRoleChange: request });
        return request;
      },

      loadRoleChanges: async () => {
        if (!get().isAuthenticated) return null;
        const version = getAuthSessionVersion();
        const requests = await fetchMyRoleChanges();
        if (version !== getAuthSessionVersion()) return null;
        const latest = requests[0] || null;
        set({ pendingRoleChange: latest });
        if (latest?.status === 'approved') {
          await get().refreshSession();
        }
        return latest;
      },

      loadReferralState: async () => {
        if (!get().isAuthenticated) return;
        const version = getAuthSessionVersion();
        const referral = await fetchReferralStats();
        if (version !== getAuthSessionVersion()) return;
        set({ referral });
      },

      claimReward: async (recordId) => {
        await claimReferralReward(recordId);
        await get().loadReferralState();
      },
    }),
    {
      name: 'azadgozar-auth',
      partialize: (state) => ({
        currentUser: state.currentUser,
        isAuthenticated: state.isAuthenticated,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated();
        if (state?.isAuthenticated) {
          void state.refreshSession();
        }
      },
    },
  ),
);


// Invalidate pending favorites requests whenever the account identity changes.
useAuth.subscribe((state, previous) => {
  if (state.currentUser?.id !== previous.currentUser?.id) {
    useNotifications.getState().reset();
    useFavorites.getState().reset();
    useAuth.setState({ referral: defaultReferralState, pendingRoleChange: null });
  }
});

export function subscribeAuthSessionChanges() {
  if (typeof window === 'undefined') return () => {};
  const synchronize = (event: StorageEvent) => {
    if (event.storageArea !== window.localStorage || (event.key !== null && event.key !== REFRESH_TOKEN_KEY)) return;
    // Another tab owns this change. Clear this tab's private state without
    // deleting the shared tokens, then obtain the actual identity from the API.
    const token = getRefreshToken();
    useAuth.setState({ currentUser: null, isAuthenticated: Boolean(token), isLoading: Boolean(token),
      referral: defaultReferralState, pendingRoleChange: null });
    if (token) {
      const version = getAuthSessionVersion();
      void useAuth.getState().refreshSession().finally(() => {
        if (version === getAuthSessionVersion()) useAuth.setState({ isLoading: false });
      });
    }
  };
  window.addEventListener('storage', synchronize);
  return () => window.removeEventListener('storage', synchronize);
}
