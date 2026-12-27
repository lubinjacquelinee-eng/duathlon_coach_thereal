import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Activity, Checkin, Profile as P, Race, Session, Sport, Test } from './types'
import { DAYS, addDays, cap, diffDays, dur, fmt, mmss, monday, n1, today, weekday } from './dates'
import { KINDS, RPE_Z, TESTS, ZONE_NAMES, buildWorkout, computeZones, hrRange, isDuplicate, isMissed, load, loadRatio, paceRange, powerRange, readiness, recoveryAdvice, sumWeek, target, testValid, volumeBase, type Zones } from './engine'
import { autoBackup, db, ensurePlan, exportJson, importJson, rebuildWeek, refreshPlan, saveActivity, saveSession, undoAdapt, wipe } from './db'
import { parseFile } from './importers'
import { Bars, Card, Choice, Confirm, Empty, Icon, Profile, Ring, Sheet, sportClass } from './ui'
import { ActivityForm, CheckinSheet, Onboarding, RPES, RaceForm, SPORTS, SessionForm, TestForm, moveSession, testValue } from './forms'

interface All { profile?: P; sessions: Session[]; acts: Activity[]; checkins: Checkin[]; races: Race[]; tests: Test[]; meta: { key: string; value: any }[] }
type Open = { t: 'checkin' } | { t: 'session'; id: string } | { t: 'edit'; s?: Session; date: string } | { t: 'log'; a?: Activity; s?: Session; sport?: Sport; date?: string } | { t: 'race' } | { t: 'test' } | { t: 'profile' }
type Ctx = All & { open: (o: Open) => void; zones: Zones; now: string }
const TABS = [['home', 'Accueil'], ['cal', 'Calendrier'], ['chart', 'Analyse'], ['device', 'Appareils'], ['user', 'Profil']] as const
const title = (s: Session) => s.title ?? KINDS[s.kind].label
const sportName = (s: Sport) => SPORTS.find(x => x.v === s)!.l
const actClass = (a: Activity) => a.sport === 'strength' ? 'other' : a.sport
const inWeek = (d: string, m: string) => d >= m && d <= addDays(m, 6)
const pace = (a: Activity) => a.km ? a.sport === 'run' ? `${mmss(a.minutes / a.km)}/km` : `${n1(a.km / a.minutes * 60)} km/h` : ''
const facts = (a: Activity) => [dur(a.minutes), a.km && `${n1(a.km, 2)} km`, pace(a), a.hr && `${a.hr} bpm`, a.power && `${a.power} W`, a.elevation && `${a.elevation} m D+`].filter(Boolean).join(' · ')

export default function App() {
  const all = useLiveQuery(async (): Promise<All> => ({
    profile: await db.profile.get('me'), sessions: await db.sessions.orderBy('date').toArray(), acts: await db.activities.orderBy('date').toArray(),
    checkins: await db.checkins.toArray(), races: await db.races.orderBy('date').toArray(), tests: await db.tests.orderBy('date').toArray(), meta: await db.meta.toArray(),
  }))
  const [tab, setTab] = useState<string>('home'), [open, setOpen] = useState<Open>(), [now, setNow] = useState(today()), [fatal, setFatal] = useState('')
  const ready = !!all?.profile
  useEffect(() => {
    db.open().catch(e => setFatal(e.message))
    const tick = () => setNow(today())
    document.addEventListener('visibilitychange', tick); const id = setInterval(tick, 60000)
    return () => { document.removeEventListener('visibilitychange', tick); clearInterval(id) }
  }, [])
  useEffect(() => { if (ready) ensurePlan().then(autoBackup).catch(e => setFatal(e.message)) }, [ready, now])
  const zones = useMemo(() => computeZones(all?.tests ?? [], now), [all?.tests, now])
  if (fatal) return <main className="page"><Card title="Stockage indisponible"><p>L’application ne peut pas lire ses données ({fatal}). Quittez la navigation privée ou libérez de l’espace, puis rechargez.</p></Card></main>
  if (!all) return <main className="page"><p className="muted" role="status">Chargement…</p></main>
  if (!all.profile) return <main className="page"><Onboarding onDone={() => setTab('home')} /><Restore /></main>
  const c: Ctx = { ...all, open: setOpen, zones, now }
  const close = () => setOpen(undefined)
  const sel = open?.t === 'session' ? all.sessions.find(s => s.id === open.id) : undefined
  return (
    <>
      <main className="page fade" key={tab}>
        {tab === 'home' && <Home c={c} />}{tab === 'cal' && <Calendar c={c} />}{tab === 'chart' && <Analysis c={c} />}{tab === 'device' && <Devices c={c} />}{tab === 'user' && <Me c={c} />}
      </main>
      <nav aria-label="Navigation principale">{TABS.map(([k, l]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => { setTab(k); window.scrollTo(0, 0) }}><Icon n={k} /><span>{l}</span></button>)}</nav>
      {open?.t === 'checkin' && <CheckinSheet value={all.checkins.find(x => x.date === now)} onClose={close} />}
      {sel && <SessionSheet s={sel} c={c} onClose={close} />}
      {open?.t === 'edit' && <SessionForm value={open.s} date={open.date} onClose={close} />}
      {open?.t === 'log' && <ActivityForm value={open.a} session={open.s} sport={open.sport} date={open.date} onClose={close} />}
      {open?.t === 'race' && <Sheet title="Ajouter une compétition" onClose={close}><RaceForm onSave={async r => { await db.races.put(r); await refreshPlan(); close() }} /></Sheet>}
      {open?.t === 'test' && <Sheet title="Ajouter un test" onClose={close}><TestForm onDone={close} /></Sheet>}
      {open?.t === 'profile' && <Sheet title="Modifier le profil" onClose={close}><Onboarding profile={all.profile} onDone={close} /></Sheet>}
    </>
  )
}

/* ---------- Séance ---------- */
function Reasons({ s }: { s: Session }) {
  if (!s.reasons?.length) return null
  return <div className="adapted"><b>Séance adaptée</b>{s.reasons.map(r => <p key={r}>{r}</p>)}{s.original && <small>Prévu au départ : {KINDS[s.original.kind].label}, {dur(s.original.duration)}</small>}</div>
}
function LogButtons({ s, c }: { s: Session; c: Ctx }) {
  if (s.kind === 'rest' || s.date > c.now) return null
  const sp = KINDS[s.kind].sport, done = c.acts.filter(a => a.sessionId === s.id).map(a => a.sport)
  if (sp === 'brick') return <>{(['bike', 'run'] as const).filter(x => !done.includes(x)).map(x => <button key={x} className="btn" onClick={() => c.open({ t: 'log', s, sport: x })}>Saisir {x === 'bike' ? 'le vélo' : 'la course'}</button>)}</>
  return s.status === 'done' ? null : <button className="btn" onClick={() => c.open({ t: 'log', s, sport: s.kind === 'custom' ? undefined : sp })}>Enregistrer</button>
}
const span = (m: number) => m < 1 ? `${Math.round(m * 60)} s` : `${m} min`
function SessionSheet({ s, c, onClose }: { s: Session; c: Ctx; onClose: () => void }) {
  const steps = buildWorkout(s.kind, s.duration, s.notes), k = KINDS[s.kind]
  const tested = steps.some(x => x.sport === 'run' ? c.zones.runSpeed || c.zones.hrRun : c.zones.ftp || c.zones.hrBike)
  return (
    <Sheet title={title(s)} onClose={onClose}>
      <p className="muted">{cap(fmt(s.date))}{s.duration > 0 && ` · ${dur(s.duration)} · RPE visé ${k.rpe}`}{s.status === 'done' && ' · Réalisée'}</p>
      <Reasons s={s} />
      <Profile steps={steps} h={88} />
      <ol className="steps">{steps.map((x, i) => (
        <li key={i} className={x.sport === 'bike' || x.sport === 'run' ? x.sport : 'other'}>
          <div><small>{x.phase}</small><b>{x.reps ? `${x.reps} × ${span(x.on!)}` : dur(x.min)}</b></div>
          <p>{x.text}</p><small>{target(x.zone, x.sport, c.zones, x.text === 'Marche active')}</small>
          {x.reps && <small>Récupération : {span(x.off!)}, {x.offText}</small>}
        </li>))}</ol>
      {steps.length > 0 && !tested && k.sport !== 'other' && k.sport !== 'strength' && <p className="note">Aucun test valide pour ce sport : la séance se fait à la sensation (RPE).</p>}
      <dl className="why"><dt>Objectif</dt><dd>{k.goal}</dd><dt>Bénéfice physiologique</dt><dd>{k.benefit}</dd>{s.kind !== 'rest' && <><dt>Récupération</dt><dd>{recoveryAdvice(s.kind)}</dd></>}{s.notes && s.kind !== 'custom' && <><dt>Notes</dt><dd>{s.notes}</dd></>}</dl>
      {isMissed(s, c.now) && <p className="note">Séance non réalisée. Elle n’est pas reportée : poursuivez simplement le plan.</p>}
      <div className="row wrap">
        <LogButtons s={s} c={c} />
        <button className="btn ghost" onClick={() => c.open({ t: 'edit', s, date: s.date })}>Modifier</button>
        {s.original && <button className="btn ghost" onClick={() => undoAdapt(s)}>Rétablir la séance prévue</button>}
      </div>
      {s.status === 'planned' && <div className="row"><button className="btn ghost" onClick={() => moveSession(s, -1)}>Un jour plus tôt</button><button className="btn ghost" onClick={() => moveSession(s, 1)}>Un jour plus tard</button></div>}
    </Sheet>
  )
}
function SessionRow({ s, c }: { s: Session; c: Ctx }) {
  return (
    <div draggable onDragStart={e => e.dataTransfer.setData('text/plain', s.id)}><button className={`item ${sportClass(s.kind)}`} onClick={() => c.open({ t: 'session', id: s.id })}>
      <i /><span><b>{title(s)}</b><small>{s.kind === 'rest' ? 'Récupération' : dur(s.duration)}{s.reasons?.length ? ' · adaptée' : ''}{isMissed(s, c.now) ? ' · non réalisée' : ''}</small></span>{s.status === 'done' && <Icon n="check" s={18} />}
    </button></div>
  )
}
const ActRow = ({ a, c }: { a: Activity; c: Ctx }) => (
  <button className={`item done ${actClass(a)}`} onClick={() => c.open({ t: 'log', a })}>
    <i /><span><b>{sportName(a.sport)}, réalisé</b><small>{facts(a)}</small></span><em>{load(a) ?? 'RPE ?'}</em>
  </button>
)

/* ---------- Accueil ---------- */
function Home({ c }: { c: Ctx }) {
  const mon = monday(c.now), ck = c.checkins.find(x => x.date === c.now), score = ck && readiness(ck)
  const todays = c.sessions.filter(s => s.date === c.now), race = c.races.find(r => r.date >= c.now), raceToday = c.races.filter(r => r.date === c.now)
  const w = sumWeek(c.acts, mon), ratio = loadRatio(c.acts, c.now), left = race ? diffDays(c.now, race.date) : 0
  const plan = c.sessions.filter(s => inWeek(s.date, mon)), meta = c.meta.find(m => m.key === `week:${mon}`)?.value
  const planned = (sp: Sport) => plan.reduce((t, s) => t + buildWorkout(s.kind, s.duration).reduce((a, x) => a + (x.sport === sp ? x.min : 0), 0), 0)
  return (
    <>
      <header className="top"><h1>{cap(fmt(c.now))}</h1>{meta?.phase && <p>{meta.phase}{meta.deload ? ', semaine allégée' : ''}</p>}</header>
      <div className="cols">
        <Card className="form-card">
          <Ring value={score} />
          <div><h2>Récupération estimée</h2>
            <p className="muted">{!ck || score === undefined ? 'Questionnaire du jour non rempli.' : ck.pain >= 4 ? 'Douleur signalée, priorité à la prudence.' : score >= 70 ? 'Bonne disposition.' : score >= 55 ? 'Forme moyenne, charge un peu réduite.' : score >= 35 ? 'Fatigue nette, priorité au facile.' : 'Très fatigué, récupération conseillée.'}</p>
            {ck && <small>Indice tiré de vos réponses, pas une mesure médicale.</small>}
            <button className={`btn ${ck ? 'ghost' : ''}`} onClick={() => c.open({ t: 'checkin' })}>{ck ? 'Modifier mes réponses' : 'Évaluer ma forme'}</button></div>
        </Card>
        <div className="stack">
          {raceToday.map(r => <Card key={r.id} title={r.name}><p>Jour de course{r.format && ` · ${r.format}`}. Échauffez-vous 15 minutes et partez prudemment.</p></Card>)}
          {todays.map(s => (
            <Card key={s.id} title={title(s)} aside={<span className="tag">{s.status === 'done' ? 'Réalisée' : 'Aujourd’hui'}</span>}>
              {s.duration > 0 && <p className="big">{dur(s.duration)}<small>RPE visé {KINDS[s.kind].rpe}</small></p>}
              <Profile steps={buildWorkout(s.kind, s.duration)} />
              <Reasons s={s} /><p className="muted">{KINDS[s.kind].goal}</p>
              <div className="row wrap"><LogButtons s={s} c={c} /><button className="btn ghost" onClick={() => c.open({ t: 'session', id: s.id })}>Voir le détail</button></div>
            </Card>))}
          {!todays.length && !raceToday.length && <Card title="Séance du jour"><Empty>Aucune séance prévue aujourd’hui. Profitez-en pour récupérer.</Empty><button className="btn ghost" onClick={() => c.open({ t: 'edit', date: c.now })}>Ajouter une séance</button></Card>}
        </div>
        <Card title="Semaine" aside={<span className="tag">{plan.filter(s => s.status === 'done').length} / {plan.filter(s => s.kind !== 'rest').length} séances</span>}>
          <div className="strip">{DAYS.map((d, i) => {
            const day = addDays(mon, i), ss = c.sessions.filter(s => s.date === day), as = c.acts.filter(a => a.date === day), h = (m: number) => ({ height: Math.min(46, 6 + m / 3.5) })
            return <button key={d} className={day === c.now ? 'now' : ''} aria-label={`${cap(fmt(day))} : ${ss.length} prévue(s), ${as.length} réalisée(s)`} onClick={() => c.open(ss[0] ? { t: 'session', id: ss[0].id } : as[0] ? { t: 'log', a: as[0] } : { t: 'edit', date: day })}>
              <span>{d.charAt(0)}</span><div>{ss.map(s => <i key={s.id} className={`${sportClass(s.kind)} ${s.status}`} style={h(s.duration)} />)}{!ss.length && as.map(a => <i key={a.id} className={actClass(a)} style={h(a.minutes)} />)}</div><b>{Number(day.slice(8))}</b></button>
          })}</div>
          <div className="vols">{([['bike', w.bike, w.bikeKm], ['run', w.run, w.runKm]] as const).map(([k, m, km]) => { const pl = planned(k); return (
            <div key={k}><p><span>{sportName(k)}</span><b>{dur(m)}</b></p><div className="track"><i className={k} style={{ width: `${pl ? Math.min(100, m / pl * 100) : m ? 100 : 0}%` }} /></div><small>{km ? `${n1(km)} km · ` : ''}{pl ? `${dur(pl)} prévues` : 'rien de prévu'}</small></div>) })}</div>
        </Card>
        <Card title="Charge de la semaine">
          {w.count ? <p className="big">{w.load}<small>minutes × RPE</small></p> : <Empty>Aucune séance enregistrée cette semaine.</Empty>}
          {w.missing > 0 && <p className="note">{w.missing} séance(s) sans RPE, non comptée(s). Ouvrez-les pour compléter.</p>}
          <p className="muted">{ratio ? `7 derniers jours : ${ratio.acute}, soit ${n1(ratio.ratio, 2)} fois votre moyenne hebdomadaire sur 28 jours.${ratio.ratio > 1.5 ? ' Hausse rapide : gardez les prochains jours faciles.' : ''}` : 'La comparaison à votre moyenne apparaîtra après 28 jours d’historique.'}</p>
          <button className="btn ghost" onClick={() => c.open({ t: 'log' })}>Enregistrer une séance</button>
        </Card>
        <Card title="Prochaine compétition">
          {race ? <><p className="big">{left || 'Aujourd’hui'}{left > 0 && <small>jour{left > 1 ? 's' : ''}</small>}</p><p><b>{race.name}</b></p><p className="muted">{cap(fmt(race.date))}{race.format && ` · ${race.format}`}</p></>
            : <><Empty>Aucune compétition programmée.</Empty><button className="btn ghost" onClick={() => c.open({ t: 'race' })}>Ajouter une compétition</button></>}
        </Card>
      </div>
    </>
  )
}

/* ---------- Calendrier ---------- */
function DayItems({ day, c, empty }: { day: string; c: Ctx; empty?: boolean }) {
  const r = c.races.filter(x => x.date === day), s = c.sessions.filter(x => x.date === day), a = c.acts.filter(x => x.date === day)
  return <>{r.map(x => <div key={x.id} className="item race"><i /><span><b>{x.name}</b><small>Compétition{x.format && ` · ${x.format}`}</small></span></div>)}{s.map(x => <SessionRow key={x.id} s={x} c={c} />)}{a.map(x => <ActRow key={x.id} a={x} c={c} />)}{empty && !r.length && !s.length && !a.length && <Empty>Rien de prévu ce jour.</Empty>}</>
}
function Calendar({ c }: { c: Ctx }) {
  const [view, setView] = useState<'jour' | 'semaine' | 'mois'>('semaine'), [d, setD] = useState(c.now)
  const go = (n: number) => {
    if (view !== 'mois') return setD(addDays(d, n * (view === 'jour' ? 1 : 7)))
    const [y, m] = d.split('-').map(Number), t = y * 12 + m - 1 + n
    setD(`${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}-01`)
  }
  const drop = (day: string) => ({
    onDragOver: (e: React.DragEvent) => e.preventDefault(),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); const s = c.sessions.find(x => x.id === e.dataTransfer.getData('text/plain')); if (s && s.date !== day) void saveSession({ ...s, date: day }) },
  })
  const mon = monday(d), first = d.slice(0, 8) + '01', grid = monday(first), short = { day: 'numeric', month: 'short' } as const
  const cells = Math.ceil((weekday(first) + new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0).getDate()) / 7) * 7
  const label = view === 'jour' ? cap(fmt(d)) : view === 'mois' ? cap(fmt(d, { month: 'long', year: 'numeric' })) : `${fmt(mon, short)} au ${fmt(addDays(mon, 6), short)}`
  return (
    <>
      <header className="top split"><h1>Calendrier</h1><button className="btn" onClick={() => c.open({ t: 'edit', date: view === 'jour' ? d : c.now })}><Icon n="plus" s={18} />Séance</button></header>
      <div className="seg" role="group" aria-label="Affichage">{(['jour', 'semaine', 'mois'] as const).map(v => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{cap(v)}</button>)}</div>
      <div className="pager"><button className="icon" aria-label="Précédent" onClick={() => go(-1)}><Icon n="left" /></button><button className="now-btn" onClick={() => setD(c.now)} title="Revenir à aujourd’hui">{label}</button><button className="icon" aria-label="Suivant" onClick={() => go(1)}><Icon n="right" /></button></div>
      {view === 'jour' && <Card><DayItems day={d} c={c} empty />{d <= c.now && <button className="btn ghost" onClick={() => c.open({ t: 'log', date: d })}>Enregistrer une séance réalisée</button>}</Card>}
      {view === 'semaine' && <>
        <div className="week">{DAYS.map((n, i) => { const day = addDays(mon, i); return (
          <div key={day} className={`day ${day === c.now ? 'now' : ''}`} {...drop(day)}>
            <div className="date"><span>{n}</span><b>{Number(day.slice(8))}</b></div><div className="items"><DayItems day={day} c={c} /></div>
            <button className="icon" aria-label={`Ajouter une séance le ${fmt(day)}`} onClick={() => c.open({ t: 'edit', date: day })}><Icon n="plus" s={18} /></button>
          </div>) })}</div>
        {addDays(mon, 6) >= c.now && <Confirm label="Recalculer cette semaine" ask="Les séances automatiques à venir, non modifiées, seront remplacées. Vos séances ajoutées ou modifiées restent." onYes={() => rebuildWeek(mon)} />}
        <p className="muted small">Le plan couvre la semaine en cours et la suivante, puis s’ajuste à ce que vous avez vraiment fait. Sur ordinateur, glissez une séance pour la déplacer.</p>
      </>}
      {view === 'mois' && <div className="month">{DAYS.map(n => <span key={n}>{n.charAt(0)}</span>)}{Array.from({ length: cells }, (_, i) => {
        const day = addDays(grid, i), s = c.sessions.filter(x => x.date === day), a = c.acts.filter(x => x.date === day && !x.sessionId), r = c.races.some(x => x.date === day)
        return <button key={day} className={`${day.slice(0, 7) !== d.slice(0, 7) ? 'out' : ''} ${day === c.now ? 'now' : ''} ${r ? 'race' : ''}`} aria-label={`${fmt(day)}, ${s.length + a.length} séance(s)${r ? ', compétition' : ''}`} onClick={() => { setD(day); setView('jour') }} {...drop(day)}><b>{Number(day.slice(8))}</b><div>{s.map(x => <i key={x.id} className={`${sportClass(x.kind)} ${x.status}`} />)}{a.map(x => <i key={x.id} className={actClass(x)} />)}</div></button>
      })}</div>}
    </>
  )
}

/* ---------- Analyse ---------- */
function Analysis({ c }: { c: Ctx }) {
  const [n, setN] = useState(8), [unit, setUnit] = useState<'min' | 'km'>('min')
  const weeks = Array.from({ length: n }, (_, i) => sumWeek(c.acts, addDays(monday(c.now), -7 * (n - 1 - i))))
  const missing = weeks.reduce((s, w) => s + w.missing, 0)
  const bars = (parts: (w: typeof weeks[0]) => { v: number; c: string }[]) => weeks.map((w, i) => ({
    label: n > 8 && i % 2 === 0 ? '' : `${Number(w.monday.slice(8))}/${Number(w.monday.slice(5, 7))}`, title: `semaine du ${fmt(w.monday, { day: 'numeric', month: 'long' })}`, parts: parts(w),
  }))
  return (
    <>
      <header className="top split"><h1>Analyse</h1><button className="btn" onClick={() => c.open({ t: 'log' })}><Icon n="plus" s={18} />Séance</button></header>
      {!c.acts.length ? <Card title="Pas encore de données"><Empty>Les graphiques apparaîtront après votre première séance enregistrée ou importée.</Empty></Card> : <>
        <div className="seg" role="group" aria-label="Période">{[8, 16].map(v => <button key={v} aria-pressed={n === v} onClick={() => setN(v)}>{v} semaines</button>)}</div>
        <div className="cols">
          <Card title="Volume" aside={<button className="link" onClick={() => setUnit(unit === 'min' ? 'km' : 'min')}>Voir en {unit === 'min' ? 'km' : 'heures'}</button>}>
            <Bars key={n + unit} name="Volume hebdomadaire" unit={v => unit === 'min' ? dur(v) : `${n1(v)} km`} data={bars(w => unit === 'min' ? [{ v: w.bike, c: 'f-bike' }, { v: w.run, c: 'f-run' }, { v: w.other, c: 'f-other' }] : [{ v: w.bikeKm, c: 'f-bike' }, { v: w.runKm, c: 'f-run' }])} />
            <p className="legend"><span className="bike">Vélo</span><span className="run">Course</span>{unit === 'min' && <span>Autre</span>}</p>
          </Card>
          <Card title="Charge">
            <Bars key={n} name="Charge hebdomadaire" unit={String} data={bars(w => [{ v: w.load, c: 'f-bike' }])} />
            <p className="muted small">Charge = minutes × RPE.{missing > 0 && ` ${missing} séance(s) sans RPE non comptée(s).`}</p>
          </Card>
        </div>
        <Card title="Séances réalisées">{[...c.acts].reverse().slice(0, 30).map(a => <div key={a.id} className="dated"><small>{fmt(a.date, { day: 'numeric', month: 'short' })}</small><ActRow a={a} c={c} /></div>)}{c.acts.length > 30 && <p className="muted small">Les 30 plus récentes. Les autres sont dans le calendrier.</p>}</Card>
      </>}
    </>
  )
}

/* ---------- Appareils ---------- */
function Devices({ c }: { c: Ctx }) {
  const [list, setList] = useState<(Activity & { file: string })[]>([]), [msg, setMsg] = useState<string[]>([]), [busy, setBusy] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const read = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true); const out: typeof list = [], err: string[] = []
    for (const f of Array.from(files)) try {
      for (const a of await parseFile(f)) if ([...list, ...out].some(x => isDuplicate(x, a))) err.push(`${f.name} : déjà dans la liste.`); else out.push({ ...a, file: f.name })
    } catch (e) { err.push(`${f.name} : ${e instanceof Error ? e.message : String(e)}.`) }
    setList([...list, ...out]); setMsg(err); setBusy(false); if (ref.current) ref.current.value = ''
  }
  const upd = (id: string, x: Partial<Activity>) => setList(list.map(a => a.id === id ? { ...a, ...x } : a))
  const save = async () => {
    setBusy(true); const n = { added: 0, merged: 0, duplicate: 0 }
    try { for (const { file: _f, ...a } of list) n[await saveActivity(a)]++; setList([]); setMsg([`${n.added} ajoutée(s), ${n.merged} complétée(s) car déjà présente(s), ${n.duplicate} doublon(s) ignoré(s).`]) } catch (e) { setMsg([`Enregistrement impossible : ${(e as Error).message}`]) }
    setBusy(false)
  }
  return (
    <>
      <header className="top"><h1>Mes appareils</h1><p>Aucun compte n’est connecté. Vous exportez un fichier depuis votre appareil, puis vous l’importez ici.</p></header>
      <Card title="Importer des séances">
        <input ref={ref} id="files" className="hidden" type="file" multiple onChange={e => read(e.target.files)} />
        <label htmlFor="files" className={`btn ${busy ? 'off' : ''}`}>{busy ? 'Lecture…' : 'Choisir des fichiers FIT, TCX ou GPX'}</label>
        <div role="status">{msg.map(m => <p key={m} className="note">{m}</p>)}</div>
        {list.map(a => <div key={a.id} className="review">
          <p><b>{cap(fmt(a.date))}</b> · {facts(a)}</p><small>{a.file}</small>
          {c.acts.some(x => isDuplicate(x, a)) && <p className="note">Déjà présente : seules les informations manquantes seront ajoutées.</p>}
          <Choice label="Sport" value={a.sport} onChange={sport => upd(a.id, { sport })} options={SPORTS} />
          <div className="scale rpe"><Choice label="Effort ressenti (RPE)" value={a.rpe} onChange={rpe => upd(a.id, { rpe })} options={RPES} /></div>
          <button className="link" onClick={() => setList(list.filter(x => x.id !== a.id))}>Retirer</button>
        </div>)}
        {list.length > 0 && <button className="btn" disabled={busy} onClick={save}>Enregistrer {list.length} séance(s)</button>}
      </Card>
      <div className="cols">
        <Card title="Depuis COROS"><ol className="guide"><li>Ouvrez l’application COROS et synchronisez la montre.</li><li>Ouvrez l’activité voulue.</li><li>Cherchez le menu ou l’icône de partage de l’activité.</li><li>Choisissez l’export des données, puis le format FIT.</li><li>Enregistrez le fichier sur le téléphone, puis importez-le ici.</li></ol></Card>
        <Card title="Depuis iGPSPORT"><ol className="guide"><li>Ouvrez l’application iGPSPORT et synchronisez le compteur.</li><li>Ouvrez l’activité, puis le menu de partage ou d’export.</li><li>Choisissez le fichier FIT et enregistrez-le.</li><li>Autre méthode, si votre modèle le permet : branchez le compteur en USB et copiez les fichiers .fit du dossier des activités.</li></ol></Card>
      </div>
      <p className="muted small">Les intitulés peuvent varier selon la version de l’application. Le FIT contient le plus de données ; le GPX n’indique pas toujours le sport.</p>
    </>
  )
}

/* ---------- Profil ---------- */
function Restore() {
  const [mode, setMode] = useState(false), [msg, setMsg] = useState('')
  return <div className="restore"><input id="json" className="hidden" type="file" onChange={async e => {
    const f = e.target.files?.[0]; if (!f) return
    try { const t = await f.text(); e.target.value = ''; const r = await importJson(t, mode); await ensurePlan(); setMsg(`${r.added} élément(s) importé(s), ${r.skipped} déjà présent(s).`) } catch (x) { setMsg((x as Error).message) }
  }} /><label htmlFor="json" className="btn ghost">Importer une sauvegarde JSON</label>
    <label className="inline"><input type="checkbox" checked={mode} onChange={e => setMode(e.target.checked)} />Remplacer toutes les données actuelles au lieu de fusionner</label>{msg && <p className="note" role="status">{msg}</p>}</div>
}
function Me({ c }: { c: Ctx }) {
  const p = c.profile!, z = c.zones, backups = useLiveQuery(() => db.backups.orderBy('id').reverse().toArray()) ?? []
  const [msg, setMsg] = useState(''), base = volumeBase(p, c.acts, monday(c.now)), long = { day: 'numeric', month: 'long', year: 'numeric' } as const
  const download = async () => {
    const u = URL.createObjectURL(new Blob([await exportJson()], { type: 'application/json' })), a = document.createElement('a')
    a.href = u; a.download = `duathlon-coach-${c.now}.json`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000)
  }
  const table = (name: string, rows: (false | ((i: number) => string))[]) => <div className="zones"><h3>{name}</h3>{ZONE_NAMES.map((n, i) => <div key={n}><b>Z{i + 1}</b><span>{n}<small>{RPE_Z[i]}</small></span><em>{rows.map((r, k) => r && <span key={k}>{r(i + 1)}</span>)}</em></div>)}</div>
  return (
    <>
      <header className="top split"><h1>Profil</h1><button className="btn ghost" onClick={() => c.open({ t: 'profile' })}>Modifier</button></header>
      <Card><dl className="facts"><div><dt>Âge</dt><dd>{p.age} ans</dd></div><div><dt>Taille</dt><dd>{p.height} cm</dd></div><div><dt>Poids</dt><dd>{n1(p.weight)} kg</dd></div><div><dt>Objectif</dt><dd>{{ reprise: 'Reprise', finir: 'Finir', performance: 'Chrono' }[p.goal]}</dd></div></dl>
        {p.goalText && <p>{p.goalText}</p>}
        <p className="muted">Base du plan : {dur(base.run)} de course et {dur(base.bike)} de vélo par semaine ({base.source}). Le plan augmente d’environ 8 % par semaine, avec une semaine allégée sur quatre.</p>
        {p.old10k && <p className="muted">Ancien 10 km : {p.old10k}, non utilisé dans les calculs.</p>}{p.injuries && <p className="muted">Blessures : {p.injuries}</p>}</Card>
      <Card title="Tests et zones" aside={<button className="link" onClick={() => c.open({ t: 'test' })}>Ajouter un test</button>}>
        {!z.runSpeed && !z.ftp && !z.hrRun && !z.hrBike && <Empty>Aucun test valide. Les séances sont affichées à la sensation (RPE), sans allure ni puissance.</Empty>}
        {c.tests.map(t => <div className="line" key={t.id}><div><b>{TESTS[t.type].label} : {testValue(t)}</b><small>{fmt(t.date, long)}{!testValid(t, c.now) && ' · expiré, non utilisé'}</small></div><button className="icon" aria-label={`Supprimer le test ${TESTS[t.type].label}`} onClick={() => db.tests.delete(t.id)}><Icon n="close" s={18} /></button></div>)}
        {(z.runSpeed || z.hrRun) && table('Course', [!!z.runSpeed && (i => paceRange(i, z.runSpeed!)), !!z.hrRun && (i => hrRange(i, z.hrRun!, 'run'))])}
        {(z.ftp || z.hrBike) && table('Vélo', [!!z.ftp && (i => powerRange(i, z.ftp!)), !!z.hrBike && (i => hrRange(i, z.hrBike!, 'bike'))])}
        {(z.runSpeed || z.ftp) && <p className="muted small">Estimations issues de votre test le plus récent. Les sensations restent prioritaires.</p>}
      </Card>
      <Card title="Compétitions" aside={<button className="link" onClick={() => c.open({ t: 'race' })}>Ajouter</button>}>
        {!c.races.length && <Empty>Aucune compétition enregistrée.</Empty>}
        {c.races.map(r => <div className="line" key={r.id}><div><b>{r.name}</b><small>{fmt(r.date, long)}{r.format && ` · ${r.format}`} · {r.priority === 'A' ? 'objectif principal' : 'préparation'}</small></div><button className="icon" aria-label={`Supprimer ${r.name}`} onClick={async () => { await db.races.delete(r.id); await refreshPlan() }}><Icon n="close" s={18} /></button></div>)}
      </Card>
      <Card title="Données">
        <p className="muted">Chaque saisie est enregistrée immédiatement sur cet appareil. Exportez un fichier pour changer de téléphone ou vous protéger d’un effacement du navigateur.</p>
        <button className="btn" onClick={download}>Exporter en JSON</button><Restore />
        {backups.length > 0 && <><h3>Copies automatiques</h3>{backups.map(b => <div className="line" key={b.id}><b>{cap(fmt(b.date))}</b><Confirm className="link" label="Restaurer" ask="Remplacer toutes les données actuelles par cette copie ?" onYes={async () => { try { await importJson(b.json, true); await ensurePlan(); setMsg('Copie restaurée.') } catch (e) { setMsg((e as Error).message) } }} /></div>)}</>}
        {msg && <p className="note" role="status">{msg}</p>}
        <Confirm label="Effacer toutes les données" ask="Tout effacer sur cet appareil, copies automatiques comprises ? Action définitive." onYes={wipe} />
      </Card>
      <p className="muted small">Conseils d’entraînement généraux, sans valeur médicale. En cas de douleur thoracique, malaise ou douleur persistante, arrêtez et consultez.</p>
    </>
  )
}
