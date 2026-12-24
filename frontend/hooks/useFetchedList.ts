import { useCallback, useEffect, useState } from 'react';

const get = (url: string) => fetch(url);

interface FetchedListOptions {
  /** `null` while there is nobody to ask for. */
  url: string | null;
  field: string;
  failureMessage: string;
  request?: (url: string) => Promise<Response>;
}

export function useFetchedList<T>({
  url,
  field,
  failureMessage,
  request = get,
}: FetchedListOptions) {
  const [items, setItems] = useState<T[]>([]);
  const [isLoading, setIsLoading] = useState(url !== null);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    if (url === null) {
      setItems([]);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const res = await request(url);
      if (!res.ok) throw new Error(`${url} answered ${res.status}`);
      const body = await res.json();
      setItems(body[field] ?? []);
    } catch (err) {
      console.error(err);
      setError(failureMessage);
    } finally {
      setIsLoading(false);
    }
  }, [url, field, failureMessage, request]);

  useEffect(() => {
    if (url !== null) refetch();
  }, [url, refetch]);

  return { items, setItems, isLoading, error, refetch };
}
