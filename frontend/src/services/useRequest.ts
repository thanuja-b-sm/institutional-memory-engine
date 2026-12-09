import { useCallback, useEffect, useState } from 'react';

export function useRequest<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ load: typeof load; attempt: number; data?: T; failed?: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ load, attempt, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ load, attempt, failed: true });
      });
    return () => controller.abort();
  }, [attempt, load]);
  const update = useCallback((change: (data: T) => T) => setResult((previous) =>
    previous?.load === load && previous.attempt === attempt && previous.data !== undefined
      ? { ...previous, data: change(previous.data) }
      : previous
  ), [attempt, load]);
  return {
    data: result?.load === load && result.attempt === attempt ? result.data : undefined,
    failed: result?.load === load && result.attempt === attempt && result.failed === true,
    retry: () => setAttempt((value) => value + 1),
    update,
  };
}
