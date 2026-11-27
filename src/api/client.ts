const API_BASE = (import.meta.env.VITE_CUSTODY_API_BASE ?? '').replace(/\/$/, '');
const GET_CACHE_TTL_MS = 10_000;
const MAX_GET_CACHE_ENTRIES = 128;

type CachedGet = {
  expiresAt: number;
  promise: Promise<unknown>;
  controller: AbortController;
  waiters: number;
  settled: boolean;
};

const getCache = new Map<string, CachedGet>();

function pruneGetCache(now: number) {
  for (const [key, entry] of getCache) {
    if (entry.expiresAt <= now) {
      getCache.delete(key);
    }
  }
  while (getCache.size >= MAX_GET_CACHE_ENTRIES) {
    const oldestKey = getCache.keys().next().value;
    if (oldestKey === undefined) break;
    getCache.delete(oldestKey);
  }
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export type RequestOptions = Omit<RequestInit, 'body'> & {
  body?: unknown;
};

export function invalidateApiCache() {
  getCache.clear();
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const contentType = response.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json')
    ? ((await response.json()) as unknown)
    : await response.text();

  if (!response.ok) {
    const body = payload as { error?: { code?: string; message?: string } };
    throw new ApiError(
      response.status,
      body?.error?.code ?? 'REQUEST_FAILED',
      body?.error?.message ?? `Request failed with HTTP ${response.status}`,
    );
  }
  return payload as T;
}

function cachedGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Request aborted', 'AbortError'));
  }
  const now = Date.now();
  let entry = getCache.get(path);
  if (!entry || entry.expiresAt <= now) {
    pruneGetCache(now);
    const controller = new AbortController();
    const created: CachedGet = {
      expiresAt: now + GET_CACHE_TTL_MS,
      controller,
      waiters: 0,
      settled: false,
      promise: Promise.resolve(),
    };
    created.promise = apiRequest<T>(path, { signal: controller.signal })
      .then((result) => {
        created.settled = true;
        return result;
      })
      .catch((error: unknown) => {
        created.settled = true;
        if (getCache.get(path) === created) {
          getCache.delete(path);
        }
        throw error;
      });
    getCache.set(path, created);
    entry = created;
  }
  const activeEntry = entry;
  activeEntry.waiters += 1;
  const release = (abortIfIdle: boolean) => {
    activeEntry.waiters = Math.max(0, activeEntry.waiters - 1);
    if (abortIfIdle && activeEntry.waiters === 0 && !activeEntry.settled) {
      if (getCache.get(path) === activeEntry) {
        getCache.delete(path);
      }
      activeEntry.controller.abort();
    }
  };
  if (!signal) {
    return (activeEntry.promise as Promise<T>).finally(() => release(false));
  }
  return new Promise<T>((resolve, reject) => {
    let finished = false;
    const abort = () => {
      if (finished) return;
      finished = true;
      release(true);
      reject(new DOMException('Request aborted', 'AbortError'));
    };
    signal.addEventListener('abort', abort, { once: true });
    (activeEntry.promise as Promise<T>).then(
      (value) => {
        if (finished) return;
        finished = true;
        signal.removeEventListener('abort', abort);
        release(false);
        resolve(value);
      },
      (error: unknown) => {
        if (finished) return;
        finished = true;
        signal.removeEventListener('abort', abort);
        release(false);
        reject(error);
      },
    );
  });
}

export const api = {
  get<T>(path: string, signal?: AbortSignal) {
    return cachedGet<T>(path, signal);
  },
  post<T>(path: string, body?: unknown, headers?: HeadersInit) {
    invalidateApiCache();
    return apiRequest<T>(path, { method: 'POST', body, headers });
  },
  put<T>(path: string, body?: unknown) {
    invalidateApiCache();
    return apiRequest<T>(path, { method: 'PUT', body });
  },
  patch<T>(path: string, body?: unknown) {
    invalidateApiCache();
    return apiRequest<T>(path, { method: 'PATCH', body });
  },
  delete<T>(path: string) {
    invalidateApiCache();
    return apiRequest<T>(path, { method: 'DELETE' });
  },
};
