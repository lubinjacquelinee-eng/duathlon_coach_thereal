const p = (n: number) => String(n).padStart(2, '0')
export const iso = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
export const toDate = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12) }
export const today = () => iso(new Date())
export const addDays = (s: string, n: number) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d) }
export const weekday = (s: string) => (toDate(s).getDay() + 6) % 7
export const monday = (s: string) => addDays(s, -weekday(s))
export const diffDays = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 864e5)
export const fmt = (s: string, o: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) =>
  toDate(s).toLocaleDateString('fr-FR', o)
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']

export const num = (s: string): number | undefined => {
  const t = s.trim().replace(',', '.')
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : undefined
}
/** Renvoie des minutes. « 45 » = 45 min ; deux parties = h:mm (ou mm:ss si short). */
export const parseTime = (s: string, short = false): number | undefined => {
  if (!s.includes(':')) return num(s)
  const parts = s.trim().split(':')
  if (parts.length > 3 || parts.some(x => !/^\d{1,3}$/.test(x)) || parts.slice(1).some(x => Number(x) > 59)) return undefined
  const v = parts.map(Number)
  if (v.length === 3) return v[0] * 60 + v[1] + v[2] / 60
  return short ? v[0] + v[1] / 60 : v[0] * 60 + v[1]
}
export const dur = (m: number) => {
  const r = Math.round(m)
  return r < 60 ? `${r} min` : `${Math.floor(r / 60)} h${r % 60 ? ' ' + p(r % 60) : ''}`
}
export const mmss = (min: number) => { const s = Math.round(min * 60); return `${Math.floor(s / 60)}:${p(s % 60)}` }
export const n1 = (n: number, d = 1) => n.toLocaleString('fr-FR', { maximumFractionDigits: d })
export const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
