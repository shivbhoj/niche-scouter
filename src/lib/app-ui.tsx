"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import type { BrandVoiceProfileDTO } from "@/lib/brand-voice";

const ACTIVE_VOICE_STORAGE_KEY = "niche-scouter:active-voice-id";

export interface PendingReveal {
  marketId: string;
  rank: number;
  nicheName?: string;
}

interface Me {
  signedIn: boolean;
  email: string | null;
  credits: number;
}

interface AppUiState {
  me: Me;
  loadingMe: boolean;
  refreshMe: () => Promise<void>;
  brandVoices: BrandVoiceProfileDTO[];
  loadingVoices: boolean;
  activeVoiceId: string | null;
  activeVoice: BrandVoiceProfileDTO | null;
  selectVoice: (id: string | null) => void;
  refreshBrandVoices: () => Promise<void>;
  showAuth: boolean;
  showPaywall: boolean;
  pendingReveal: PendingReveal | null;
  openAuth: (pending?: PendingReveal) => void;
  openPaywall: (pending?: PendingReveal) => void;
  close: () => void;
}

const AppUiContext = createContext<AppUiState | null>(null);

export function AppUiProvider({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const [me, setMe] = useState<Me>({ signedIn: false, email: null, credits: 0 });
  const [loadingMe, setLoadingMe] = useState(true);
  const [brandVoices, setBrandVoices] = useState<BrandVoiceProfileDTO[]>([]);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [activeVoiceId, setActiveVoiceId] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [showPaywall, setShowPaywall] = useState(false);
  const [pendingReveal, setPendingReveal] = useState<PendingReveal | null>(null);

  const selectVoice = useCallback((id: string | null) => {
    setActiveVoiceId(id);
    try {
      if (id) {
        window.localStorage.setItem(ACTIVE_VOICE_STORAGE_KEY, id);
      } else {
        window.localStorage.removeItem(ACTIVE_VOICE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors in private browsing.
    }
  }, []);

  const refreshBrandVoices = useCallback(async () => {
    setLoadingVoices(true);
    try {
      const res = await fetch("/api/brand-voice");
      if (!res.ok) {
        setBrandVoices([]);
        return;
      }
      const data = await res.json();
      const profiles: BrandVoiceProfileDTO[] = Array.isArray(data.profiles) ? data.profiles : [];
      setBrandVoices(profiles);
      setActiveVoiceId((current) => {
        if (current && profiles.some((p) => p.id === current)) return current;
        try {
          const saved = window.localStorage.getItem(ACTIVE_VOICE_STORAGE_KEY);
          if (saved && profiles.some((p) => p.id === saved)) return saved;
        } catch {
          // Ignore storage errors.
        }
        return null;
      });
    } finally {
      setLoadingVoices(false);
    }
  }, []);

  const refreshMe = useCallback(async () => {
    setLoadingMe(true);
    try {
      const res = await fetch("/api/me");
      const data = await res.json();
      if (data.signedIn) {
        setMe({ signedIn: true, email: data.email, credits: data.credits });
        void refreshBrandVoices();
      } else {
        setMe({ signedIn: false, email: null, credits: 0 });
        setBrandVoices([]);
        setActiveVoiceId(null);
      }
    } finally {
      setLoadingMe(false);
    }
  }, [refreshBrandVoices]);

  useEffect(() => {
    // Fetching our own session-derived state on mount/session-change; the
    // setState calls happen asynchronously after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (status !== "loading") void refreshMe();
  }, [status, refreshMe]);

  const openAuth = useCallback((pending?: PendingReveal) => {
    setPendingReveal(pending ?? null);
    setShowAuth(true);
    setShowPaywall(false);
  }, []);

  const openPaywall = useCallback((pending?: PendingReveal) => {
    setPendingReveal(pending ?? null);
    setShowPaywall(true);
    setShowAuth(false);
  }, []);

  const close = useCallback(() => {
    setShowAuth(false);
    setShowPaywall(false);
  }, []);

  const activeVoice = brandVoices.find((v) => v.id === activeVoiceId) ?? null;

  return (
    <AppUiContext.Provider
      value={{
        me,
        loadingMe,
        refreshMe,
        brandVoices,
        loadingVoices,
        activeVoiceId: activeVoice?.id ?? null,
        activeVoice,
        selectVoice,
        refreshBrandVoices,
        showAuth,
        showPaywall,
        pendingReveal,
        openAuth,
        openPaywall,
        close,
      }}
    >
      {children}
    </AppUiContext.Provider>
  );
}

export function useAppUi() {
  const ctx = useContext(AppUiContext);
  if (!ctx) throw new Error("useAppUi must be used within AppUiProvider");
  return ctx;
}
