// 群舞换位试排：核心数据类型。
// 本模块不依赖 Vue，便于纯函数单元测试。

export const MAX_DANCERS = 8
export const MAX_CUE = 32
export const MIN_CUE = 0
export const EPS = 1e-9

export interface Point {
  x: number
  y: number
}

export interface DancerSpec {
  id: string
  name: string
  start: Point
  end: Point
  /** 起步拍：舞者在整数拍 startCue 起开始匀速移动。 */
  startCue: number
  /** 行走拍数：从 startCue 到 startCue + walkCues 走完全程，必须 > 0。 */
  walkCues: number
}

export interface ClearanceConfig {
  /** 任意两人任意时刻允许的最小间距（米）。 */
  minGap: number
  /** 收队拍：所有人必须在该拍前到位。 */
  exitCue: number
}

/** 一条锁定快照：第 0 拍至 throughCue 的正式走位。 */
export interface LockSnapshot {
  throughCue: number
  specs: DancerSpec[]
}

export interface Conflict {
  aId: string
  bId: string
  /** 冲突发生的时间（拍），可为小数，表示发生在两拍之间。 */
  time: number
  distance: number
  minGap: number
}

export interface ScheduleCheck {
  ok: boolean
  conflicts: Conflict[]
  covered: { fromCue: number; toCue: number }
}

export interface LockViolation {
  dancerId: string
  dancerName: string
  snapshotName: string
  kind: 'changed' | 'missing' | 'added'
  /** 轨迹首次不同的时刻；新增人员为入场时刻。 */
  time: number
}

export interface CandidateAnalysis {
  candidateCue: number
  walkCues: number
  arrivalCue: number
  /** 该候选自身在锁定段内是否保持原轨迹。 */
  preservesLock: boolean
  /** 全阵容（含他人）在锁定段内是否仍完整。 */
  lockIntact: boolean
  /** 全场任意两人任意时刻是否都满足最小间距。 */
  clear: boolean
  onTime: boolean
  conflicts: Conflict[]
  /** 所有冲突涉及的两名舞者姓名与时刻，供界面直接展示。 */
  conflictSummaries: { aName: string; bName: string; time: number }[]
  minClearance: number
  minClearanceTime: number
  /** 若不合格，给出一句人类可读的原因。 */
  reason?: string
}

export interface CandidateSweep {
  dancerId: string
  walkCues: number
  originalCue: number
  /** 所有能按时到位的整数起步拍（升序）。 */
  onTimeCues: number[]
  analyses: CandidateAnalysis[]
  /** 同时满足锁定、按时与最小间距的候选。 */
  safeCues: number[]
  recommendedCue: number | null
  recommendedReason: string
}

/**
 * 一轮候选表的骨架：要查哪些拍、按什么顺序查。
 * 骨架只依赖阵容与设置，生成后逐拍核验（见 SweepRunner）。
 */
export interface SweepPlan {
  dancerId: string
  walkCues: number
  originalCue: number
  /** 所有能按时到位的整数起步拍（升序）。 */
  onTimeCues: number[]
  /** 核验顺序：原拍优先，其次晚拍由近到远，最后早拍由近到远。 */
  order: number[]
}

/**
 * 渐进核验中的候选表视图：已查的拍给出结论，未查的拍标记待查。
 * 建议拍一旦开放（首个合格拍且顺序在前的都已排除）即可预演，
 * 其余候选继续核验；全部查完且没有合格拍时才算无解。
 */
export interface ProgressiveSweep {
  plan: SweepPlan
  /** 已核验的候选（按 candidateCue 升序）。 */
  analyses: CandidateAnalysis[]
  /** 尚未核验的候选拍（升序），界面显示「待查」。 */
  pendingCues: number[]
  verifiedCount: number
  totalCount: number
  /** 全部候选都核验完。 */
  done: boolean
  /** 当前已开放预演的建议拍；尚未开放为 null。 */
  recommendedCue: number | null
  recommendedReason: string
  /** 已核验且全部通过的候选拍（升序）。 */
  safeCues: number[]
  /** 全部查完且没有合格拍（此时才报无解）。 */
  exhausted: boolean
}

export interface ConfirmationResult {
  ok: boolean
  /** 确认时的候选与最新走位。 */
  candidate: DancerSpec
  originalCue: number
  errors: string[]
  conflicts: Conflict[]
  conflictSummaries: { aName: string; bName: string; time: number }[]
  lockIssues: LockViolation[]
  clearance: ScheduleCheck
  detail: string
}

export interface ValidationIssue {
  scope: 'config' | 'dancer'
  dancerId?: string
  message: string
}
