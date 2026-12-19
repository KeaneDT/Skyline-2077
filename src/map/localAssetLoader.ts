const LOCAL_GEOJSON_SOURCES: Record<string, string> = {
  'sg-coastline': './data/sg-coastline.geojson',
  'sg-outside-mask': './data/sg-outside-mask.geojson',
  'sg-districts': './data/sg-planning-areas.geojson',
  'sg-district-labels': './data/sg-district-labels.geojson',
  'sg-road-labels': './data/sg-road-labels.geojson',
  'sg-mrt-lines': './data/sg-mrt-lines.geojson',
  'sg-mrt-stations': './data/sg-mrt-stations.geojson',
};

function isFileProtocol(): boolean {
  return typeof window !== 'undefined' && window.location.protocol === 'file:';
}

function xhrLoadArrayBuffer(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.responseType = 'arraybuffer';

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    if (signal) {
      if (signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      if (xhr.status === 200 || (xhr.status === 0 && xhr.response)) {
        resolve(xhr.response as ArrayBuffer);
      } else {
        reject(new Error(`Failed to load ${url} (XHR status ${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`XHR error loading ${url}`));
    };

    xhr.send();
  });
}

function xhrLoadJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.responseType = 'text';

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    if (signal) {
      if (signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      if (xhr.status === 200 || (xhr.status === 0 && xhr.responseText)) {
        try {
          resolve(JSON.parse(xhr.responseText) as T);
        } catch (err) {
          reject(err);
        }
      } else {
        reject(new Error(`Failed to load ${url} (XHR status ${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`XHR error loading ${url}`));
    };

    xhr.send();
  });
}

export async function loadLocalArrayBuffer(
  url: string,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (isFileProtocol()) {
    return xhrLoadArrayBuffer(url, signal);
  }
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) {
      throw new Error(`Failed to fetch ${url} (${res.status})`);
    }
    return await res.arrayBuffer();
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return xhrLoadArrayBuffer(url, signal);
  }
}

export async function loadLocalJson<T = unknown>(
  url: string,
  signal?: AbortSignal,
): Promise<T> {
  if (isFileProtocol()) {
    return xhrLoadJson<T>(url, signal);
  }
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) {
      throw new Error(`Failed to fetch ${url} (${res.status})`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return xhrLoadJson<T>(url, signal);
  }
}

export async function preloadLocalGeojsonSources(
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const entries = Object.entries(LOCAL_GEOJSON_SOURCES);
  const results = await Promise.all(
    entries.map(async ([id, url]) => {
      const data = await loadLocalJson(url, signal);
      return [id, data] as const;
    }),
  );
  return Object.fromEntries(results);
}
