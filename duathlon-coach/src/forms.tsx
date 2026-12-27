import { useState } from 'react'
import type { Activity, Checkin, Goal, Kind, Profile, Race, Session, Sport, Test, TestType } from './types'
import { DAYS, addDays, dur, mmss, num, parseTime, today, uid } from './dates'
import { KINDS, TESTS } from './engine'
import { db, deleteActivity, deleteSession, refreshPlan, saveActivity, saveCheckin, saveSession } from './db'
import { Choice, Confirm, Field, Icon, Sheet } from './ui'

const str = (n?: number) => n === undefined ? '' : String(n).replace('.', ',')
const hms = (m: number) => { const s = Math.round(m * 60), p = (x: number) => String(x).padStart(2, '0'); return `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` }
export const SPORTS: { v: Sport; l: string }[] = [{ v: 'bike', l: 'Vélo' }, { v: 'run', l: 'Course' }, { v: 'strength', l: 'Renfo' }, { v: 'other', l: 'Autre' }]
export const RPES = Array.from({ length: 10 }, (_, i) => ({ v: i + 1, l: String(i + 1) }))
const Err = ({ children }: { children: string }) => children ? <p className="error" role="alert">{children}</p> : null

/* ---------- Profil et premier lancement ---------- */
const DRAFT = 'duathlon-brouillon'
interface D { age: string; sex: string; height: string; weight: string; old10k: string; brk: string; past: string; days: string[]; goal?: Goal; goalText: string; gear: Profile['gear']; run: string; bike: string; injuries: string; injured?: boolean; races: Race[] }
const blank: D = { age: '', sex: 'Homme', height: '180', weight: '63', old10k: '42:00', brk: '2', past: 'Compétition pendant 1 à 2 ans', days: Array(7).fill(''), goalText: '', gear: { trainer: false, power: false, hr: false, coros: false, igpsport: false }, run: '', bike: '', injuries: '', races: [] }
const fromProfile = (p: Profile): D => ({ age: str(p.age), sex: p.sex, height: str(p.height), weight: str(p.weight), old10k: p.old10k, brk: str(p.runBreakMonths), past: p.cyclingPast, days: p.days.map(d => d ? String(d) : ''), goal: p.goal, goalText: p.goalText, gear: p.gear, run: str(p.runMin), bike: str(p.bikeMin), injuries: p.injuries, injured: p.injured, races: [] })
const readDraft = (): D => { try { return { ...blank, ...JSON.parse(localStorage.getItem(DRAFT) ?? '{}') } } catch { return blank } }
const GEAR = [['coros', 'Montre COROS'], ['igpsport', 'Compteur iGPSPORT'], ['hr', 'Capteur de fréquence cardiaque'], ['power', 'Capteur de puissance'], ['trainer', 'Home-trainer']] as const

export function Onboarding({ profile, onDone }: { profile?: Profile; onDone: () => void }) {
  const [d, setD] = useState<D>(() => profile ? fromProfile(profile) : readDraft())
  const [step, setStep] = useState(0), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (x: Partial<D>) => {
    const n = { ...d, ...x }; setD(n)
    if (!profile) try { localStorage.setItem(DRAFT, JSON.stringify(n)) } catch { /* stockage indisponible */ }
  }
  const steps = ['Vous', 'Disponibilités', 'Objectif et matériel', 'Volume et blessures', ...(profile ? [] : ['Compétitions'])]
  const check = () => {
    const n = (s: string, a: number, b: number) => { const v = num(s); return v !== undefined && v >= a && v <= b }
    if (step === 0) {
      if (!n(d.age, 14, 99)) return 'Indiquez votre âge (14 à 99 ans).'
      if (!n(d.height, 120, 230) || !n(d.weight, 35, 200)) return 'Vérifiez la taille et le poids.'
      if (!n(d.brk || '0', 0, 240)) return 'Vérifiez la durée d’arrêt.'
    }
    if (step === 1) {
      if (d.days.some(x => x && !n(x, 0, 600))) return 'Les minutes doivent être comprises entre 0 et 600.'
      if (!d.days.some(x => (num(x) ?? 0) >= 20)) return 'Indiquez au moins un jour avec 20 minutes ou plus.'
    }
    if (step === 2 && !d.goal) return 'Choisissez un objectif.'
    if (step === 3) {
      if (!n(d.run, 0, 1500) || !n(d.bike, 0, 2400)) return 'Indiquez le volume de course et de vélo (0 si aucun).'
      if (d.injured === undefined) return 'Indiquez si une douleur est présente aujourd’hui.'
    }
    return ''
  }
  const next = async () => {
    const e = check(); setErr(e); if (e) return
    if (step < steps.length - 1) { setStep(step + 1); window.scrollTo(0, 0); return }
    setBusy(true)
    try {
      await db.profile.put({
        id: 'me', sex: d.sex, age: num(d.age)!, height: num(d.height)!, weight: num(d.weight)!, old10k: d.old10k, runBreakMonths: num(d.brk || '0')!, cyclingPast: d.past,
        days: d.days.map(x => num(x) ?? 0), goal: d.goal!, goalText: d.goalText.trim(), gear: d.gear, runMin: num(d.run)!, bikeMin: num(d.bike)!, injuries: d.injuries.trim(), injured: d.injured!, createdAt: profile?.createdAt ?? new Date().toISOString(),
      })
      if (d.races.length) await db.races.bulkPut(d.races)
      await refreshPlan()
      try { localStorage.removeItem(DRAFT); void navigator.storage?.persist?.() } catch { /* sans effet */ }
      onDone()
    } catch (x) { setErr(`Enregistrement impossible : ${(x as Error).message}`); setBusy(false) }
  }
  const text = (k: 'age' | 'height' | 'weight' | 'old10k' | 'brk' | 'past' | 'run' | 'bike', label: string, mode?: 'numeric' | 'decimal', hint?: string) =>
    <Field label={label} hint={hint}><input inputMode={mode} value={d[k]} onChange={e => set({ [k]: e.target.value })} /></Field>
  return (
    <div className={profile ? '' : 'onboarding'}>
      {!profile && step === 0 && <div className="intro"><h1>Votre plan duathlon</h1><p>Cinq étapes. Vos réponses restent sur cet appareil et sont gardées en brouillon.</p></div>}
      <div className="progress" aria-hidden="true">{steps.map((s, i) => <i key={s} className={i <= step ? 'on' : ''} />)}</div>
      <h2 className="step-title">{steps[step]}</h2>
      <div className="form fade" key={step}>
        {step === 0 && <>
          <div className="grid2">{text('age', 'Âge', 'numeric')}
            <Field label="Sexe"><select value={d.sex} onChange={e => set({ sex: e.target.value })}><option>Homme</option><option>Femme</option></select></Field>
            {text('height', 'Taille (cm)', 'numeric')}{text('weight', 'Poids (kg)', 'decimal')}</div>
          {text('old10k', 'Ancien temps sur 10 km', undefined, 'Gardé pour mémoire. Jamais utilisé pour calculer vos allures : il ne reflète pas votre forme actuelle.')}
          {text('brk', 'Arrêt récent de la course (mois)', 'numeric')}{text('past', 'Passé cycliste')}
        </>}
        {step === 1 && <>
          <p className="muted">Minutes disponibles chaque jour. Laissez vide pour un jour sans entraînement.</p>
          <div className="days">{DAYS.map((n, i) => <Field key={n} label={n}><input inputMode="numeric" placeholder="0" value={d.days[i]} onChange={e => set({ days: d.days.map((x, k) => k === i ? e.target.value : x) })} /></Field>)}</div>
        </>}
        {step === 2 && <>
          <Choice label="Objectif principal" value={d.goal} onChange={goal => set({ goal })} options={[{ v: 'reprise', l: 'Reprendre en douceur' }, { v: 'finir', l: 'Finir un duathlon' }, { v: 'performance', l: 'Viser un chrono' }]} />
          <Field label="Précisez si besoin"><input value={d.goalText} placeholder="Distance, date, temps visé" onChange={e => set({ goalText: e.target.value })} /></Field>
          <fieldset className="checks"><legend>Matériel</legend>{GEAR.map(([k, l]) => <label key={k}><input type="checkbox" checked={d.gear[k]} onChange={e => set({ gear: { ...d.gear, [k]: e.target.checked } })} />{l}</label>)}</fieldset>
        </>}
        {step === 3 && <>
          <div className="grid2">{text('run', 'Course (min/semaine)', 'numeric')}{text('bike', 'Vélo (min/semaine)', 'numeric')}</div>
          <p className="muted">Moyenne réelle des quatre dernières semaines, pas de votre meilleure période. Le plan part de là.</p>
          <Field label="Blessures passées ou actuelles"><textarea rows={3} value={d.injuries} onChange={e => set({ injuries: e.target.value })} /></Field>
          <Choice label="Une blessure est-elle douloureuse aujourd’hui ?" value={d.injured === undefined ? undefined : d.injured ? 1 : 0} onChange={v => set({ injured: v === 1 })} options={[{ v: 0, l: 'Non' }, { v: 1, l: 'Oui' }]} />
          {d.injured && <p className="note">Le plan limitera la course à de la course/marche facile. Faites évaluer cette douleur par un professionnel de santé.</p>}
        </>}
        {step === 4 && <>
          <p className="muted">Facultatif. Vous pourrez en ajouter plus tard dans Profil.</p>
          {d.races.map(r => <div className="line" key={r.id}><div><b>{r.name}</b><small>{r.date} · {r.format || 'format non précisé'}</small></div><button className="icon" aria-label={`Retirer ${r.name}`} onClick={() => set({ races: d.races.filter(x => x.id !== r.id) })}><Icon n="close" /></button></div>)}
          <RaceForm onSave={r => set({ races: [...d.races, r] })} />
        </>}
      </div>
      <Err>{err}</Err>
      <div className="row end">{step > 0 && <button className="btn ghost" onClick={() => { setErr(''); setStep(step - 1) }}>Retour</button>}
        <button className="btn" disabled={busy} onClick={next}>{step < steps.length - 1 ? 'Continuer' : profile ? 'Enregistrer' : 'Créer mon plan'}</button></div>
    </div>
  )
}

export function RaceForm({ onSave }: { onSave: (r: Race) => void }) {
  const [name, setName] = useState(''), [date, setDate] = useState(''), [format, setFormat] = useState(''), [priority, setP] = useState<'A' | 'B'>('A'), [err, setErr] = useState('')
  return (
    <div className="form sub">
      <Field label="Nom de la compétition"><input value={name} onChange={e => setName(e.target.value)} /></Field>
      <div className="grid2"><Field label="Date"><input type="date" min={today()} value={date} onChange={e => setDate(e.target.value)} /></Field>
        <Field label="Format"><input value={format} placeholder="5 / 20 / 2,5 km" onChange={e => setFormat(e.target.value)} /></Field></div>
      <Choice label="Priorité" value={priority} onChange={setP} options={[{ v: 'A', l: 'Objectif principal' }, { v: 'B', l: 'Course de préparation' }]} />
      <Err>{err}</Err>
      <button className="btn ghost" onClick={() => {
        if (!name.trim() || !date || date < today()) return setErr('Un nom et une date à venir sont nécessaires.')
        onSave({ id: uid(), name: name.trim(), date, format: format.trim(), priority }); setName(''); setDate(''); setFormat(''); setErr('')
      }}>Ajouter la compétition</button>
    </div>
  )
}

export function TestForm({ onDone }: { onDone: () => void }) {
  const [type, setType] = useState<TestType>('run5k'), [v, setV] = useState(''), [date, setDate] = useState(today()), [err, setErr] = useState('')
  const t = TESTS[type]
  const save = async () => {
    const x = t.time ? parseTime(v, true) : num(v)
    if (x === undefined || x < t.min || x > t.max) return setErr(`Valeur attendue en ${t.unit}, entre ${t.min} et ${t.max}${t.time ? ' minutes' : ''}.`)
    if (!date || date > today()) return setErr('La date du test ne peut pas être dans le futur.')
    if (await db.tests.where('date').equals(date).filter(o => o.type === type).count()) return setErr('Ce test est déjà enregistré à cette date.')
    await db.tests.add({ id: uid(), type, value: x, date }); onDone()
  }
  return (
    <div className="form">
      <Field label="Type de test"><select value={type} onChange={e => { setType(e.target.value as TestType); setErr('') }}>{Object.entries(TESTS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></Field>
      <Field label={`Résultat (${t.unit})`} hint={t.hint}><input value={v} inputMode={t.time ? 'text' : 'decimal'} placeholder={t.time ? 'mm:ss' : ''} onChange={e => setV(e.target.value)} /></Field>
      <Field label="Date du test" hint="Un test de plus de 120 jours n’est plus utilisé."><input type="date" max={today()} value={date} onChange={e => setDate(e.target.value)} /></Field>
      <p className="note">Un test à fond demande d’être reposé et sans douleur. En reprise, attendez de courir régulièrement avant un test de course.</p>
      <Err>{err}</Err>
      <button className="btn" onClick={save}>Enregistrer le test</button>
    </div>
  )
}
export const testValue = (t: Test) => TESTS[t.type].time ? mmss(t.value) : `${str(t.value)} ${TESTS[t.type].unit}`

/* ---------- Questionnaire ---------- */
const Q: { k: 'sleepQ' | 'fatigue' | 'legs' | 'motivation' | 'stress' | 'recovery'; l: string; o: string[] }[] = [
  { k: 'sleepQ', l: 'Qualité du sommeil', o: ['Très mauvaise', 'Mauvaise', 'Moyenne', 'Bonne', 'Excellente'] },
  { k: 'fatigue', l: 'Fatigue générale', o: ['Aucune', 'Légère', 'Modérée', 'Forte', 'Extrême'] },
  { k: 'legs', l: 'Jambes', o: ['Légères', 'Correctes', 'Un peu lourdes', 'Lourdes', 'Très lourdes'] },
  { k: 'motivation', l: 'Motivation', o: ['Nulle', 'Faible', 'Moyenne', 'Bonne', 'Très forte'] },
  { k: 'stress', l: 'Stress', o: ['Aucun', 'Léger', 'Modéré', 'Élevé', 'Très élevé'] },
  { k: 'recovery', l: 'Sensation de récupération', o: ['Très mauvaise', 'Mauvaise', 'Moyenne', 'Bonne', 'Complète'] },
]
export function CheckinSheet({ value, onClose }: { value?: Checkin; onClose: () => void }) {
  const [c, setC] = useState<Partial<Checkin>>(value ?? {}), [sleep, setSleep] = useState(str(value?.sleepH)), [err, setErr] = useState('')
  const save = async () => {
    const sleepH = num(sleep)
    if (sleepH === undefined || sleepH > 24) return setErr('Indiquez vos heures de sommeil, par exemple 7,5.')
    if (c.pain === undefined || Q.some(q => c[q.k] === undefined)) return setErr('Répondez à toutes les questions pour adapter la séance.')
    await saveCheckin({ ...c, sleepH, date: today() } as Checkin); onClose()
  }
  return (
    <Sheet title="Forme du jour" onClose={onClose}>
      <div className="form">
        <Field label="Heures de sommeil"><input inputMode="decimal" value={sleep} placeholder="ex. 7,5" onChange={e => setSleep(e.target.value)} /></Field>
        {Q.map(q => <div key={q.k} className="scale"><Choice label={q.l} value={c[q.k]} onChange={v => setC({ ...c, [q.k]: v })} options={RPES.slice(0, 5)} />
          <small>{c[q.k] ? q.o[c[q.k]! - 1] : `1 : ${q.o[0].toLowerCase()}, 5 : ${q.o[4].toLowerCase()}`}</small></div>)}
        <div className="scale pain"><Choice label="Douleurs" value={c.pain} onChange={pain => setC({ ...c, pain })} options={[{ v: 0, l: '0' }, ...RPES]} /><small>0 : aucune, 10 : maximale</small></div>
        {!!c.pain && <Field label="Où avez-vous mal ?"><input value={c.painWhere ?? ''} onChange={e => setC({ ...c, painWhere: e.target.value })} /></Field>}
        <Err>{err}</Err>
        <button className="btn" onClick={save}>Adapter ma journée</button>
      </div>
    </Sheet>
  )
}

/* ---------- Séance prévue ---------- */
export function SessionForm({ value, date, onClose }: { value?: Session; date: string; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>(value?.kind ?? 'bikeEasy'), [day, setDay] = useState(value?.date ?? date)
  const [min, setMin] = useState(value ? String(value.duration) : ''), [title, setTitle] = useState(value?.title ?? ''), [notes, setNotes] = useState(value?.notes ?? ''), [err, setErr] = useState('')
  const save = async () => {
    const d = kind === 'rest' ? 0 : parseTime(min)
    if (!day) return setErr('Choisissez une date.')
    if (d === undefined || (kind !== 'rest' && (d < 5 || d > 600))) return setErr('Indiquez une durée entre 5 et 600 minutes.')
    if (!value && await db.sessions.where('date').equals(day).filter(s => s.kind === kind && s.duration === Math.round(d)).count()) return setErr('Cette séance existe déjà ce jour-là.')
    await saveSession({ ...(value ?? { id: uid(), status: 'planned', auto: false, edited: true }), kind, date: day, duration: Math.round(d), title: title.trim() || undefined, notes: notes.trim() || undefined })
    onClose()
  }
  return (
    <Sheet title={value ? 'Modifier la séance' : 'Ajouter une séance'} onClose={onClose}>
      <div className="form">
        <Field label="Type"><select value={kind} onChange={e => setKind(e.target.value as Kind)}>{Object.entries(KINDS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></Field>
        <div className="grid2"><Field label="Date"><input type="date" value={day} onChange={e => setDay(e.target.value)} /></Field>
          {kind !== 'rest' && <Field label="Durée (min)"><input inputMode="numeric" value={min} onChange={e => setMin(e.target.value)} /></Field>}</div>
        <Field label="Titre personnalisé (facultatif)"><input value={title} onChange={e => setTitle(e.target.value)} /></Field>
        <Field label="Notes ou contenu"><textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
        <Err>{err}</Err>
        <button className="btn" onClick={save}>Enregistrer</button>
        {value && <Confirm label="Supprimer la séance" ask="Supprimer cette séance du calendrier ?" onYes={async () => { await deleteSession(value); onClose() }} />}
      </div>
    </Sheet>
  )
}

/* ---------- Séance réalisée ---------- */
export function ActivityForm({ value, session, sport: sp, date, onClose }: { value?: Activity; session?: Session; sport?: Sport; date?: string; onClose: () => void }) {
  const [sport, setSport] = useState<Sport | undefined>(value?.sport ?? sp)
  const [f, setF] = useState({ date: value?.date ?? session?.date ?? date ?? today(), time: value ? hms(value.minutes) : '', km: str(value?.km), hr: str(value?.hr), hrMax: str(value?.hrMax), power: str(value?.power), cadence: str(value?.cadence), elevation: str(value?.elevation), notes: value?.notes ?? '' })
  const [rpe, setRpe] = useState(value?.rpe), [err, setErr] = useState(''), [dup, setDup] = useState(false)
  const m = parseTime(f.time), km = num(f.km)
  const inp = (k: keyof typeof f, label: string, hint?: string) => <Field label={label} hint={hint}><input inputMode={k === 'time' ? 'text' : 'decimal'} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></Field>
  const save = async () => {
    if (!sport) return setErr('Choisissez un sport.')
    if (!m || m > 1440) return setErr('Indiquez une durée valide, par exemple 45 ou 1:15:00.')
    if (!f.date || f.date > today()) return setErr('Une séance réalisée ne peut pas être dans le futur.')
    if ((['km', 'hr', 'hrMax', 'power', 'cadence', 'elevation'] as const).some(k => f[k].trim() && num(f[k]) === undefined)) return setErr('Un des champs numériques n’est pas lisible.')
    const a: Activity = {
      ...(value ?? { id: uid(), source: 'Saisie', sessionId: session?.id }), start: value?.date === f.date ? value.start : undefined, sport, date: f.date,
      minutes: value && hms(value.minutes) === f.time ? value.minutes : m, km: km || undefined, hr: num(f.hr), hrMax: num(f.hrMax), power: num(f.power), cadence: num(f.cadence), elevation: num(f.elevation), rpe, notes: f.notes.trim() || undefined,
    }
    if (await saveActivity(a, dup) === 'duplicate') { setDup(true); return setErr('Une séance identique existe déjà ce jour-là. Enregistrez de nouveau pour la garder quand même.') }
    onClose()
  }
  return (
    <Sheet title={value ? 'Séance réalisée' : 'Enregistrer une séance'} onClose={onClose}>
      <div className="form">
        <Choice label="Sport" value={sport} onChange={setSport} options={SPORTS} />
        <Field label="Date"><input type="date" max={today()} value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></Field>
        <div className="grid2">
          {inp('time', 'Durée', m ? dur(m) : 'min, h:mm ou h:mm:ss')}
          {inp('km', 'Distance (km)', m && km ? (sport === 'run' ? `${mmss(m / km)}/km` : `${str(Math.round(km / m * 600) / 10)} km/h`) : 'Allure calculée ici')}
          {inp('hr', 'FC moyenne (bpm)')}{inp('hrMax', 'FC max (bpm)')}{inp('power', 'Puissance (W)')}{inp('cadence', sport === 'run' ? 'Cadence (pas/min)' : 'Cadence (tr/min)')}{inp('elevation', 'Dénivelé + (m)')}
        </div>
        <div className="scale rpe"><Choice label="Effort ressenti (RPE)" value={rpe} onChange={setRpe} options={RPES} />
          <small>{rpe && m ? `Charge : ${Math.round(m * rpe)} (${Math.round(m)} min × ${rpe})` : 'Sans RPE, la charge ne peut pas être calculée.'}</small></div>
        <Field label="Notes"><textarea rows={2} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></Field>
        <Err>{err}</Err>
        <button className="btn" onClick={save}>{dup ? 'Enregistrer quand même' : 'Enregistrer'}</button>
        {value && <Confirm label="Supprimer" ask="Supprimer définitivement cette séance réalisée ?" onYes={async () => { await deleteActivity(value); onClose() }} />}
      </div>
    </Sheet>
  )
}
export const moveSession = (s: Session, n: number) => saveSession({ ...s, date: addDays(s.date, n) })
