import { create } from 'zustand';
import type { Profile } from '../lib/types';
import { getSession, signIn as dbSignIn, signOut as dbSignOut } from '../lib/db';

interface AuthState {
  profile: Profile | null;
  email: string;
  loading: boolean;
  initialized: boolean;
  init: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setProfile: (p: Profile) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  profile: null,
  email: '',
  loading: true,
  initialized: false,
  init: async () => {
    try {
      const session = await getSession();
      set({
        profile: session?.profile ?? null,
        email: session?.email ?? '',
        loading: false,
        initialized: true,
      });
    } catch {
      set({ profile: null, loading: false, initialized: true });
    }
  },
  login: async (email, password) => {
    const session = await dbSignIn(email, password);
    set({ profile: session.profile, email: session.email });
  },
  logout: async () => {
    await dbSignOut();
    set({ profile: null, email: '' });
  },
  setProfile: (p) => set({ profile: p }),
}));
