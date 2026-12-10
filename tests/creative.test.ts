import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { CreativeRepository, MusicLabDB, ProjectRepository } from '../src/persistence/db';
import { defaultProgression } from '../src/improv/styles';

const fresh = () => new MusicLabDB(`creative-${Math.random()}`);
const audio = () => new Blob([new Uint8Array(Array.from({ length: 70_000 }, (_, i) => i % 251))], { type: 'audio/webm' });

describe('ideas and takes', () => {
  it('saves ideas newest first and keeps createdAt on update', async () => {
    const r = new CreativeRepository(fresh());
    const a = await r.saveIdea({ kind: 'text', title: 'Riff in 7/8?', notes: '', tags: [] });
    await new Promise((x) => setTimeout(x, 5));
    const b = await r.saveIdea({ kind: 'progression', title: 'Blues', notes: '', tags: ['blues'], progression: defaultProgression('blues-shuffle'), style: 'blues-shuffle', bpm: 92 });
    expect((await r.ideas()).map((i) => i.id)).toEqual([b.id, a.id]);
    await new Promise((x) => setTimeout(x, 5));
    const a2 = await r.saveIdea({ ...a, title: 'Riff in 7/8' });
    expect(a2.createdAt).toBe(a.createdAt);
    expect((await r.ideas())[0].title).toBe('Riff in 7/8');
  });
  it('stores audio locally and removes a take only when no idea uses it', async () => {
    const r = new CreativeRepository(fresh());
    const t = await r.saveTake({ title: 'Take 1', blob: audio(), mime: 'audio/webm', durationSec: 12, source: 'recorded', offsetSec: 0.4, backing: { style: 'bossa', bpm: 132, progression: defaultProgression('bossa'), countIn: true } });
    expect((await r.take(t.id))!.blob.size).toBe(70_000);
    const i1 = await r.saveIdea({ kind: 'improvisation', title: 'Solo', notes: '', tags: [], takeId: t.id });
    const i2 = await r.saveIdea({ kind: 'sound', title: 'Same take', notes: '', tags: [], takeId: t.id });
    await r.deleteIdea(i1.id);
    expect(await r.take(t.id)).toBeDefined();
    await r.deleteIdea(i2.id);
    expect(await r.take(t.id)).toBeUndefined();
  });
  it('deleting a take unlinks the ideas that pointed at it', async () => {
    const r = new CreativeRepository(fresh());
    const t = await r.saveTake({ title: 'x', blob: audio(), mime: 'audio/webm', durationSec: 1, source: 'imported' });
    const i = await r.saveIdea({ kind: 'sound', title: 'x', notes: '', tags: [], takeId: t.id });
    await r.deleteTake(t.id);
    expect((await r.ideas()).find((x) => x.id === i.id)!.takeId).toBeUndefined();
  });
  it('backup (v3+) carries ideas and recordings (audio as base64) and restores them byte for byte', async () => {
    const db = fresh();
    const r = new CreativeRepository(db);
    const t = await r.saveTake({ title: 'Take', blob: audio(), mime: 'audio/webm', durationSec: 3, source: 'recorded' });
    await r.saveIdea({ kind: 'improvisation', title: 'Solo', notes: 'good ending', tags: [], takeId: t.id });
    const backup = JSON.parse(JSON.stringify(await new ProjectRepository(db).exportBackup()));
    expect(backup.version).toBe(4);
    expect(typeof backup.takes[0].audio).toBe('string');
    const db2 = fresh();
    await new ProjectRepository(db2).importBackup(backup);
    const r2 = new CreativeRepository(db2);
    const back = (await r2.take(t.id))!;
    expect(new Uint8Array(await back.blob.arrayBuffer())).toEqual(new Uint8Array(await audio().arrayBuffer()));
    expect(back.blob.type).toBe('audio/webm');
    expect((await r2.ideas())[0]).toMatchObject({ title: 'Solo', takeId: t.id });
  });
  it('remembers the last improvisation setup', async () => {
    const r = new CreativeRepository(fresh());
    expect(await r.lastJam()).toBeUndefined();
    await r.saveJam({ style: 'son', bpm: 100, progression: defaultProgression('son') });
    expect((await r.lastJam())!.style).toBe('son');
  });
});
