/** Bytes of a base64 string. */
export function decodeBase64(text: string): ArrayBuffer {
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
