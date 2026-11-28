import { useCallback, useEffect, useState } from 'react';
import type { AIServiceId } from '../types/controlCenter.ts';
import type {
  EmployeeUsageLimitStatus,
  EmployeeUsageLimitsMap,
} from '../types/usageLimits.ts';

const POLL_INTERVAL_MS = 30000;

export function useEmployeeUsageLimits() {
  const [usageLimits, setUsageLimits] = useState<EmployeeUsageLimitsMap>({});
  const [loading, setLoading] = useState(false);
  const [actionPendingById, setActionPendingById] = useState<
    Partial<Record<AIServiceId, boolean>>
  >({});
  const [actionErrorById, setActionErrorById] = useState<
    Partial<Record<AIServiceId, string | null>>
  >({});

  const refreshUsageLimits = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/control-center/usage-limits');
      if (!res.ok) return;
      const json = (await res.json()) as { employees?: EmployeeUsageLimitsMap };
      if (json.employees) {
        setUsageLimits(json.employees);
      }
    } catch {
      // ignore transient network errors during polling
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUsageLimits();
    const timer = window.setInterval(() => {
      void refreshUsageLimits();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [refreshUsageLimits]);

  const startAutoRefresh = useCallback(
    async (employeeId: AIServiceId, intervalMinutes = 5) => {
      setActionPendingById((prev) => ({ ...prev, [employeeId]: true }));
      setActionErrorById((prev) => ({ ...prev, [employeeId]: null }));
      try {
        const res = await fetch(
          `/api/control-center/usage-limits/${employeeId}/start`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ intervalMinutes }),
          }
        );
        const json = (await res.json()) as {
          employee?: EmployeeUsageLimitStatus;
          error?: string;
        };
        if (!res.ok || !json.employee) {
          setActionErrorById((prev) => ({
            ...prev,
            [employeeId]: json.error ?? '자동 갱신 시작에 실패했습니다.',
          }));
          return;
        }
        setUsageLimits((prev) => ({
          ...prev,
          [employeeId]: json.employee,
        }));
      } catch {
        setActionErrorById((prev) => ({
          ...prev,
          [employeeId]: '서버와 통신할 수 없습니다.',
        }));
      } finally {
        setActionPendingById((prev) => ({ ...prev, [employeeId]: false }));
      }
    },
    []
  );

  const stopAutoRefresh = useCallback(async (employeeId: AIServiceId) => {
    setActionPendingById((prev) => ({ ...prev, [employeeId]: true }));
    setActionErrorById((prev) => ({ ...prev, [employeeId]: null }));
    try {
      const res = await fetch(
        `/api/control-center/usage-limits/${employeeId}/stop`,
        {
          method: 'POST',
        }
      );
      const json = (await res.json()) as {
        employee?: EmployeeUsageLimitStatus;
        error?: string;
      };
      if (!res.ok || !json.employee) {
        setActionErrorById((prev) => ({
          ...prev,
          [employeeId]: json.error ?? '자동 갱신 중지에 실패했습니다.',
        }));
        return;
      }
      setUsageLimits((prev) => ({
        ...prev,
        [employeeId]: json.employee,
      }));
    } catch {
      setActionErrorById((prev) => ({
        ...prev,
        [employeeId]: '서버와 통신할 수 없습니다.',
      }));
    } finally {
      setActionPendingById((prev) => ({ ...prev, [employeeId]: false }));
    }
  }, []);

  return {
    usageLimits,
    loading,
    actionPendingById,
    actionErrorById,
    refreshUsageLimits,
    startAutoRefresh,
    stopAutoRefresh,
  };
}
