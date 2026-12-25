'use client';

import { useEffect, useState } from 'react';

interface Answer<T> {
  request: string;
  data: T | null;
  error: string | null;
}

/** Loads again whenever `key` changes. A null key loads nothing. `load` must not change. */
export function useLoaded<T>(key: string | null, load: (key: string) => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [latest, setLatest] = useState<Answer<T> | null>(null);
  const request = `${attempt} ${key}`;
  const answer = latest?.request === request ? latest : null;

  useEffect(() => {
    if (key === null) return;
    let isCancelled = false;
    const settle = (data: T | null, error: string | null) => {
      if (!isCancelled) setLatest({ request, data, error });
    };
    load(key).then(
      (data) => settle(data, null),
      (err: Error) => settle(null, err.message),
    );
    return () => {
      isCancelled = true;
    };
  }, [key, load, request]);

  return {
    data: answer?.data ?? null,
    isLoading: answer === null,
    error: answer?.error ?? null,
    refetch: () => setAttempt((n) => n + 1),
  };
}
