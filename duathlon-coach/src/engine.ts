import type { Activity, Checkin, Kind, Profile, Race, Session, Sport, Step, Test, TestType } from './types'
import { addDays, diffDays, mmss, monday, weekday } from './dates'

/* ---------- Catalogue ---------- */
interface KindInfo { label: string; sport: Sport | 'brick'; rpe: number; hard: boolean; goal: string; benefit: string }
export const KINDS: Record<Kind, KindInfo> = {
  runWalk: { label: 'Course et marche', sport: 'run', rpe: 3, hard: false, goal: 'Réhabituer le corps aux impacts sans fatigue résiduelle.', benefit: 'Tendons et os se renforcent plus lentement que le cœur : le fractionné course/marche leur laisse le temps de suivre.' },
  runEasy: { label: 'Footing facile', sport: 'run', rpe: 3, hard: false, goal: 'Accumuler du temps de course en restant à l’aise.', benefit: 'Développe les capillaires et les mitochondries, améliore l’utilisation des graisses.' },
  runStrides: { label: 'Footing et lignes droites', sport: 'run', rpe: 4, hard: false, goal: 'Retrouver du relâchement et une foulée vive, sans fatigue.', benefit: 'Stimule la coordination et l’économie de course avec très peu de charge.' },
  runThreshold: { label: 'Course au seuil', sport: 'run', rpe: 7, hard: true, goal: 'Tenir un effort soutenu et régulier.', benefit: 'Repousse l’intensité à partir de laquelle le lactate s’accumule.' },
  runVO2: { label: 'Course rapide 1 min / 1 min', sport: 'run', rpe: 8, hard: true, goal: 'Courir vite en gardant une bonne technique.', benefit: 'Sollicite la consommation maximale d’oxygène et le débit cardiaque.' },
  runLong: { label: 'Sortie longue course', sport: 'run', rpe: 4, hard: true, goal: 'Allonger la durée à allure confortable.', benefit: 'Renforce l’endurance et la résistance musculaire aux impacts.' },
  bikeEasy: { label: 'Vélo facile', sport: 'bike', rpe: 3, hard: false, goal: 'Tourner les jambes souplement.', benefit: 'Entretient l’endurance sans impact et favorise la récupération active.' },
  bikeTempo: { label: 'Vélo tempo', sport: 'bike', rpe: 6, hard: true, goal: 'Tenir des blocs soutenus mais contrôlés.', benefit: 'Augmente l’endurance de force et l’épargne du glycogène.' },
  bikeThreshold: { label: 'Vélo au seuil', sport: 'bike', rpe: 7, hard: true, goal: 'Tenir un effort proche de l’intensité de course.', benefit: 'Élève la puissance soutenable sur 40 à 60 minutes.' },
  bikeVO2: { label: 'Vélo intervalles 3 min', sport: 'bike', rpe: 8, hard: true, goal: 'Répéter des efforts très soutenus et réguliers.', benefit: 'Développe la puissance aérobie maximale.' },
  bikeLong: { label: 'Sortie longue vélo', sport: 'bike', rpe: 4, hard: true, goal: 'Construire le fond et tester l’alimentation.', benefit: 'Augmente l’endurance aérobie et les réserves de glycogène.' },
  brick: { label: 'Enchaînement vélo-course', sport: 'brick', rpe: 6, hard: true, goal: 'Apprendre à courir avec des jambes de vélo.', benefit: 'Habitue le système neuromusculaire à la transition, spécifique au duathlon.' },
  opener: { label: 'Activation d’avant-course', sport: 'bike', rpe: 3, hard: false, goal: 'Réveiller les jambes sans fatigue.', benefit: 'Maintient la vivacité neuromusculaire pendant l’affûtage.' },
  strength: { label: 'Renforcement', sport: 'strength', rpe: 5, hard: false, goal: 'Renforcer mollets, hanches et tronc.', benefit: 'Améliore l’économie de course et la tolérance aux impacts.' },
  mobility: { label: 'Mobilité douce', sport: 'other', rpe: 1, hard: false, goal: 'Bouger sans créer de fatigue.', benefit: 'Favorise la détente et la récupération.' },
  rest: { label: 'Repos', sport: 'other', rpe: 0, hard: false, goal: 'Assimiler l’entraînement.', benefit: 'Les adaptations se construisent pendant la récupération.' },
  custom: { label: 'Séance libre', sport: 'other', rpe: 4, hard: false, goal: 'Objectif défini par vous.', benefit: 'Dépend du contenu que vous choisissez.' },
}
const MIN_DUR: Partial<Record<Kind, number>> = { runStrides: 25, runThreshold: 35, runVO2: 30, bikeTempo: 35, bikeThreshold: 35, bikeVO2: 35, brick: 45 }

export function buildWorkout(kind0: Kind, dur: number, notes = ''): Step[] {
  let kind = kind0
  if (kind === 'rest' || dur <= 0) return []
  // Trop court pour le contenu prévu : version facile du même sport.
  if (dur < (MIN_DUR[kind] ?? 0)) kind = KINDS[kind].sport === 'run' ? 'runEasy' : 'bikeEasy'
  const sport: Sport = KINDS[kind].sport === 'brick' ? 'bike' : KINDS[kind].sport as Sport
  const warm = (min: number, text: string, zone = 1): Step => ({ phase: 'Échauffement', min, zone, text, sport })
  const cool = (min: number, text = 'Relâcher progressivement'): Step => ({ phase: 'Retour au calme', min, zone: 1, text, sport })
  const intervals = (w: number, c: number, on: number, off: number, max: number, zone: number, text: string, offText: string, fill: 'before' | 'after' = 'after', offZone = 1, wText = 'Monter en intensité progressivement'): Step[] => {
    const body = dur - w - c
    const reps = Math.max(1, Math.min(max, Math.floor(body / (on + off) + 1e-9)))
    const used = reps * (on + off)
    const main: Step = { phase: 'Corps', min: used, zone, text, sport, reps, on, off, offZone, offText }
    const left = body - used
    const fillStep: Step[] = left > 0.01 ? [{ phase: 'Corps', min: left, zone: offZone === 1 && kind === 'runWalk' ? 1 : 2, text: kind === 'runWalk' ? 'Marche active' : 'Endurance facile', sport }] : []
    return [warm(w, wText), ...(fill === 'before' ? [...fillStep, main] : [main, ...fillStep]), cool(c)]
  }
  const steady = (w: number, c: number, zone: number, text: string): Step[] => {
    const k = Math.min(1, dur / (w + c + 10))
    const a = Math.round(w * k), b = Math.round(c * k)
    return [warm(a, 'Démarrer très doucement'), { phase: 'Corps', min: dur - a - b, zone, text, sport }, cool(b)]
  }
  switch (kind) {
    case 'runWalk': return dur < 13 ? steady(2, 2, 1, 'Marche active') : intervals(5, 5, 2, 1, 99, 2, 'Course facile', 'marche', 'after', 1, 'Marche active')
    case 'runEasy': return steady(5, 5, 2, 'Course facile, respiration calme')
    case 'runLong': return steady(10, 5, 2, 'Allure facile et constante')
    case 'runStrides': return intervals(8, 5, 1 / 3, 2 / 3, 6, 4, 'Ligne droite rapide et relâchée', 'marche ou trot', 'before')
    case 'runThreshold': return intervals(12, 8, 6, 2, 4, 4, 'Effort soutenu et régulier', 'trot facile')
    case 'runVO2': return intervals(12, 8, 1, 1, 12, 5, 'Rapide, buste haut', 'trot facile')
    case 'bikeEasy': return steady(5, 5, 2, 'Petit braquet, 85 à 95 tr/min')
    case 'bikeLong': return steady(10, 10, 2, 'Endurance, boire et manger régulièrement')
    case 'bikeTempo': return intervals(10, 8, 12, 4, 4, 3, 'Bloc tempo régulier', 'pédalage souple')
    case 'bikeThreshold': return intervals(12, 8, 8, 4, 4, 4, 'Bloc au seuil', 'pédalage souple')
    case 'bikeVO2': return intervals(12, 8, 3, 3, 6, 5, 'Intervalle très soutenu', 'pédalage souple')
    case 'opener': return dur < 15 ? steady(3, 3, 2, 'Pédalage souple') : intervals(8, 4, 1 / 3, 2 / 3, 4, 4, 'Accélération vive', 'souple', 'before')
    case 'brick': {
      const run = Math.max(10, Math.min(30, Math.round(dur * 0.22 / 5) * 5))
      return [
        warm(10, 'Vélo facile'),
        { phase: 'Corps', min: dur - 10 - run - 5, zone: 3, text: 'Vélo soutenu, cadence libre en fin de bloc', sport: 'bike' },
        { phase: 'Corps', min: run, zone: 3, text: 'Course dès la descente du vélo, foulée courte', sport: 'run' },
        { phase: 'Retour au calme', min: 5, zone: 1, text: 'Marche ou trot très facile', sport: 'run' },
      ]
    }
    case 'strength': return [warm(Math.min(5, dur / 4), 'Mobilité chevilles, hanches'), { phase: 'Corps', min: dur - 2 * Math.min(5, dur / 4), zone: 3, text: 'Montées sur mollets, fentes, pont fessier, gainage : 3 séries de 8 à 12, une minute de repos', sport }, cool(Math.min(5, dur / 4), 'Étirements légers')]
    case 'mobility': return [{ phase: 'Récupération', min: dur, zone: 1, text: 'Mobilité, respiration ou marche tranquille', sport }]
    default: return [{ phase: 'Corps', min: dur, zone: 2, text: notes || 'Contenu libre', sport }]
  }
}
export const recoveryAdvice = (k: Kind) => KINDS[k].hard
  ? 'Garder la journée suivante facile. Boire et manger dans les deux heures.'
  : 'Aucune récupération particulière : la séance doit laisser frais.'

/* ---------- Tests et zones ---------- */
export const TESTS: Record<TestType, { label: string; unit: string; hint: string; time?: boolean; min: number; max: number }> = {
  run3k: { label: 'Course 3 km', unit: 'mm:ss', time: true, hint: 'Temps sur 3 km à fond, sur plat', min: 7, max: 40 },
  run5k: { label: 'Course 5 km', unit: 'mm:ss', time: true, hint: 'Temps sur 5 km à fond, sur plat', min: 12, max: 60 },
  run10k: { label: 'Course 10 km', unit: 'mm:ss', time: true, hint: 'Résultat récent uniquement', min: 25, max: 120 },
  vma: { label: 'VMA', unit: 'km/h', hint: 'Demi-Cooper : distance en 6 min (en m) divisée par 100', min: 6, max: 26 },
  ftp20: { label: 'Vélo 20 min', unit: 'W moyens', hint: 'La FTP est estimée à 95 % de cette valeur', min: 50, max: 550 },
  ftp: { label: 'FTP connue', unit: 'W', hint: 'Valeur récente issue d’un test', min: 50, max: 550 },
  lthrRun: { label: 'FC seuil course', unit: 'bpm', hint: 'Moyenne des 20 dernières minutes d’un contre-la-montre de 30 min', min: 100, max: 220 },
  lthrBike: { label: 'FC seuil vélo', unit: 'bpm', hint: 'Même protocole, à vélo', min: 100, max: 220 },
}
export const TEST_VALID_DAYS = 120
export const testValid = (t: Test, ref: string) => t.date <= ref && diffDays(t.date, ref) <= TEST_VALID_DAYS

/** Vitesse tenable 60 min (km/h) à partir d'un chrono, formule de Riegel (exposant 1,06). */
export const thresholdSpeed = (km: number, min: number) => km * Math.pow(60 / min, 1 / 1.06)

export interface Zones { runSpeed?: number; ftp?: number; hrRun?: number; hrBike?: number; runFrom?: Test; bikeFrom?: Test }
export function computeZones(tests: Test[], ref: string): Zones {
  const ok = tests.filter(t => testValid(t, ref)).sort((a, b) => b.date.localeCompare(a.date))
  const last = (...ty: TestType[]) => ok.find(t => ty.includes(t.type))
  const z: Zones = {}
  const r = last('run3k', 'run5k', 'run10k', 'vma')
  if (r) {
    z.runFrom = r
    z.runSpeed = r.type === 'vma' ? r.value * 0.86 : thresholdSpeed({ run3k: 3, run5k: 5, run10k: 10 }[r.type as 'run3k'], r.value)
  }
  const b = last('ftp20', 'ftp')
  if (b) { z.bikeFrom = b; z.ftp = b.type === 'ftp20' ? b.value * 0.95 : b.value }
  z.hrRun = last('lthrRun')?.value
  z.hrBike = last('lthrBike')?.value
  return z
}
const RUN_Z = [[0, .78], [.78, .88], [.88, .945], [.945, 1.01], [1.01, 1.16]]
const POW_Z = [[0, .55], [.55, .75], [.76, .90], [.91, 1.05], [1.06, 1.20]]
const HR_RUN = [[0, .85], [.85, .89], [.90, .94], [.95, .99], [1, 0]]
const HR_BIKE = [[0, .81], [.81, .89], [.90, .93], [.94, .99], [1, 0]]
export const RPE_Z = ['RPE 1-2, très facile', 'RPE 3-4, conversation possible', 'RPE 5-6, phrases courtes', 'RPE 7-8, quelques mots', 'RPE 9, très dur']
export const ZONE_NAMES = ['Récupération', 'Endurance', 'Tempo', 'Seuil', 'Haute intensité']

export function paceRange(zone: number, speed: number) {
  const [a, b] = RUN_Z[zone - 1]
  return a === 0 ? `plus lent que ${mmss(60 / (speed * b))}/km` : `${mmss(60 / (speed * b))} à ${mmss(60 / (speed * a))}/km`
}
export function powerRange(zone: number, ftp: number) {
  const [a, b] = POW_Z[zone - 1]
  return a === 0 ? `moins de ${Math.round(ftp * b)} W` : `${Math.round(ftp * a)} à ${Math.round(ftp * b)} W`
}
export function hrRange(zone: number, lthr: number, sport: 'run' | 'bike') {
  const [a, b] = (sport === 'run' ? HR_RUN : HR_BIKE)[zone - 1]
  return a === 0 ? `moins de ${Math.round(lthr * b)} bpm` : b === 0 ? `${lthr} bpm et plus` : `${Math.round(lthr * a)} à ${Math.round(lthr * b)} bpm`
}
export function target(zone: number, sport: Sport, z: Zones, walk = false): string {
  if (walk) return 'marche'
  const out: string[] = []
  if (sport === 'run' && z.runSpeed) out.push(paceRange(zone, z.runSpeed))
  if (sport === 'bike' && z.ftp) out.push(powerRange(zone, z.ftp))
  // La FC réagit trop lentement pour piloter les efforts courts de zone 5.
  if (zone < 5 && sport === 'run' && z.hrRun) out.push(hrRange(zone, z.hrRun, 'run'))
  if (zone < 5 && sport === 'bike' && z.hrBike) out.push(hrRange(zone, z.hrBike, 'bike'))
  out.push(RPE_Z[zone - 1])
  return out.join(' · ')
}

/* ---------- Charge ---------- */
export const load = (a: Activity) => a.rpe ? Math.round(a.minutes * a.rpe) : undefined
export interface WeekSum { monday: string; run: number; bike: number; other: number; runKm: number; bikeKm: number; load: number; missing: number; count: number }
export function sumWeek(acts: Activity[], mon: string): WeekSum {
  const end = addDays(mon, 6)
  const s: WeekSum = { monday: mon, run: 0, bike: 0, other: 0, runKm: 0, bikeKm: 0, load: 0, missing: 0, count: 0 }
  for (const a of acts) {
    if (a.date < mon || a.date > end) continue
    s.count++
    if (a.sport === 'run') { s.run += a.minutes; s.runKm += a.km ?? 0 }
    else if (a.sport === 'bike') { s.bike += a.minutes; s.bikeKm += a.km ?? 0 }
    else s.other += a.minutes
    const l = load(a)
    if (l === undefined) s.missing++; else s.load += l
  }
  return s
}
/** Charge 7 jours / moyenne hebdomadaire sur 28 jours. Rien si moins de 28 jours d'historique. */
export function loadRatio(acts: Activity[], ref: string) {
  if (!acts.length) return undefined
  const first = acts.reduce((m, a) => a.date < m ? a.date : m, ref)
  if (diffDays(first, ref) < 27) return undefined
  const sum = (n: number) => acts.filter(a => a.date <= ref && a.date > addDays(ref, -n)).reduce((t, a) => t + (load(a) ?? 0), 0)
  const chronic = sum(28) / 4
  return chronic > 0 ? { acute: sum(7), chronic, ratio: sum(7) / chronic } : undefined
}

/* ---------- Questionnaire et adaptation ---------- */
export function readiness(c: Checkin) {
  const good = (x: number) => (x - 1) / 4, bad = (x: number) => (5 - x) / 4
  const sleep = Math.max(0, Math.min(1, (c.sleepH - 4) / 4))
  return Math.round(15 * sleep + 10 * good(c.sleepQ) + 20 * bad(c.fatigue) + 15 * bad(c.legs) + 15 * (1 - c.pain / 10)
    + 5 * good(c.motivation) + 10 * bad(c.stress) + 10 * good(c.recovery))
}
const r5 = (n: number) => Math.round(n / 5) * 5
export function adapt(kind: Kind, duration: number, c: Checkin): { kind: Kind; duration: number; reasons: string[] } {
  const same = { kind, duration, reasons: [] as string[] }
  if (kind === 'rest' || kind === 'mobility') return same
  const s = readiness(c), info = KINDS[kind]
  const cut = (f: number) => Math.min(duration, Math.max(15, r5(duration * f)))
  const impact = info.sport === 'run' || info.sport === 'brick'
  const easy: Kind = kind === 'runWalk' ? 'runWalk' : info.sport === 'run' ? 'runEasy' : info.sport === 'bike' || info.sport === 'brick' ? 'bikeEasy' : 'mobility'
  if (c.pain >= 7) return { kind: 'rest', duration: 0, reasons: [`Douleur à ${c.pain}/10 : séance remplacée par du repos. Consultez un professionnel de santé avant de reprendre.`] }
  if (s < 35) return { kind: 'mobility', duration: Math.min(20, duration), reasons: [`Forme du jour à ${s}/100 : l’organisme n’est pas prêt à encaisser une charge. Mobilité douce ou repos.`] }
  if (c.pain >= 4) {
    if (impact) return { kind: 'bikeEasy', duration: Math.min(45, cut(0.6)), reasons: [`Douleur à ${c.pain}/10 : les impacts de la course sont supprimés. Vélo très facile, uniquement s’il est indolore ; sinon repos.`] }
    return { kind: easy, duration: cut(0.6), reasons: [`Douleur à ${c.pain}/10 : intensité retirée et durée réduite. Arrêtez si la douleur augmente.`] }
  }
  if (s < 55) return { kind: easy === 'mobility' ? kind : easy, duration: cut(0.7), reasons: [`Forme du jour à ${s}/100 : ${info.hard ? 'intensité retirée et ' : ''}durée réduite d’environ 30 %.`] }
  if (c.sleepH < 5 && info.rpe >= 6) return { kind: easy, duration, reasons: [`${String(c.sleepH).replace('.', ',')} h de sommeil : la séance intense devient facile.`] }
  if (c.pain >= 2 && impact && info.hard) return { kind: 'runEasy', duration: cut(info.sport === 'brick' ? 0.4 : 0.8), reasons: [`Gêne à ${c.pain}/10 : course facile et plus courte pour ne pas l’aggraver.`] }
  if (s < 70) return { kind, duration: cut(0.85), reasons: [`Forme du jour à ${s}/100 : contenu conservé, durée réduite d’environ 15 %.`] }
  return same
}

/* ---------- Plan hebdomadaire ---------- */
export function volumeBase(p: Profile, acts: Activity[], mon: string) {
  const first = acts.reduce<string | undefined>((m, a) => !m || a.date < m ? a.date : m, undefined)
  // Moins de deux semaines complètes enregistrées : volume déclaré.
  if (!first || diffDays(monday(first), mon) < 14) return { run: p.runMin, bike: p.bikeMin, source: 'volume déclaré' }
  const weeks = [1, 2, 3].filter(k => addDays(mon, -7 * k) >= monday(first)).map(k => sumWeek(acts, addDays(mon, -7 * k)))
  const best2 = (f: (w: WeekSum) => number) => { const v = weeks.map(f).sort((a, b) => b - a).slice(0, 2); return v.reduce((a, b) => a + b, 0) / v.length }
  return { run: best2(w => w.run), bike: best2(w => w.bike), source: 'séances réellement faites' }
}
export type Phase = 'Reprise' | 'Base' | 'Développement' | 'Spécifique' | 'Affûtage' | 'Semaine de course'
export function phaseOf(mon: string, weekIndex: number, races: Race[], goal: string): Phase {
  const end = addDays(mon, 6)
  if (races.some(r => r.date >= mon && r.date <= end)) return 'Semaine de course'
  const a = races.filter(r => r.priority === 'A' && r.date > end).sort((x, y) => x.date.localeCompare(y.date))[0]
  if (a) {
    const w = Math.round(diffDays(mon, monday(a.date)) / 7)
    if (w <= 1) return 'Affûtage'
    if (goal !== 'reprise' && weekIndex >= 2) { if (w <= 5) return 'Spécifique'; if (w <= 11) return 'Développement' }
  }
  if (goal === 'reprise') return 'Reprise'
  return weekIndex >= 8 && !a ? 'Développement' : 'Base'
}
export interface PlanItem { date: string; kind: Kind; duration: number }
export interface PlanInput { profile: Profile; monday: string; weekIndex: number; base: { run: number; bike: number }; races: Race[] }

export function planWeek({ profile: p, monday: mon, weekIndex: wi, base, races }: PlanInput): { phase: Phase; deload: boolean; items: PlanItem[] } {
  const phase = phaseOf(mon, wi, races, p.goal)
  const race = races.filter(r => monday(r.date) === mon).sort((a, b) => a.date.localeCompare(b.date))[0]
  const deload = phase !== 'Affûtage' && !race && wi % 4 === 3
  const mult = race ? 0.5 : phase === 'Affûtage' ? 0.7 : deload ? 0.7 : 1.08
  const runT = Math.min(360, Math.max(40, base.run * mult)), bikeT = Math.min(720, Math.max(60, base.bike * mult))
  const raceDay = race ? weekday(race.date) : 7
  const days = p.days.map((m, d) => ({ d, m })).filter(x => x.m >= 20 && x.d < raceDay - (race ? 1 : 0))
  const max = race ? 3 : base.run + base.bike < 150 ? 4 : 6
  const n = Math.min(days.length, max)

  const runKind: Kind = base.run < 45 || p.injured ? 'runWalk' : 'runEasy'
  const canStride = base.run >= 60 && !p.injured
  const canQuality = base.run >= 120 && !p.injured && p.goal !== 'reprise' && wi >= 2
  const light = deload || !!race
  const bikeQ: Kind = light || base.bike < 60 ? 'bikeEasy'
    : phase === 'Développement' || phase === 'Affûtage' ? 'bikeThreshold'
      : phase === 'Spécifique' ? (wi % 2 ? 'bikeVO2' : 'bikeThreshold') : 'bikeTempo'
  const runQ: Kind = light ? runKind
    : canQuality && (phase === 'Développement' || phase === 'Affûtage') ? 'runThreshold'
      : canQuality && phase === 'Spécifique' ? (wi % 2 ? 'runThreshold' : 'runVO2')
        : canStride ? 'runStrides' : runKind
  const brick = !light && !p.injured && base.run >= 45 && (phase === 'Spécifique' || (phase === 'Développement' && wi % 2 === 0))
  const long: Kind = light ? 'bikeEasy' : brick ? 'brick' : 'bikeLong'
  const runLong: Kind = !light && base.run >= 90 && !p.injured ? 'runLong' : runKind
  let kinds = ([runKind, long, bikeQ, runQ, 'bikeEasy', runLong] as Kind[]).slice(0, n)
  // Plafond de séances exigeantes selon l'objectif et l'âge.
  const maxHard = p.goal === 'performance' && p.age < 45 ? 3 : 2
  for (let i = kinds.length - 1; i >= 0 && kinds.filter(k => KINDS[k].hard).length > maxHard; i--)
    if (KINDS[kinds[i]].hard) kinds[i] = KINDS[kinds[i]].sport === 'run' ? runKind : 'bikeEasy'

  const W: Partial<Record<Kind, number>> = { bikeLong: 1.8, brick: 1.8, runLong: 1.4, bikeTempo: 1.1, bikeThreshold: 1.1, bikeVO2: 1.1 }
  const w = (k: Kind) => W[k] ?? 1
  const isRun = (k: Kind) => KINDS[k].sport === 'run'
  const tot = (run: boolean) => kinds.filter(k => isRun(k) === run).reduce((s, k) => s + w(k), 0)
  const tr = tot(true), tb = tot(false)
  const want = kinds.map(k => {
    const raw = isRun(k) ? runT * w(k) / tr : bikeT * w(k) / tb
    return Math.max(20, Math.min(isRun(k) ? (k === 'runLong' ? 90 : 60) : 240, r5(raw)))
  })
  // Meilleure répartition : durée compatible, séances dures espacées, pas deux jours de course de suite.
  let best: number[] = [], bestS = Infinity
  const pick: number[] = []
  const rec = () => {
    if (pick.length === kinds.length) {
      let s = 0
      pick.forEach((di, i) => { s += Math.max(0, want[i] - days[di].m) })
      for (let i = 0; i < pick.length; i++) for (let j = i + 1; j < pick.length; j++) {
        const g = Math.abs(days[pick[i]].d - days[pick[j]].d), adj = g === 1 || g === 6
        if (!adj) continue
        if (KINDS[kinds[i]].hard && KINDS[kinds[j]].hard) s += 60
        const ri = isRun(kinds[i]) || kinds[i] === 'brick', rj = isRun(kinds[j]) || kinds[j] === 'brick'
        if (ri && rj) s += 40
        s += 1
      }
      if (s < bestS) { bestS = s; best = [...pick] }
      return
    }
    for (let i = 0; i < days.length; i++) if (!pick.includes(i)) { pick.push(i); rec(); pick.pop() }
  }
  if (n) rec()
  const items: PlanItem[] = best.map((di, i) => ({ date: addDays(mon, days[di].d), kind: kinds[i], duration: Math.min(want[i], Math.floor(days[di].m / 5) * 5) }))
  if (race && raceDay > 0 && p.days[raceDay - 1] >= 20) items.push({ date: addDays(race.date, -1), kind: 'opener', duration: 20 })
  return { phase, deload, items: items.sort((a, b) => a.date.localeCompare(b.date)) }
}

/* ---------- Doublons ---------- */
const near = (a: number, b: number, rel: number, abs: number) => Math.abs(a - b) <= Math.max(abs, rel * Math.max(a, b))
export function isDuplicate(a: Activity, b: Activity) {
  if (a.sport !== b.sport && a.sport !== 'other' && b.sport !== 'other') return false
  if (a.start && b.start) return Math.abs(a.start - b.start) < 120e3 && near(a.minutes, b.minutes, 0.05, 2)
  if (a.date !== b.date || !near(a.minutes, b.minutes, 0.03, 1)) return false
  return a.km === undefined || b.km === undefined || near(a.km, b.km, 0.03, 0.1)
}
export const mergeActivity = (keep: Activity, extra: Activity): Activity => {
  const out = { ...keep } as Record<string, unknown>
  for (const [k, v] of Object.entries(extra)) if (out[k] === undefined && v !== undefined) out[k] = v
  return out as unknown as Activity
}
export const isMissed = (s: Session, ref: string) => s.status === 'planned' && s.date < ref && s.kind !== 'rest'
