import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Kind, Step } from './types'
import { KINDS } from './engine'

const PATHS: Record<string, string> = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  chart: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  device: 'M8 7h8a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM9 7l1-4h4l1 4M9 17l1 4h4l1-4M12 10v3l2 1',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6 8-6s8 2 8 6',
  plus: 'M12 5v14M5 12h14', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12l5 5 9-10',
}
export const Icon = ({ n, s = 22 }: { n: string; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>
)
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onCancel={e => { e.preventDefault(); onClose() }}>
      <header><h2>{title}</h2><button className="icon" onClick={onClose} aria-label="Fermer"><Icon n="close" /></button></header>
      <div className="sheet-body">{children}</div>
    </dialog>
  )
}
export const Field = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) => (
  <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
)
export const Card = ({ title, aside, children, className = '' }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`card ${className}`}>{title && <div className="card-head"><h2>{title}</h2>{aside}</div>}{children}</section>
)
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>
export function Confirm({ label, ask, onYes, className = 'btn ghost' }: { label: string; ask: string; onYes: () => void; className?: string }) {
  const [on, set] = useState(false)
  return on ? <div className="confirm" role="alert"><p>{ask}</p><div className="row"><button className="btn danger" onClick={() => { set(false); onYes() }}>Confirmer</button><button className="btn ghost" onClick={() => set(false)}>Annuler</button></div></div>
    : <button className={className} onClick={() => set(true)}>{label}</button>
}
export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T | undefined; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return (
    <fieldset className="choice"><legend>{label}</legend><div>
      {options.map(o => <button type="button" key={o.v} aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.l}</button>)}
    </div></fieldset>
  )
}
export const sportClass = (k: Kind) => ({ run: 'run', bike: 'bike', brick: 'brick', strength: 'other', other: 'other' })[KINDS[k].sport]

/** Profil d'intensité : largeur = durée, hauteur = zone, couleur = sport. */
export function Profile({ steps, h = 72 }: { steps: Step[]; h?: number }) {
  const bars: { m: number; z: number; s: string }[] = []
  for (const s of steps) {
    if (s.reps && s.on && s.off) for (let i = 0; i < s.reps; i++) bars.push({ m: s.on, z: s.zone, s: s.sport }, { m: s.off, z: s.offZone ?? 1, s: s.sport })
    else bars.push({ m: s.min, z: s.zone, s: s.sport })
  }
  const total = bars.reduce((t, b) => t + b.m, 0)
  if (!total) return null
  let x = 0
  const gap = bars.length > 24 ? 0.3 : 0.8
  return (
    <svg className="profile" viewBox={`0 0 300 ${h}`} preserveAspectRatio="none" style={{ height: h }} role="img" aria-label="Profil d’intensité de la séance">
      {bars.map((b, i) => {
        const w = b.m / total * 300, bh = h * (0.16 + b.z * 0.165)
        const r = <rect key={i} x={x} y={h - bh} width={Math.max(0.6, w - gap)} height={bh} className={b.s === 'bike' ? 'f-bike' : b.s === 'run' ? 'f-run' : 'f-other'} opacity={b.z === 1 ? 0.4 : b.z === 2 ? 0.7 : 1} />
        x += w
        return r
      })}
    </svg>
  )
}
export function Ring({ value }: { value?: number }) {
  const r = 46, c = 2 * Math.PI * r
  return (
    <svg className="ring" viewBox="0 0 110 110" role="img" aria-label={value === undefined ? 'Forme non évaluée' : `Forme du jour ${value} sur 100`}>
      <circle cx="55" cy="55" r={r} className="ring-bg" />
      {value !== undefined && <circle cx="55" cy="55" r={r} className="ring-fg" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} transform="rotate(-90 55 55)" />}
      <text x="55" y="65" textAnchor="middle">{value ?? '–'}</text>
    </svg>
  )
}
export interface Bar { label: string; title: string; parts: { v: number; c: string }[] }
export function Bars({ data, unit, name }: { data: Bar[]; unit: (n: number) => string; name: string }) {
  const [sel, setSel] = useState(data.length - 1)
  const sum = (d: Bar) => d.parts.reduce((t, p) => t + p.v, 0)
  const W = 320, H = 150, B = 22, max = Math.max(1, ...data.map(sum)), step = W / data.length, s = data[Math.min(sel, data.length - 1)]
  return (
    <figure className="bars">
      <figcaption aria-live="polite"><b>{unit(sum(s))}</b> {s.title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H + B}`} role="group" aria-label={name}>
        {[0, 0.5, 1].map(f => <line key={f} x1="0" x2={W} y1={H - f * (H - 8)} y2={H - f * (H - 8)} className="grid" />)}
        {data.map((d, i) => {
          let y = H
          return (
            <g key={i} onClick={() => setSel(i)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(i) } }} tabIndex={0} role="button" aria-label={`${d.title} : ${unit(sum(d))}`} className={i === sel ? 'on' : ''}>
              <rect x={i * step} y="0" width={step} height={H + B} fill="transparent" />
              {d.parts.map((p, k) => { const h = p.v / max * (H - 8); y -= h; return h > 0 && <rect key={k} x={i * step + step * 0.2} y={y} width={step * 0.6} height={Math.max(0.5, h - 1)} className={p.c} /> })}
              <text x={i * step + step / 2} y={H + 16} textAnchor="middle">{d.label}</text>
            </g>
          )
        })}
      </svg>
    </figure>
  )
}
