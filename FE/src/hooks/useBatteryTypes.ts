"use client";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { BatteryType } from "@/types/device";

export function useBatteryTypes(enabled = true) {
  const [types, setTypes] = useState<BatteryType[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setTypes(await api.get<BatteryType[]>("/battery-types"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Gagal memuat tipe baterai.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (enabled) queueMicrotask(reload);
  }, [enabled, reload]);

  return { types, isLoading, error, reload };
}
