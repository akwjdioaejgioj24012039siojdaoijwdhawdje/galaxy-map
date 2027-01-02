import { el } from './plain';

/** Names you gave to places, by their real name; places on the ground by `siteKey`. */
const given = new Map<string, string>();

/** Real places on a world have keys of their own, so that none of them can share a name with a planet or star. */
export const siteKey = (id: string): string => `at:${id}`;

/** What to call a place: your own name for it, if you gave it one. */
export const called = (name: string, key = name): string => given.get(key) ?? name;

/** An element showing a name; it changes by itself when the place is renamed. */
export function nameEl(tag: string, cls: string, name: string, key = name): HTMLElement {
  const e = el(tag, cls, called(name, key));
  e.dataset.name = name;
  if (key !== name) e.dataset.key = key;
  return e;
}

export function setNames(names: Iterable<[string, string]>): void {
  given.clear();
  for (const [real, own] of names) given.set(real, own);
  document.querySelectorAll<HTMLElement>('[data-name]').forEach((e) => {
    const text = called(e.dataset.name!, e.dataset.key);
    if (e.textContent !== text) e.textContent = text;
  });
}
