import type { Activity, Sport } from './types'
import { iso, uid } from './dates'

export interface Pt { t?: number; lat?: number; lon?: number; ele?: number; dist?: number; hr?: number; cad?: number; pow?: number }
const mean = (v: (number | undefined)[]) => { const x = v.filter((n): n is number => n !== undefined && Number.isFinite(n)); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : undefined }
const round = (n: number | undefined, d = 0) => n === undefined || !Number.isFinite(n) ? undefined : Math.round(n * 10 ** d) / 10 ** d
export function haversine(a: Pt, b: Pt) {
  const R = 6371008.8, q = Math.PI / 180
  const x = Math.sin((b.lat! - a.lat!) * q / 2) ** 2 + Math.cos(a.lat! * q) * Math.cos(b.lat! * q) * Math.sin((b.lon! - a.lon!) * q / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)))
}
/** Dénivelé positif avec seuil de 3 m pour ignorer le bruit d'altitude. */
export function ascent(e: number[]) {
  if (e.length < 2) return undefined
  let ref = e[0], up = 0
  for (const x of e) { if (x - ref >= 3) { up += x - ref; ref = x } else if (x < ref) ref = x }
  return up
}
export function summarize(pts: Pt[]) {
  let m = 0, sec = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]
    const d = a.dist !== undefined && b.dist !== undefined ? Math.max(0, b.dist - a.dist)
      : [a.lat, a.lon, b.lat, b.lon].every(v => v !== undefined) ? haversine(a, b) : 0
    m += d
    if (a.t !== undefined && b.t !== undefined) {
      const dt = (b.t - a.t) / 1000
      if (dt > 0 && !(dt > 60 && d / dt < 0.5)) sec += dt // les pauses de plus d'une minute sont exclues
    }
  }
  const hrs = pts.map(p => p.hr).filter((x): x is number => !!x)
  return {
    start: pts.find(p => p.t !== undefined)?.t, minutes: sec / 60, km: m > 0 ? m / 1000 : undefined, hr: mean(hrs),
    hrMax: hrs.length ? hrs.reduce((a, b) => Math.max(a, b)) : undefined,
    power: mean(pts.map(p => p.pow)), cadence: mean(pts.map(p => p.cad || undefined)),
    elevation: ascent(pts.map(p => p.ele).filter((x): x is number => x !== undefined)),
  }
}
type Raw = Partial<ReturnType<typeof summarize>> & { sport: Sport }
function finish(r: Raw, source: string): Activity {
  if (!r.start || !Number.isFinite(r.start)) throw new Error('aucun horodatage dans ce fichier')
  if (!r.minutes || r.minutes < 0.5) throw new Error('durée nulle ou illisible')
  // Les fichiers comptent souvent la cadence d'une seule jambe en course.
  const cad = r.cadence && r.sport === 'run' && r.cadence < 120 ? r.cadence * 2 : r.cadence
  return {
    id: uid(), date: iso(new Date(r.start)), start: r.start, sport: r.sport, minutes: round(r.minutes, 2)!, km: r.km ? round(r.km, 2) : undefined,
    hr: round(r.hr), hrMax: round(r.hrMax), power: round(r.power) || undefined, cadence: round(cad) || undefined, elevation: round(r.elevation), source,
  }
}
const sportOf = (s = ''): Sport => /run|course|trail/i.test(s) ? 'run' : /bik|cycl|ride|v[ée]lo/i.test(s) ? 'bike' : /strength|training/i.test(s) ? 'strength' : 'other'
const els = (n: Element | Document, t: string) => Array.from(n.getElementsByTagNameNS('*', t))
const val = (n: Element, t: string) => { const x = els(n, t)[0]?.textContent?.trim(); const v = x ? Number(x) : NaN; return Number.isFinite(v) ? v : undefined }
const time = (s?: string | null) => { const t = s ? Date.parse(s.trim()) : NaN; return Number.isFinite(t) ? t : undefined }
function xml(text: string) {
  const d = new DOMParser().parseFromString(text, 'application/xml')
  if (d.getElementsByTagName('parsererror').length) throw new Error('fichier XML endommagé')
  return d
}
export function parseGpx(text: string): Activity[] {
  const trks = els(xml(text), 'trk')
  if (!trks.length) throw new Error('aucune trace dans ce GPX')
  return trks.map(k => {
    const pts = els(k, 'trkpt').map((p): Pt => ({
      lat: Number(p.getAttribute('lat')), lon: Number(p.getAttribute('lon')), ele: val(p, 'ele'), t: time(els(p, 'time')[0]?.textContent),
      hr: val(p, 'hr'), cad: val(p, 'cad'), pow: val(p, 'power') ?? val(p, 'PowerInWatts'),
    }))
    const type = Array.from(k.children).find(c => c.localName === 'type')?.textContent ?? ''
    return finish({ ...summarize(pts), sport: sportOf(type) }, 'GPX')
  })
}
export function parseTcx(text: string): Activity[] {
  const acts = els(xml(text), 'Activity')
  if (!acts.length) throw new Error('aucune activité dans ce TCX')
  return acts.map(a => {
    const pts = els(a, 'Trackpoint').map((p): Pt => {
      const hr = els(p, 'HeartRateBpm')[0]
      return { t: time(els(p, 'Time')[0]?.textContent), dist: val(p, 'DistanceMeters'), ele: val(p, 'AltitudeMeters'), hr: hr && val(hr, 'Value'), cad: val(p, 'Cadence') ?? val(p, 'RunCadence'), pow: val(p, 'Watts') }
    })
    const s = summarize(pts)
    const kids = (n: Element, t: string) => { const x = Array.from(n.children).find(c => c.localName === t)?.textContent; return x ? Number(x) || 0 : 0 }
    const laps = els(a, 'Lap')
    const sec = laps.reduce((t, l) => t + kids(l, 'TotalTimeSeconds'), 0), m = laps.reduce((t, l) => t + kids(l, 'DistanceMeters'), 0)
    return finish({ ...s, start: time(els(a, 'Id')[0]?.textContent) ?? s.start, minutes: sec ? sec / 60 : s.minutes, km: m ? m / 1000 : s.km, sport: sportOf(a.getAttribute('Sport') ?? '') }, 'TCX')
  })
}
export async function parseFit(buf: ArrayBuffer): Promise<Activity[]> {
  const { default: FitParser } = await import('fit-file-parser')
  const d = await new FitParser({ force: true, mode: 'list', speedUnit: 'm/s', lengthUnit: 'm' }).parseAsync(buf) as any
  const ms = (x: any) => x ? new Date(x).getTime() : undefined
  const pos = (n: any) => typeof n === 'number' && n > 0 ? n : undefined
  const pts: Pt[] = (d.records ?? []).map((r: any) => ({ t: ms(r.timestamp), lat: r.position_lat, lon: r.position_long, dist: r.distance, ele: r.enhanced_altitude ?? r.altitude, hr: pos(r.heart_rate), cad: r.cadence, pow: r.power }))
  const sessions: any[] = (d.sessions ?? []).filter((s: any) => s.sport !== 'transition')
  if (!sessions.length) {
    if (!pts.length) throw new Error('aucune activité dans ce FIT')
    return [finish({ ...summarize(pts), sport: sportOf(d.sports?.[0]?.sport) }, 'FIT')]
  }
  return sessions.map(s => {
    const start = ms(s.start_time) ?? pts[0]?.t
    const end = start! + (s.total_elapsed_time ?? s.total_timer_time ?? 0) * 1000
    const own = summarize(sessions.length > 1 ? pts.filter(p => p.t! >= start! && p.t! <= end) : pts)
    return finish({
      start, sport: sportOf(s.sport), minutes: s.total_timer_time ? s.total_timer_time / 60 : own.minutes,
      km: pos(s.total_distance) ? s.total_distance / 1000 : own.km, hr: pos(s.avg_heart_rate) ?? own.hr, hrMax: pos(s.max_heart_rate) ?? own.hrMax,
      power: pos(s.avg_power) ?? own.power, cadence: pos(s.avg_running_cadence) ?? pos(s.avg_cadence) ?? own.cadence, elevation: s.total_ascent ?? own.elevation,
    }, 'FIT')
  })
}
export async function parseFile(f: File): Promise<Activity[]> {
  const ext = f.name.toLowerCase().split('.').pop()
  if (ext === 'fit') return parseFit(await f.arrayBuffer())
  if (ext === 'tcx') return parseTcx((await f.text()).trimStart())
  if (ext === 'gpx') return parseGpx((await f.text()).trimStart())
  throw new Error('format non pris en charge (FIT, TCX ou GPX attendu)')
}
