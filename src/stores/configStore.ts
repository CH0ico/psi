import { create } from 'zustand';
import type { AppConfig, SystemStatus } from '@/types';

interface ConfigStore {
  config: AppConfig | null;
  status: SystemStatus | null;
  configLoading: boolean;
  statusLoading: boolean;
  error: string | null;

  fetchConfig: () => Promise<void>;
  fetchStatus: () => Promise<void>;
  updateConfig: (data: Partial<AppConfig>) => Promise<void>;
}

export const useConfigStore = create<ConfigStore>((set) => ({
  config: null,
  status: null,
  configLoading: false,
  statusLoading: false,
  error: null,

  fetchConfig: async () => {
    set({ configLoading: true, error: null });
    try {
      const res = await fetch('/api/config');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      set({ config: data.data || data, configLoading: false });
    } catch (err) {
      set({ error: (err as Error).message, configLoading: false });
    }
  },

  fetchStatus: async () => {
    set({ statusLoading: true, error: null });
    try {
      const res = await fetch('/api/status');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      set({ status: data.data || data, statusLoading: false });
    } catch (err) {
      set({ error: (err as Error).message, statusLoading: false });
    }
  },

  updateConfig: async (data: Partial<AppConfig>) => {
    set({ error: null });
    const res = await fetch('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }
  },
}));
