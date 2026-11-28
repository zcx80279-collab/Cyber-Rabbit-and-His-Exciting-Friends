import { useCallback, useEffect, useRef, useState } from 'react';
import type { AIServiceId } from '../types/controlCenter.ts';
import type {
  EmployeeUsageLimitStatus,
  EmployeeUsageLimitsMap,
} from '../types/usageLimits.ts';

const POLL_INTERVAL_MS = 30000;

function isUsageStatusEqual(
  a?: EmployeeUsageLimitStatus,
  b?: EmployeeUsageLimitStatus
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    a.employeeId !== b.employeeId ||
    a.employeeName !== b.employeeName ||
    a.supported !== b.supported ||
    a.schedulerStatus !== b.schedulerStatus ||
    a.intervalMinutes !== b.intervalMinutes ||
    a.isStale !== b.isStale
  ) {
    return false;
  }
  const da = a.data;
  const db = b.data;
  if (da === db) return true;
  if (!da || !db) return false;
  return (
    da.employeeName === db.employeeName &&
    da.queriedBy === db.queriedBy &&
    da.queriedAtKST === db.queriedAtKST &&
    da.lastAttemptAtKST === db.lastAttemptAtKST &&
    da.lastSuccessAtKST === db.lastSuccessAtKST &&
    da.success === db.success &&
    da.lastError === db.lastError &&
    da.shortTerm?.usedPercent === db.shortTerm?.usedPercent &&
    da.shortTerm?.remainingPercent === db.shortTerm?.remainingPercent &&
    da.shortTerm?.resetsAtKST === db.shortTerm?.resetsAtKST &&
    da.weekly?.usedPercent === db.weekly?.usedPercent &&
    da.weekly?.remainingPercent === db.weekly?.remainingPercent &&
    da.weekly?.resetsAtKST === db.weekly?.resetsAtKST
  );
}

function areUsageLimitsEqual(
  prev: EmployeeUsageLimitsMap,
  next: EmployeeUsageLimitsMap
): boolean {
  const prevKeys = Object.keys(prev) as AIServiceId[];
  const nextKeys = Object.keys(next) as AIServiceId[];
  if (prevKeys.length !== nextKeys.length) return false;
  for (const key of nextKeys) {
    if (!isUsageStatusEqual(prev[key], next[key])) return false;
  }
  return true;
}

export function useEmployeeUsageLimits() {
  const [usageLimits, setUsageLimits] = useState<EmployeeUsageLimitsMap>({});
  const [loading, setLoading] = useState(false);
  const [actionPendingById, setActionPendingById] = useState<
    Partial<Record<AIServiceId, boolean>>
  >({});
  const [actionErrorById, setActionErrorById] = useState<
    Partial<Record<AIServiceId, string | null>>
  >({});

  const mountedRef = useRef(true);
  const inFlightRefreshRef = useRef<Promise<void> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchUsageLimits = useCallback(async (silent: boolean) => {
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (!silent && mountedRef.current) {
      setLoading(true);
    }

    const task = (async () => {
      try {
        const res = await fetch('/api/control-center/usage-limits', {
          credentials: 'same-origin',
          signal: controller.signal,
        });
        if (!res.ok || !mountedRef.current) return;
        const json = (await res.json()) as { employees?: EmployeeUsageLimitsMap };
        if (json.employees && mountedRef.current) {
          const nextEmployees = json.employees;
          setUsageLimits((prev) =>
            areUsageLimitsEqual(prev, nextEmployees) ? prev : nextEmployees
          );
        }
      } catch {
        // ignore transient network errors or abort during polling
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        inFlightRefreshRef.current = null;
        if (!silent && mountedRef.current) {
          setLoading(false);
        }
      }
    })();

    inFlightRefreshRef.current = task;
    return task;
  }, []);

  const refreshUsageLimits = useCallback(async () => {
    await fetchUsageLimits(false);
  }, [fetchUsageLimits]);

  useEffect(() => {
    mountedRef.current = true;
    void fetchUsageLimits(true);
    const timer = window.setInterval(() => {
      void fetchUsageLimits(true);
    }, POLL_INTERVAL_MS);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [fetchUsageLimits]);

  const startAutoRefresh = useCallback(
    async (employeeId: AIServiceId, intervalMinutes = 5) => {
      setActionPendingById((prev) => ({ ...prev, [employeeId]: true }));
      setActionErrorById((prev) => ({ ...prev, [employeeId]: null }));
      try {
        const res = await fetch(
          `/api/control-center/usage-limits/${employeeId}/start`,
          {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ intervalMinutes }),
          }
        );
        const json = (await res.json()) as {
          employee?: EmployeeUsageLimitStatus;
          error?: string;
        };
        if (!mountedRef.current) return;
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
        if (!mountedRef.current) return;
        setActionErrorById((prev) => ({
          ...prev,
          [employeeId]: '서버와 통신할 수 없습니다.',
        }));
      } finally {
        if (mountedRef.current) {
          setActionPendingById((prev) => ({ ...prev, [employeeId]: false }));
        }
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
          credentials: 'same-origin',
        }
      );
      const json = (await res.json()) as {
        employee?: EmployeeUsageLimitStatus;
        error?: string;
      };
      if (!mountedRef.current) return;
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
      if (!mountedRef.current) return;
      setActionErrorById((prev) => ({
        ...prev,
        [employeeId]: '서버와 통신할 수 없습니다.',
      }));
    } finally {
      if (mountedRef.current) {
        setActionPendingById((prev) => ({ ...prev, [employeeId]: false }));
      }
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
