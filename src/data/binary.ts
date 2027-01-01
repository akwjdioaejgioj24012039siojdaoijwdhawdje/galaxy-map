/** Bytes of a base64 string. */
export function decodeBase64(text: string): ArrayBuffer {
  const native = (Uint8Array as unknown as { fromBase64?: (t: string) => Uint8Array<ArrayBuffer> }).fromBase64;
  if (native) return native.call(Uint8Array, text).buffer;
  const chars = atob(text);
  const bytes = new Uint8Array(chars.length);
  for (let i = 0; i < chars.length; i++) bytes[i] = chars.charCodeAt(i);
  return bytes.buffer;
}

/** Fetches `<path>.json`, the web-servable form of a binary data file (see scripts/bin_json.mjs). */
export async function fetchBinary(path: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(`${path}.json`, { signal });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return decodeBase64((await res.json()) as string);
}

/** Fetches one of the big tables: `data/<name>.json`, which is offered zipped (see scripts/bin_json.mjs). */
export async function fetchTable<T>(name: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`data/${name}.gz.json`, { signal });
  if (!res.ok) throw new Error(`${name}.json: HTTP ${res.status}`);
  const zipped = new Blob([decodeBase64((await res.json()) as string)]).stream().pipeThrough(new DecompressionStream('gzip'));
  return (await new Response(zipped).json()) as T;
}
