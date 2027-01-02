import { andromedaStar } from '../gen/andromeda';
import { hiddenStar } from '../gen/hidden';
import { hashString } from '../gen/rng';
import { generateSector, MIN_SECTOR_SUN_DIST, sectorCenter } from '../gen/sectors';
import { objectById } from '../data/objects';
import { worldOf, worldPlace } from '../data/worldPlaces';
import type { SystemRecord } from '../data/systems';
import type { StarRef } from './search';

/** A place on the map as the part of a link after "#". Only letters, digits and hyphens are used, because some
 *  sites that embed the page pass on nothing else: `h0-sol--mars--ground` is standing on Mars. */
export interface Place {
  ref: StarRef;
  /** planet, moon or asteroid being visited, by name */
  body?: string;
  /** looking at the system or object from close up, not from the galaxy */
  close?: boolean;
  ground?: boolean;
  /** the real place on the Earth, the Moon or Mars being visited, by its id */
  site?: string;
}

const CLOSE = 'view';
const GROUND = 'ground';
const AT = 'at-';

/** A link to a real place on Earth always sets you down in it. */
const onEarth = (site?: string): boolean => !!site && worldOf(site) === 'Earth';

export const slug = (name: string): string =>
  name
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9 ._/+-]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'x';

const int = (n: number): string => (n < 0 ? `m${-n}` : `${n}`);
const unint = (s: string): number => (/^m?\d{1,9}$/.test(s) ? Number(s.replace('m', '-')) : NaN);

function starPart(ref: StarRef, name: string, systems: readonly SystemRecord[] | null): string | null {
  switch (ref.kind) {
    case 'hyg':
      return `h${ref.index}-${slug(name)}`;
    case 'system': {
      const s = systems?.[ref.index];
      // names that differ only in a Greek letter have the same slug, so the hash tells them apart
      return s ? `sys-${hashString(s.name).toString(36)}-${slug(s.name)}` : null;
    }
    case 'gaia':
      return ['gaia', ref.id || '0', ...ref.pos.map((v) => int(Math.round(v * 1000))), ref.absMagQ, ref.bpRpQ].join('-');
    case 'gen': {
      if (ref.star.name) return ref.star.id.toLowerCase();
      const m = /^GEN-(-?\d+)\.(-?\d+)\.(-?\d+)-(\d+)$/.exec(ref.star.id);
      return m && `gen-${m.slice(1).map((v) => int(Number(v))).join('-')}`;
    }
    case 'object':
      return `o-${ref.id}`;
    case 'galaxy':
      return `g-${ref.id}`;
  }
}

export function placeToHash(p: Place, name: string, systems: readonly SystemRecord[] | null): string | null {
  const parts = [starPart(p.ref, name, systems)];
  if (parts[0] === null) return null;
  if (p.body) parts.push(slug(p.body), ...(p.site ? [`${AT}${p.site}`] : []), ...(p.ground && !onEarth(p.site) ? [GROUND] : []));
  else if (p.close) parts.push(CLOSE);
  return parts.join('--');
}

function starFrom(s: string, systems: readonly SystemRecord[]): StarRef | null {
  const hyg = /^h(\d{1,7})(-|$)/.exec(s);
  if (hyg) return { kind: 'hyg', index: Number(hyg[1]) };
  const named = hiddenStar(s) ?? andromedaStar(s.replace(/^m31/, 'M31'));
  if (named) return { kind: 'gen', star: named };
  const [kind, ...rest] = s.split('-');
  if (kind === 'sys') {
    const index = systems.findIndex((r) => hashString(r.name).toString(36) === rest[0]);
    return index < 0 ? null : { kind: 'system', index };
  }
  if (kind === 'o') {
    const id = rest.join('-');
    return objectById(id) ? { kind: 'object', id } : null;
  }
  if (kind === 'g') return rest.length ? { kind: 'galaxy', id: rest.join('-') } : null;
  if (kind === 'gaia' && rest.length === 6 && /^\d{1,20}$/.test(rest[0])) {
    const [x, y, z, absMagQ, bpRpQ] = rest.slice(1).map(unint);
    const byte = (v: number): boolean => v >= 0 && v <= 255;
    if (![x, y, z].every(Number.isFinite) || !byte(absMagQ) || !byte(bpRpQ)) return null;
    return { kind: 'gaia', id: rest[0] === '0' ? '' : rest[0], pos: [x / 1000, y / 1000, z / 1000], absMagQ, bpRpQ };
  }
  if (kind === 'gen' && rest.length === 4) {
    const [ix, iy, iz, k] = rest.map(unint);
    if (![ix, iy, iz, k].every(Number.isFinite)) return null;
    // near the Sun every star is real, so nothing is invented there
    if (Math.hypot(...sectorCenter(ix, iy, iz)) <= MIN_SECTOR_SUN_DIST) return null;
    const star = generateSector(ix, iy, iz)[k];
    return star ? { kind: 'gen', star } : null;
  }
  return null;
}

export const looksLikePlace = (hash: string): boolean => /^(h\d|(sys|gaia|gen|o|g|m31|hid)-)/.test(hash);

/** The place a link points to, or null. `bodies`: names of the planets, moons and asteroids of a star. */
export function placeFromHash(hash: string, systems: readonly SystemRecord[], bodies: (ref: StarRef) => string[]): Place | null {
  const [star, second, ...more] = hash.split('--');
  const ref = starFrom(star, systems);
  if (!ref) return null;
  if (second === CLOSE) return { ref, close: true };
  const body = second ? bodies(ref).find((n) => slug(n) === second) : undefined;
  if (!body) return { ref };
  const at = more[0]?.startsWith(AT) ? more[0].slice(AT.length) : '';
  const site = at && worldOf(at) === body ? worldPlace(at)?.id : undefined;
  return { ref, close: true, body, ground: more.includes(GROUND) || onEarth(site), ...(site && { site }) };
}
