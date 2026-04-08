import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { getDb } from '../db/client';
import { settings } from '../db/schema';

export type ThemePref = 'system' | 'light' | 'dark';
export type CurrencyFormat = 'short' | 'full';

export interface AppSettings {
  theme: ThemePref;
  defaultAccountId: string | null;
  currencyFormat: CurrencyFormat;
}

interface SettingsContextValue extends AppSettings {
  setSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  formatAmount: (n: number) => string;
}

const DEFAULTS: AppSettings = {
  theme: 'system',
  defaultAccountId: null,
  currencyFormat: 'short',
};

export const SettingsContext = createContext<SettingsContextValue>({
  ...DEFAULTS,
  setSetting: () => {},
  formatAmount: (n) => `₹${Math.round(Math.abs(n))}`,
});

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [vals, setVals] = useState<AppSettings>(DEFAULTS);

  useEffect(() => {
    (async () => {
      try {
        const db = getDb();
        const rows = await db.select().from(settings);
        const merged: AppSettings = { ...DEFAULTS };
        for (const row of rows) {
          if (row.key === 'theme') merged.theme = row.value as ThemePref;
          if (row.key === 'defaultAccountId') merged.defaultAccountId = row.value === '__null__' ? null : row.value;
          if (row.key === 'currencyFormat') merged.currencyFormat = row.value as CurrencyFormat;
        }
        setVals(merged);
      } catch {}
    })();
  }, []);

  const setSetting = useCallback(<K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setVals(prev => ({ ...prev, [key]: value }));
    (async () => {
      try {
        const db = getDb();
        const strVal = value === null ? '__null__' : String(value);
        await db
          .insert(settings)
          .values({ key, value: strVal })
          .onConflictDoUpdate({ target: settings.key, set: { value: strVal } });
      } catch {}
    })();
  }, []);

  const formatAmount = useCallback((n: number): string => {
    const abs = Math.abs(n);
    if (vals.currencyFormat === 'full') {
      return `₹${Math.round(abs).toLocaleString('en-IN')}`;
    }
    if (abs >= 100000) return `₹${(abs / 100000).toFixed(1)}L`;
    if (abs >= 1000) return `₹${(abs / 1000).toFixed(1)}K`;
    return `₹${Math.round(abs)}`;
  }, [vals.currencyFormat]);

  return (
    <SettingsContext.Provider value={{ ...vals, setSetting, formatAmount }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsContext);
}
