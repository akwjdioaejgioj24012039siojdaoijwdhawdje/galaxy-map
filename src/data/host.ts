/** Extras offered by the site that hosts the page, if it has any (set at build time): a small database that
 *  follows you between devices, and saving files. Everything works without them. */
import { readVisit, type Logbook, type Visit } from './logbook';

interface Snapshot { docs: { data(): unknown }[]; metadata: { fromCache: boolean } }
interface Host {
  use(name: 'db'): Promise<{ collection(path: string): { doc(id: string): { set(v: object): Promise<void> }; onSnapshot(next: (s: Snapshot) => void, error: (e: unknown) => void): () => void } } | null>;
  use(name: 'user'): Promise<{ id(): Promise<string | null> } | null>;
  use(name: 'downloads'): Promise<{ save(f: { filename: string; data: Blob }): Promise<unknown> } | null>;
}

const HOST_API: string = import.meta.env.VITE_HOST_API || '';
const host = HOST_API ? ((globalThis as unknown as Record<string, unknown>)[HOST_API] as Host | undefined) : undefined;

/** Keep the log in the host's database too. */
export async function syncLog(log: Logbook): Promise<void> {
  const [db, user] = await Promise.all([host?.use('db'), host?.use('user')]);
  const id = await user?.id();
  if (!db || !id) return;
  const mine = db.collection(`data/users/${id}`);
  // one write at a time for each place, always the latest
  const waiting = new Map<string, Visit>();
  const busy = new Set<string>();
  const send = async (key: string): Promise<void> => {
    if (busy.has(key)) return;
    busy.add(key);
    try {
      for (let v = waiting.get(key); v; v = waiting.get(key)) {
        waiting.delete(key);
        await mine.doc(key).set({ ...v });
      }
    } catch (err) {
      console.warn('this visit is only saved in this browser', err);
    } finally {
      busy.delete(key);
    }
  };
  let joined = false;
  mine.onSnapshot((s) => {
    const theirs = s.docs.map((d) => readVisit(d.data())).filter((v) => v !== null);
    if (joined || s.metadata.fromCache) return log.merge(theirs);
    joined = true;
    log.join({ save: (v) => { waiting.set(v.id, v); void send(v.id); } }, theirs);
  }, (err) => console.warn('the log is only saved in this browser', err));
}

/** Give the person a file. False: they said no. */
export async function saveFile(filename: string, data: Blob): Promise<boolean> {
  const downloads = await host?.use('downloads');
  if (downloads) {
    try {
      await downloads.save({ filename, data });
      return true;
    } catch (err) {
      if ((err as { code?: string }).code === 'declined') return false;
      throw err;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return true;
}
