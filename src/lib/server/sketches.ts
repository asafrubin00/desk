import 'server-only';

// Playground sketches. Private sketches are visible and editable only by their owner; shared
// sketches by everyone on the Desk. Saves carry the version they started from, so two people
// editing the same shared sketch can't silently overwrite each other.

import { randomUUID } from 'node:crypto';
import { SketchDataSchema, type Sketch, type SketchData, type Visibility } from '../sketch';
import { audit, q } from './db';
import type { User } from './session';

export class SketchConflict extends Error {
  constructor(public readonly current: Sketch) {
    super(`${current.updatedBy.split('@')[0]} saved a newer version of this sketch.`);
  }
}
export class SketchForbidden extends Error {}

type Row = { id: string; owner: string; visibility: Visibility; data: SketchData; version: number; created_at: string | Date; updated_at: string | Date; updated_by: string };
const toSketch = (r: Row): Sketch => ({
  id: r.id,
  owner: r.owner,
  visibility: r.visibility === 'shared' ? 'shared' : 'private',
  version: r.version,
  data: SketchDataSchema.parse(r.data),
  createdAt: new Date(r.created_at).toISOString(),
  updatedAt: new Date(r.updated_at).toISOString(),
  updatedBy: r.updated_by,
});

const canSee = (s: Pick<Sketch, 'owner' | 'visibility'>, user: User) => s.visibility === 'shared' || s.owner === user.email;

export async function listSketches(user: User): Promise<Sketch[]> {
  const rows = await q<Row>(`SELECT * FROM sketches WHERE deleted_at IS NULL AND (visibility = 'shared' OR owner = $1) ORDER BY updated_at DESC`, [user.email]).catch(() => []);
  return rows.flatMap((r) => {
    try {
      return [toSketch(r)];
    } catch {
      return [];
    }
  });
}

export async function getSketch(id: string, user: User): Promise<Sketch | null> {
  const r = (await q<Row>('SELECT * FROM sketches WHERE id = $1 AND deleted_at IS NULL', [id]))[0];
  if (!r) return null;
  const s = toSketch(r);
  return canSee(s, user) ? s : null;
}

export async function createSketch(data: SketchData, visibility: Visibility, user: User): Promise<Sketch> {
  const id = randomUUID().slice(0, 8);
  const clean = SketchDataSchema.parse(data);
  const r = (await q<Row>('INSERT INTO sketches (id, owner, visibility, data, updated_by) VALUES ($1, $2, $3, $4, $2) RETURNING *', [id, user.email, visibility, JSON.stringify(clean)]))[0];
  await audit(user.email, 'sketch.create', null, { id, name: clean.name, visibility });
  return toSketch(r);
}

export async function saveSketch(id: string, patch: { data?: SketchData; visibility?: Visibility }, version: number, user: User): Promise<Sketch> {
  const cur = await getSketch(id, user);
  if (!cur) throw new SketchForbidden('Sketch not found.');
  if (patch.visibility && patch.visibility !== cur.visibility && cur.owner !== user.email) throw new SketchForbidden('Only the owner can change who sees a sketch.');
  if (cur.version !== version) throw new SketchConflict(cur);
  const data = patch.data ? SketchDataSchema.parse(patch.data) : cur.data;
  const vis = patch.visibility ?? cur.visibility;
  const r = (
    await q<Row>('UPDATE sketches SET data = $2, visibility = $3, version = version + 1, updated_at = now(), updated_by = $4 WHERE id = $1 AND version = $5 RETURNING *', [id, JSON.stringify(data), vis, user.email, version])
  )[0];
  if (!r) throw new SketchConflict((await getSketch(id, user)) ?? cur);
  return toSketch(r);
}

export async function deleteSketch(id: string, user: User): Promise<void> {
  const cur = await getSketch(id, user);
  if (!cur) return;
  if (cur.owner !== user.email) throw new SketchForbidden('Only the owner can delete a sketch.');
  await q('UPDATE sketches SET deleted_at = now() WHERE id = $1', [id]);
  await audit(user.email, 'sketch.delete', null, { id, name: cur.data.name });
}

export async function restoreSketch(id: string, user: User): Promise<Sketch | null> {
  const r = (await q<Row>('UPDATE sketches SET deleted_at = NULL WHERE id = $1 AND owner = $2 RETURNING *', [id, user.email]))[0];
  return r ? toSketch(r) : null;
}
