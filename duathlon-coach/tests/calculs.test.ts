import { describe, expect, it } from 'vitest'
import { FitEncoder } from 'fit-file-parser'
import type { Activity, Checkin, Kind, Profile } from '../src/types'
import { addDays, mmss, monday, parseTime, weekday } from '../src/dates'
import { KINDS, adapt, buildWorkout, computeZones, isDuplicate, load, loadRatio, paceRange, phaseOf, planWeek, powerRange, readiness, sumWeek, target, thresholdSpeed, volumeBase } from '../src/engine'
import { ascent, parseFit, parseGpx, parseTcx, summarize } from '../src/importers'

const A = (o: Partial<Activity>): Activity => ({ id: String(Math.random()), date: '2026-12-21', sport: 'run', minutes: 30, source: 'Saisie', ...o })
const good: Checkin = { date: 'x', sleepH: 8, sleepQ: 5, fatigue: 1, legs: 1, pain: 0, motivation: 5, stress: 1, recovery: 5 }
const P: Profile = { id: 'me', sex: 'Homme', age: 30, height: 180, weight: 63, old10k: '42:00', runBreakMonths: 2, cyclingPast: '', days: [60, 60, 60, 60, 0, 150, 120], goal: 'finir', goalText: '', gear: { trainer: false, power: false, hr: false, coros: false, igpsport: false }, runMin: 0, bikeMin: 120, injuries: '', injured: false, createdAt: '' }

describe('calculs', () => {
  it('dates et durées', () => {
    expect(monday('2026-12-27')).toBe('2026-12-21'); expect(addDays('2026-03-28', 2)).toBe('2026-03-30'); expect(weekday('2026-12-27')).toBe(6)
    expect(parseTime('1:15')).toBe(75); expect(parseTime('20:30', true)).toBe(20.5); expect(parseTime('1:00:30')).toBe(60.5); expect(parseTime('1:75')).toBeUndefined(); expect(mmss(4.9999)).toBe('5:00')
  })
  it('la somme des étapes est égale à la durée', () => {
    for (const k of Object.keys(KINDS) as Kind[]) for (let d = 15; d <= 240; d += 5) {
      if (k === 'rest') continue
      const s = buildWorkout(k, d)
      expect(s.reduce((t, x) => t + x.min, 0), `${k} ${d}`).toBeCloseTo(d, 6)
      expect(s.every(x => x.min > 0), `${k} ${d}`).toBe(true)
    }
  })
  it('zones : uniquement avec un test valide', () => {
    expect(computeZones([], '2026-12-27').runSpeed).toBeUndefined(); expect(target(2, 'run', {})).toBe('RPE 3-4, conversation possible')
    expect(computeZones([{ id: '1', date: '2026-01-01', type: 'run10k', value: 42 }], '2026-12-27').runSpeed).toBeUndefined()
    expect(thresholdSpeed(10, 60)).toBe(10); expect(thresholdSpeed(10, 42)).toBeCloseTo(14.0, 1)
    expect(computeZones([{ id: '1', date: '2026-12-20', type: 'ftp20', value: 200 }], '2026-12-27').ftp).toBe(190)
    expect(powerRange(4, 200)).toBe('182 à 210 W'); expect(paceRange(2, 12)).toBe('5:41 à 6:25/km')
  })
  it('charge sRPE', () => {
    expect(load(A({ minutes: 45, rpe: 6 }))).toBe(270); expect(load(A({}))).toBeUndefined()
    expect(sumWeek([A({ rpe: 5, km: 5 }), A({ sport: 'bike', minutes: 60, rpe: 4 }), A({}), A({ date: '2026-12-28', rpe: 9 })], '2026-12-21')).toMatchObject({ run: 60, bike: 60, load: 390, missing: 1, count: 3, runKm: 5 })
    expect(loadRatio([A({ rpe: 5 })], '2026-12-27')).toBeUndefined()
    const reg = [0, 7, 14, 21].map(k => A({ date: addDays('2026-12-22', -k), rpe: 5 })).concat(A({ date: '2026-11-30', minutes: 0 }))
    expect(loadRatio(reg, '2026-12-27')!.ratio).toBeCloseTo(1)
  })
  it('questionnaire : adapte et n’augmente jamais', () => {
    expect(readiness(good)).toBe(100); expect(adapt('runThreshold', 50, good)).toEqual({ kind: 'runThreshold', duration: 50, reasons: [] })
    expect(adapt('runThreshold', 50, { ...good, pain: 8 }).kind).toBe('rest'); expect(adapt('brick', 90, { ...good, pain: 5 }).kind).toBe('bikeEasy')
    expect(adapt('bikeThreshold', 60, { ...good, fatigue: 5, legs: 5, recovery: 1, sleepQ: 1 })).toMatchObject({ kind: 'bikeEasy', duration: 40 })
    for (const k of Object.keys(KINDS) as Kind[]) for (const pain of [0, 2, 5, 9]) for (const fatigue of [1, 3, 5]) for (const sleepH of [3, 6, 8]) expect(adapt(k, 60, { ...good, pain, fatigue, legs: fatigue, sleepH }).duration).toBeLessThanOrEqual(60)
  })
  it('plan : prudent et dans les disponibilités', () => {
    const mon = '2026-12-28'
    expect(planWeek({ profile: P, monday: mon, weekIndex: 0, base: { run: 0, bike: 120 }, races: [] }).items).toHaveLength(4)
    for (const goal of ['reprise', 'finir', 'performance'] as const) for (const run of [0, 80, 200]) for (let wi = 0; wi < 12; wi++) {
      const x = planWeek({ profile: { ...P, goal }, monday: mon, weekIndex: wi, base: { run, bike: 200 }, races: [] })
      expect(new Set(x.items.map(i => i.date)).size).toBe(x.items.length)
      for (const i of x.items) expect(i.duration).toBeLessThanOrEqual(P.days[weekday(i.date)])
      if (run === 0) expect(x.items.some(i => ['runThreshold', 'runVO2', 'runLong', 'brick'].includes(i.kind))).toBe(false)
      const r = x.items.filter(i => KINDS[i.kind].sport === 'run').reduce((t, i) => t + i.duration, 0)
      expect(r, `${goal} ${run} ${wi}`).toBeLessThanOrEqual(Math.max(60, run * 1.08 + 8))
    }
    const race = { id: 'r', date: '2027-01-02', name: 'R', format: '', priority: 'A' as const }
    const rw = planWeek({ profile: P, monday: mon, weekIndex: 5, base: { run: 100, bike: 200 }, races: [race] })
    expect(rw.items.every(i => i.date < race.date && !KINDS[i.kind].hard)).toBe(true); expect(phaseOf('2026-12-21', 5, [race], 'finir')).toBe('Affûtage')
    expect(volumeBase(P, [A({ date: '2026-12-08', minutes: 40 }), A({ date: '2026-12-15', minutes: 50 }), A({ date: '2026-12-22', minutes: 10 })], mon)).toMatchObject({ run: 45, bike: 0 })
  })
  it('doublons', () => {
    const s = Date.parse('2026-12-21T08:00:00Z')
    expect(isDuplicate(A({ start: s, minutes: 60 }), A({ start: s + 30e3, minutes: 61 }))).toBe(true); expect(isDuplicate(A({ start: s }), A({ start: s + 36e5 }))).toBe(false)
    expect(isDuplicate(A({ start: s, km: 5 }), A({ km: 5.05 }))).toBe(true); expect(isDuplicate(A({}), A({ sport: 'bike' }))).toBe(false)
  })
})
describe('imports', () => {
  it('GPX', () => {
    const pt = (i: number) => `<trkpt lat="${47 + i * 0.001}" lon="-1.3"><ele>${50 + i * 5}</ele><time>2026-12-20T09:0${i}:00Z</time><extensions><x:TrackPointExtension><x:hr>${140 + i}</x:hr><x:cad>85</x:cad></x:TrackPointExtension></extensions></trkpt>`
    const [a] = parseGpx(`<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:x="u"><trk><type>running</type><trkseg>${[0, 1, 2, 3, 4].map(pt).join('')}</trkseg></trk></gpx>`)
    expect(a).toMatchObject({ sport: 'run', minutes: 4, hr: 142, hrMax: 144, elevation: 20, cadence: 170 }); expect(a.km).toBeCloseTo(0.44, 2)
    expect(() => parseGpx('<gpx><trk><trkpt lat="1" lon="1"/></trk></gpx>')).toThrow(); expect(ascent([10, 11, 10, 11, 10])).toBe(0)
    expect(summarize([{ t: 0, dist: 0 }, { t: 10000, dist: 50 }, { t: 310000, dist: 52 }, { t: 320000, dist: 100 }]).minutes).toBeCloseTo(20 / 60)
  })
  it('TCX', () => {
    const [a] = parseTcx(`<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Biking"><Id>2026-12-20T09:00:00Z</Id><Lap StartTime="2026-12-20T09:00:00Z"><TotalTimeSeconds>3600</TotalTimeSeconds><DistanceMeters>30000</DistanceMeters><Track><Trackpoint><Time>2026-12-20T09:00:00Z</Time><HeartRateBpm><Value>130</Value></HeartRateBpm><Extensions><TPX xmlns="z"><Watts>180</Watts></TPX></Extensions></Trackpoint></Track></Lap></Activity></Activities></TrainingCenterDatabase>`)
    expect(a).toMatchObject({ sport: 'bike', minutes: 60, km: 30, hr: 130, power: 180 })
  })
  it('FIT', async () => {
    const t = FitEncoder.toFitTimestamp(new Date('2026-12-20T09:00:00Z')), f = (number: number, size: number, baseType: number, value: number) => ({ number, size, baseType, value })
    const b = new FitEncoder().writeMessage(0, [f(0, 1, 0, 4), f(4, 4, 134, t)])
      .writeMessage(18, [f(253, 4, 134, t + 3600), f(2, 4, 134, t), f(5, 1, 0, 2), f(7, 4, 134, 3600e3), f(8, 4, 134, 3500e3), f(9, 4, 134, 3000000), f(16, 1, 2, 135), f(17, 1, 2, 160), f(18, 1, 2, 88), f(20, 2, 132, 190), f(22, 2, 132, 250)]).close()
    const [a] = await parseFit(b.slice().buffer as ArrayBuffer)
    expect(a).toMatchObject({ sport: 'bike', km: 30, hr: 135, hrMax: 160, cadence: 88, power: 190, elevation: 250 }); expect(a.minutes).toBeCloseTo(58.33, 1)
  })
})
