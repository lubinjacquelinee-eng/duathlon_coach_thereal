import Dexie, { type Table } from 'dexie'
import type { Activity, Checkin, Profile, Race, Session, Test } from './types'
import { addDays, diffDays, monday, today, uid } from './dates'
import { KINDS, adapt, isDuplicate, mergeActivity, planWeek, volumeBase } from './engine'

interface Meta { key: string; value: any }
interface Backup { id?: number; date: string; json: string }
class DB extends Dexie {
  profile!: Table<Profile, string>; sessions!: Table<Session, string>; activities!: Table<Activity, string>
  checkins!: Table<Checkin, string>; races!: Table<Race, string>; tests!: Table<Test, string>
  meta!: Table<Meta, string>; backups!: Table<Backup, number>
  constructor() {
    super('duathlon-coach')
    this.version(1).stores({ profile: 'id', sessions: 'id,date', activities: 'id,date', checkins: 'date', races: 'id,date', tests: 'id,date', meta: 'key', backups: '++id,date' })
  }
}
export const db = new DB()
const TABLES = ['profile', 'sessions', 'activities', 'checkins', 'races', 'tests', 'meta'] as const
const data = () => TABLES.map(t => db.table(t))

/* ---------- Plan ---------- */
async function generate(mon: string, force: boolean) {
  const profile = await db.profile.get('me')
  if (!profile) return
  const key = `week:${mon}`, meta = (await db.meta.get(key))?.value
  const now = today(), current = monday(now)
  const stale = meta?.provisional && mon <= current
  if (!force && meta && (!stale || meta.touched)) return
  const start = (await db.meta.get('planStart'))?.value ?? monday(now)
  await db.meta.put({ key: 'planStart', value: start })
  const existing = await db.sessions.where('date').between(mon, addDays(mon, 6), true, true).toArray()
  await db.sessions.bulkDelete(existing.filter(s => s.auto && !s.edited && s.status === 'planned' && s.date >= now).map(s => s.id))
  const kept = new Set((await db.sessions.where('date').between(mon, addDays(mon, 6), true, true).toArray()).map(s => s.date))
  const acts = await db.activities.toArray()
  const doneDays = new Set(acts.map(a => a.date))
  const races = await db.races.toArray()
  const plan = planWeek({ profile, monday: mon, weekIndex: Math.max(0, Math.round(diffDays(start, mon) / 7)), base: volumeBase(profile, acts, mon), races })
  // Uniquement les jours à venir et libres : rien n'est rattrapé.
  await db.sessions.bulkAdd(plan.items.filter(i => i.date >= now && !kept.has(i.date) && !doneDays.has(i.date))
    .map(i => ({ id: uid(), ...i, status: 'planned' as const, auto: true, edited: false })))
  await db.meta.put({ key, value: { provisional: mon > current, phase: plan.phase, deload: plan.deload, touched: false } })
}
export const ensurePlan = () => db.transaction('rw', data(), async () => {
  const m = monday(today())
  await generate(m, false); await generate(addDays(m, 7), false)
  await applyCheckin(today())
})
/** Après ajout d'une compétition ou changement de profil : seules les semaines non retouchées changent. */
export const refreshPlan = () => db.transaction('rw', data(), async () => {
  const m = monday(today())
  for (const w of [m, addDays(m, 7)]) if (!(await db.meta.get(`week:${w}`))?.value?.touched) await generate(w, true)
  await applyCheckin(today())
})
export const rebuildWeek = (mon: string) => db.transaction('rw', data(), async () => { await generate(mon, true); await applyCheckin(today()) })

async function touch(date: string) {
  const key = `week:${monday(date)}`, m = await db.meta.get(key)
  if (m) await db.meta.put({ key, value: { ...m.value, touched: true } })
}
const restored = (s: Session): Session => ({ ...s, ...(s.original ?? {}), original: undefined, reasons: undefined })

export async function applyCheckin(date: string) {
  const c = await db.checkins.get(date)
  if (!c) return
  for (const s of await db.sessions.where('date').equals(date).toArray()) {
    if (s.status !== 'planned' || s.override) continue
    const base = restored(s), a = adapt(base.kind, base.duration, c)
    await db.sessions.put(a.reasons.length ? { ...base, kind: a.kind, duration: a.duration, reasons: a.reasons, original: { kind: base.kind, duration: base.duration } } : base)
  }
}
export const saveCheckin = (c: Checkin) => db.transaction('rw', data(), async () => { await db.checkins.put(c); await applyCheckin(c.date) })

export const saveSession = (s: Session) => db.transaction('rw', data(), async () => {
  const old = await db.sessions.get(s.id)
  let next: Session = { ...s, edited: true }
  if (old && old.date !== s.date) {
    // Déplacée : on repart de la séance d'origine si seul le jour a changé.
    if (old.original && old.kind === s.kind && old.duration === s.duration) next = restored(next)
    next = { ...next, original: undefined, reasons: undefined, override: false }
  } else if (old?.original && (old.kind !== s.kind || old.duration !== s.duration)) next = { ...next, original: undefined, reasons: undefined, override: true }
  await db.sessions.put(next)
  await touch(s.date); if (old) await touch(old.date)
  if (next.date === today()) await applyCheckin(next.date)
})
export const undoAdapt = (s: Session) => db.sessions.put({ ...restored(s), override: true })
export const deleteSession = (s: Session) => db.transaction('rw', data(), async () => {
  await db.sessions.delete(s.id); await touch(s.date)
  await db.activities.filter(a => a.sessionId === s.id).modify({ sessionId: undefined })
})

/* ---------- Activités ---------- */
async function link(a: Activity) {
  if (a.sessionId) { await db.sessions.update(a.sessionId, { status: 'done' }); return }
  const m = (await db.sessions.where('date').equals(a.date).toArray()).filter(s => {
    const sp = KINDS[s.kind].sport
    return sp === a.sport ? s.status === 'planned' : sp === 'brick' && (a.sport === 'run' || a.sport === 'bike')
  })
  if (m.length === 1) { a.sessionId = m[0].id; await db.sessions.update(m[0].id, { status: 'done' }) }
}
export type SaveResult = 'added' | 'merged' | 'duplicate'
export const saveActivity = (a: Activity, allowDup = false): Promise<SaveResult> => db.transaction('rw', data(), async () => {
  const exists = await db.activities.get(a.id)
  if (!exists && !allowDup) {
    const near = await db.activities.where('date').between(addDays(a.date, -1), addDays(a.date, 1), true, true).toArray()
    const d = near.find(x => isDuplicate(a, x))
    if (d) {
      if (a.source === 'Saisie') return 'duplicate'
      const m = mergeActivity(d, a)
      if (JSON.stringify(m) === JSON.stringify(d)) return 'duplicate'
      await db.activities.put(m); return 'merged'
    }
  }
  if (!exists) await link(a)
  await db.activities.put(a)
  return 'added'
})
export const deleteActivity = (a: Activity) => db.transaction('rw', data(), async () => {
  await db.activities.delete(a.id)
  if (a.sessionId && !(await db.activities.filter(x => x.sessionId === a.sessionId).count())) await db.sessions.update(a.sessionId, { status: 'planned' })
})

/* ---------- Sauvegarde ---------- */
export async function exportJson() {
  const tables: Record<string, unknown[]> = {}
  for (const t of TABLES) tables[t] = await db.table(t).toArray()
  return JSON.stringify({ app: 'duathlon-coach', version: 1, exportedAt: new Date().toISOString(), tables })
}
export async function importJson(text: string, replace: boolean) {
  let j: any
  try { j = JSON.parse(text) } catch { throw new Error('Ce fichier n’est pas un JSON valide.') }
  if (j?.app !== 'duathlon-coach' || j.version !== 1 || typeof j.tables !== 'object') throw new Error('Ce fichier ne vient pas de cette application.')
  const T = (t: string): any[] => Array.isArray(j.tables[t]) ? j.tables[t] : []
  const isDate = (x: any) => /^\d{4}-\d{2}-\d{2}$/.test(x?.date)
  if (['sessions', 'activities', 'checkins', 'races', 'tests'].some(t => T(t).some(x => !isDate(x)))
    || T('sessions').some(s => !s.id || !(s.kind in KINDS) || typeof s.duration !== 'number')
    || T('activities').some(a => !a.id || typeof a.minutes !== 'number')
    || T('profile').some(p => !Array.isArray(p.days) || !p.gear)) throw new Error('Le fichier est incomplet ou endommagé. Rien n’a été modifié.')
  return db.transaction('rw', data(), async () => {
    let added = 0, skipped = 0
    if (replace) {
      for (const t of TABLES) { await db.table(t).clear(); await db.table(t).bulkPut(T(t)); added += T(t).length }
      return { added, skipped }
    }
    const acts = await db.activities.toArray(), ses = await db.sessions.toArray()
    for (const t of TABLES) for (const x of T(t)) {
      const key = t === 'checkins' ? x.date : t === 'meta' ? x.key : x.id
      const dup = await db.table(t).get(key)
        || (t === 'activities' && acts.some(a => isDuplicate(a, x)))
        || (t === 'sessions' && ses.some(s => s.date === x.date && s.kind === x.kind))
        || (t === 'races' && await db.races.filter(r => r.date === x.date && r.name === x.name).count())
        || (t === 'tests' && await db.tests.filter(r => r.date === x.date && r.type === x.type).count())
      if (dup) skipped++; else { await db.table(t).add(x); added++ }
    }
    return { added, skipped }
  })
}
/** Une copie locale par jour, cinq conservées. */
export async function autoBackup() {
  const json = await exportJson(), date = today()
  await db.transaction('rw', db.backups, async () => {
    if (await db.backups.where('date').equals(date).count()) return
    await db.backups.add({ date, json })
    const ids = await db.backups.orderBy('id').primaryKeys()
    await db.backups.bulkDelete(ids.slice(0, -5))
  })
}
export const wipe = () => db.transaction('rw', [...data(), db.backups], async () => { for (const t of [...data(), db.backups]) await t.clear() })
