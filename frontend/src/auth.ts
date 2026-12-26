import { create } from "zustand";
import type { UserDto } from "./types";

const KEY = "mirro.session";

interface Stored {
  token: string;
  user: UserDto;
}

function load(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

interface AuthState {
  token: string | null;
  user: UserDto | null;
  setSession(token: string, user: UserDto): void;
  logout(): void;
}

const stored = load();

export const useAuth = create<AuthState>((set) => ({
  token: stored?.token ?? null,
  user: stored?.user ?? null,
  setSession(token, user) {
    try {
      localStorage.setItem(KEY, JSON.stringify({ token, user }));
    } catch {
      /* storage can be unavailable (private mode); the session then lasts until reload */
    }
    set({ token, user });
  },
  logout() {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    set({ token: null, user: null });
  },
}));
