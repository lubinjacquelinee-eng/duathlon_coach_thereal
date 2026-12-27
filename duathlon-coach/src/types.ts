export type Sport = 'run' | 'bike' | 'strength' | 'other'
export type Kind =
  | 'runWalk' | 'runEasy' | 'runStrides' | 'runThreshold' | 'runVO2' | 'runLong'
  | 'bikeEasy' | 'bikeTempo' | 'bikeThreshold' | 'bikeVO2' | 'bikeLong'
  | 'brick' | 'opener' | 'strength' | 'mobility' | 'rest' | 'custom'
export type Goal = 'reprise' | 'finir' | 'performance'

export interface Profile {
  id: 'me'; sex: string; age: number; height: number; weight: number
  old10k: string; runBreakMonths: number; cyclingPast: string
  days: number[] // minutes disponibles, lundi = 0
  goal: Goal; goalText: string
  gear: { trainer: boolean; power: boolean; hr: boolean; coros: boolean; igpsport: boolean }
  runMin: number; bikeMin: number
  injuries: string; injured: boolean
  createdAt: string
}
export interface Session {
  id: string; date: string; kind: Kind; duration: number
  title?: string; notes?: string
  status: 'planned' | 'done'
  auto: boolean; edited: boolean
  original?: { kind: Kind; duration: number }
  reasons?: string[]
  override?: boolean
}
export interface Activity {
  id: string; date: string; start?: number; sport: Sport
  minutes: number; km?: number; hr?: number; hrMax?: number; power?: number
  cadence?: number; elevation?: number; rpe?: number
  notes?: string; source: string; sessionId?: string
}
export interface Checkin {
  date: string; sleepH: number; sleepQ: number; fatigue: number; legs: number
  pain: number; painWhere?: string; motivation: number; stress: number; recovery: number
}
export interface Race { id: string; date: string; name: string; format: string; priority: 'A' | 'B' }
export type TestType = 'run3k' | 'run5k' | 'run10k' | 'vma' | 'ftp20' | 'ftp' | 'lthrRun' | 'lthrBike'
export interface Test { id: string; date: string; type: TestType; value: number }
export interface Step {
  phase: 'Échauffement' | 'Corps' | 'Récupération' | 'Retour au calme'
  min: number; zone: number; text: string; sport: Sport
  reps?: number; on?: number; off?: number; offZone?: number; offText?: string
}
