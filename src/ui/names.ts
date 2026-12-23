import { el } from './plain';

/** Names you gave to places, by their real name. */
const given = new Map<string, string>();

/** What to call a place: your own name for it, if you gave it one. */
export const called = (name: string): string => given.get(name) ?? name;

/** An element showing a name; it changes by itself when the place is renamed. */
export function nameEl(tag: string, cls: string, name: string): HTMLElement {
  const e = el(tag, cls, called(name));
  e.dataset.name = name;
  return e;
}

export function setNames(names: Iterable<[string, string]>): void {
  given.clear();
  for (const [real, own] of names) given.set(real, own);
  document.querySelectorAll<HTMLElement>('[data-name]').forEach((e) => {
    const text = called(e.dataset.name!);
    if (e.textContent !== text) e.textContent = text;
  });
}
