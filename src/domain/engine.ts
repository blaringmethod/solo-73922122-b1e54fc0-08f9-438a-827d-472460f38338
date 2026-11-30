import {
  EPS,
  MAX_CUE,
  MAX_DANCERS,
} from './types'
import type {
  CandidateAnalysis,
  CandidateSweep,
  ClearanceConfig,
  ConfirmationResult,
  Conflict,
  DancerSpec,
  LockSnapshot,
  LockViolation,
  ProgressiveSweep,
  ScheduleCheck,
  SweepPlan,
  ValidationIssue,
} from './types'
import { clamp, dist, positionAt, validateDancer } from './geometry'

export const DEFAULT_CONFIG: ClearanceConfig = {
  minGap: 1.2,
  exitCue: 32,
}

interface Vec {
  x: number
  y: number
}

function sub(a: Vec, b: Vec): Vec {
  return { x: a.x - b.x, y: a.y - b.y }
}

function dot(a: Vec, b: Vec): number {
  return a.x * b.x + a.y * b.y
}

function norm2(v: Vec): number {
  return v.x * v.x + v.y * v.y
}

function uniqueSorted(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b)
  const out: number[] = []
  for (const v of sorted) {
    if (out.length === 0 || Math.abs(v - out[out.length - 1]) > 1e-12) out.push(v)
  }
  return out
}

export function cloneDancers(dancers: DancerSpec[]): DancerSpec[] {
  return dancers.map((d) => ({ ...d, start: { ...d.start }, end: { ...d.end } }))
}

export function makeLock(dancers: DancerSpec[], throughCue: number): LockSnapshot {
  return { throughCue, specs: cloneDancers(dancers) }
}

/** 两人在 [from, to] 内是否逐点一致（分段线性，比较每个断点和分段中点）。 */
export function specEqualOnInterval(
  a: DancerSpec,
  b: DancerSpec,
  from: number,
  to: number,
): boolean {
  if (to < from) return true
  const marks = uniqueSorted([
    from,
    to,
    a.startCue,
    a.startCue + a.walkCues,
    b.startCue,
    b.startCue + b.walkCues,
  ].filter((t) => t >= from && t <= to))
  for (let i = 0; i < marks.length; i++) {
    if (dist(positionAt(a, marks[i]), positionAt(b, marks[i])) > 1e-6) return false
    if (i + 1 < marks.length) {
      const mid = (marks[i] + marks[i + 1]) / 2
      if (dist(positionAt(a, mid), positionAt(b, mid)) > 1e-6) return false
    }
  }
  return true
}

function firstDifferenceTime(a: DancerSpec, b: DancerSpec, through: number): number {
  const marks = uniqueSorted([
    0,
    through,
    clamp(a.startCue, 0, through),
    clamp(a.startCue + a.walkCues, 0, through),
    clamp(b.startCue, 0, through),
    clamp(b.startCue + b.walkCues, 0, through),
  ])
  for (let i = 0; i < marks.length; i++) {
    if (dist(positionAt(a, marks[i]), positionAt(b, marks[i])) > 1e-6) return marks[i]
    if (i + 1 < marks.length) {
      const mid = (marks[i] + marks[i + 1]) / 2
      if (dist(positionAt(a, mid), positionAt(b, mid)) > 1e-6) {
        return Math.round(mid * 100) / 100
      }
    }
  }
  return 0
}

/**
 * 比较当前阵容与锁定快照在 [0, throughCue] 内的一致性。
 * 返回空数组表示锁定段完整。
 */
export function lockViolations(
  current: DancerSpec[],
  lock: LockSnapshot | null,
): LockViolation[] {
  if (!lock) return []
  const out: LockViolation[] = []
  const byId = new Map(current.map((d) => [d.id, d]))
  for (const snap of lock.specs) {
    const now = byId.get(snap.id)
    if (!now) {
      out.push({
        dancerId: snap.id,
        dancerName: snap.name,
        snapshotName: snap.name,
        kind: 'missing',
        time: clamp(snap.startCue, 0, lock.throughCue),
      })
      continue
    }
    if (!specEqualOnInterval(now, snap, 0, lock.throughCue)) {
      out.push({
        dancerId: now.id,
        dancerName: now.name,
        snapshotName: snap.name,
        kind: 'changed',
        time: firstDifferenceTime(now, snap, lock.throughCue),
      })
    }
  }
  for (const now of current) {
    if (!lock.specs.some((s) => s.id === now.id)) {
      out.push({
        dancerId: now.id,
        dancerName: now.name,
        snapshotName: now.name,
        kind: 'added',
        time: clamp(now.startCue, 0, lock.throughCue),
      })
    }
  }
  return out
}

export type { CandidateSweep, ConfirmationResult } from './types'
export type { CandidateAnalysis, ProgressiveSweep, SweepPlan } from './types'

export interface PairClearance {
  aId: string
  bId: string
  minDistance: number
  time: number
}

/**
 * 求一对舞者在 [0, exitCue] 内的最小间距及发生时刻。
 * 相邻断点间两人的速度恒定，相对位移随时间为线性，距离平方是二次函数；
 * 在每段上精确求极小值，因此两拍之间、起步前等候、到位后等候都被覆盖。
 */
export function pairMinimumClearance(
  a: DancerSpec,
  b: DancerSpec,
  exitCue: number,
): PairClearance {
  const marks = uniqueSorted([
    0,
    exitCue,
    clamp(a.startCue, 0, exitCue),
    clamp(a.startCue + a.walkCues, 0, exitCue),
    clamp(b.startCue, 0, exitCue),
    clamp(b.startCue + b.walkCues, 0, exitCue),
  ])
  let best = Number.POSITIVE_INFINITY
  let bestTime = 0
  for (let i = 0; i + 1 < marks.length; i++) {
    const t0 = marks[i]
    const t1 = marks[i + 1]
    const span = t1 - t0
    if (span <= EPS) continue
    const r0 = sub(positionAt(a, t0), positionAt(b, t0))
    const r1 = sub(positionAt(a, t1), positionAt(b, t1))
    const v = { x: (r1.x - r0.x) / span, y: (r1.y - r0.y) / span }
    const vv = norm2(v)
    let s = 0
    if (vv > EPS * EPS) s = clamp(-dot(r0, v) / vv, 0, span)
    for (const offset of [0, span, s]) {
      const r = { x: r0.x + v.x * offset, y: r0.y + v.y * offset }
      const d = Math.hypot(r.x, r.y)
      if (
        d < best - 1e-12 ||
        (Math.abs(d - best) <= 1e-12 && t0 + offset > bestTime)
      ) {
        best = d
        bestTime = t0 + offset
      }
    }
  }
  if (!Number.isFinite(best)) {
    best = dist(positionAt(a, 0), positionAt(b, 0))
    bestTime = 0
  }
  return { aId: a.id, bId: b.id, minDistance: best, time: bestTime }
}

export function pairClearances(dancers: DancerSpec[], exitCue: number): PairClearance[] {
  const out: PairClearance[] = []
  for (let i = 0; i < dancers.length; i++) {
    for (let j = i + 1; j < dancers.length; j++) {
      out.push(pairMinimumClearance(dancers[i], dancers[j], exitCue))
    }
  }
  return out
}

/** 全阵容连续间距核验：覆盖整段 0–exitCue，含走动、等候与拍间时刻。 */
export function checkSchedule(
  dancers: DancerSpec[],
  config: ClearanceConfig,
): ScheduleCheck {
  const pairs = pairClearances(dancers, config.exitCue)
  const conflicts: Conflict[] = []
  for (const p of pairs) {
    if (p.minDistance < config.minGap - 1e-7) {
      conflicts.push({
        aId: p.aId,
        bId: p.bId,
        time: p.time,
        distance: p.minDistance,
        minGap: config.minGap,
      })
    }
  }
  conflicts.sort((x, y) => x.time - y.time)
  return {
    ok: conflicts.length === 0,
    conflicts,
    covered: { fromCue: 0, toCue: config.exitCue },
  }
}

export function conflictSummaries(
  conflicts: Conflict[],
  roster: DancerSpec[],
): { aName: string; bName: string; time: number }[] {
  const names = new Map(roster.map((d) => [d.id, d.name]))
  return conflicts.map((c) => ({
    aName: names.get(c.aId) ?? c.aId,
    bName: names.get(c.bId) ?? c.bId,
    time: c.time,
  }))
}

export function validateConfig(config: ClearanceConfig): ValidationIssue[] {
  const out: ValidationIssue[] = []
  if (!Number.isFinite(config.minGap) || config.minGap <= 0) {
    out.push({ scope: 'config', message: '最小间距必须是大于 0 的数字' })
  }
  if (!Number.isInteger(config.exitCue) || config.exitCue < 1 || config.exitCue > MAX_CUE) {
    out.push({ scope: 'config', message: `收队拍必须是 1–${MAX_CUE} 的整数` })
  }
  return out
}

export function validateAll(
  dancers: DancerSpec[],
  config: ClearanceConfig,
): ValidationIssue[] {
  const out = validateConfig(config)
  if (dancers.length > MAX_DANCERS) {
    out.push({ scope: 'config', message: `至多 ${MAX_DANCERS} 位舞者` })
  }
  if (dancers.length === 0) out.push({ scope: 'config', message: '至少需要 1 位舞者' })
  const ids = new Set<string>()
  for (const d of dancers) {
    if (ids.has(d.id)) out.push({ scope: 'dancer', dancerId: d.id, message: '舞者标识重复' })
    ids.add(d.id)
    for (const msg of validateDancer(d, config.exitCue)) {
      out.push({ scope: 'dancer', dancerId: d.id, message: `${d.name.trim() || '未命名'}：${msg}` })
    }
  }
  return out
}

export function validateLock(
  lock: LockSnapshot | null,
  exitCue: number,
): ValidationIssue[] {
  if (!lock) return []
  const out: ValidationIssue[] = []
  if (!Number.isInteger(lock.throughCue) || lock.throughCue < 0 || lock.throughCue > exitCue) {
    out.push({ scope: 'config', message: `锁定拍必须是 0–${exitCue} 的整数` })
  }
  return out
}

function chooseRecommended(
  safe: CandidateAnalysis[],
  original: number,
): CandidateAnalysis | null {
  if (safe.length === 0) return null
  const originalSafe = safe.find((a) => a.candidateCue === original)
  if (originalSafe) return originalSafe
  // 场景是“让一位舞者晚几拍走”：优先晚于原拍，取最接近的晚走候选。
  const later = safe
    .filter((a) => a.candidateCue > original)
    .sort((a, b) => a.candidateCue - b.candidateCue)
  if (later.length > 0) return later[0]
  // 没有可行的晚走拍时，退而取最近的早走候选。
  return [...safe]
    .filter((a) => a.candidateCue < original)
    .sort((a, b) => b.candidateCue - a.candidateCue)[0]
}

function recommendedReason(
  recommended: CandidateAnalysis | null,
  original: number,
): string {
  if (!recommended) return '没有同时满足锁定、按时与最小间距的整数起步拍'
  const delta = recommended.candidateCue - original
  if (delta === 0) return `原起步第 ${original} 拍本身安全，可直接确认`
  if (delta > 0) return `保持原走法，晚 ${delta} 拍起步即可避开冲突`
  return `原拍不安全，且没有更晚的可行拍；早 ${-delta} 拍起步可避开冲突`
}

/** 候选是否同时满足锁定、按时与最小间距（即「合格」）。 */
export function isSafeCandidate(a: CandidateAnalysis): boolean {
  return a.preservesLock && a.lockIntact && a.clear && a.onTime
}

/**
 * 核验顺序：原拍优先，其次晚于原拍的候选由近到远，最后早于原拍的候选由近到远。
 * 与推荐优先级一致，因此「顺序核验中首个合格拍」就是最终建议。
 */
export function verificationOrder(originalCue: number, onTimeCues: number[]): number[] {
  const later = onTimeCues.filter((c) => c > originalCue).sort((a, b) => a - b)
  const earlier = onTimeCues.filter((c) => c < originalCue).sort((a, b) => b - a)
  return onTimeCues.includes(originalCue)
    ? [originalCue, ...later, ...earlier]
    : [...later, ...earlier]
}

/**
 * 生成一轮候选表的骨架：哪些整数起步拍能按时到位、按什么顺序核验。
 * 骨架只依赖阵容与设置，不需要逐拍核验，可以立即给出。
 */
export function planSweep(
  dancers: DancerSpec[],
  targetId: string,
  config: ClearanceConfig,
): SweepPlan | null {
  const target = dancers.find((d) => d.id === targetId)
  if (!target) return null
  if (!Number.isInteger(target.walkCues) || target.walkCues <= 0) return null
  if (!Number.isInteger(config.exitCue)) return null
  const maxCue = config.exitCue - target.walkCues
  const onTimeCues: number[] = []
  for (let cue = 0; cue <= maxCue; cue++) onTimeCues.push(cue)
  return {
    dancerId: targetId,
    walkCues: target.walkCues,
    originalCue: target.startCue,
    onTimeCues,
    order: verificationOrder(target.startCue, onTimeCues),
  }
}

/**
 * 一轮核验的上下文：阵容、设置与锁段的快照。
 * 一轮之内输入固定不变；输入有变时应作废旧轮、用新快照开新一轮。
 */
export interface SweepContext {
  dancers: DancerSpec[]
  targetId: string
  config: ClearanceConfig
  lock: LockSnapshot | null
  /** 锁定快照中试换对象本人的轨迹（未锁或无此人时为 null）。 */
  snapshotTarget: DancerSpec | null
  /** 除试换对象外，其余人的锁定段问题（与候选拍无关，一轮只算一次）。 */
  lockRosterIssues: LockViolation[]
}

export function makeSweepContext(
  dancers: DancerSpec[],
  targetId: string,
  config: ClearanceConfig,
  lock: LockSnapshot | null,
): SweepContext | null {
  const target = dancers.find((d) => d.id === targetId)
  if (!target) return null
  const snapshotTarget = lock?.specs.find((s) => s.id === targetId) ?? null
  const lockRosterIssues = lock
    ? lockViolations(dancers, lock).filter((v) => v.dancerId !== targetId)
    : []
  return { dancers, targetId, config, lock, snapshotTarget, lockRosterIssues }
}

/**
 * 核验单个候选起步拍：
 *  1. 与锁定快照逐点比较，检查是否保住锁定段原轨迹；
 *  2. 与当前阵容其他舞者做连续最小间距核验（含两拍之间）。
 * 一轮候选表中每拍只核验一次；同一上下文下结果与整表 sweep 完全一致。
 */
export function analyzeCandidateCue(ctx: SweepContext, cue: number): CandidateAnalysis {
  const { dancers, targetId, config, lock } = ctx
  const target = dancers.find((d) => d.id === targetId)
  if (!target) throw new Error(`试换对象 ${targetId} 不在阵容中`)
  const candidate: DancerSpec = { ...target, startCue: cue }
  const roster = dancers.map((d) => (d.id === targetId ? candidate : d))
  const clearance = checkSchedule(roster, config)
  const preservesLock =
    !lock ||
    (ctx.snapshotTarget
      ? specEqualOnInterval(candidate, ctx.snapshotTarget, 0, lock.throughCue)
      : false)
  const lockIntact = ctx.lockRosterIssues.length === 0
  let minClearance = Number.POSITIVE_INFINITY
  let minClearanceTime = 0
  for (const pair of pairClearances(roster, config.exitCue)) {
    if (pair.minDistance < minClearance) {
      minClearance = pair.minDistance
      minClearanceTime = pair.time
    }
  }
  if (!Number.isFinite(minClearance)) minClearance = 0
  const summaries = conflictSummaries(clearance.conflicts, roster)
  let reason: string | undefined
  if (!preservesLock) {
    reason = lock ? `会改动锁定段（第 0–${lock.throughCue} 拍）内的原轨迹` : undefined
  } else if (!lockIntact) {
    reason = '其他舞者的锁定段已被改动，需先恢复或重锁'
  } else if (clearance.conflicts.length > 0) {
    const c = summaries[0]
    reason = `${c.aName} 与 ${c.bName} 在第 ${formatCue(c.time)} 拍间距不足`
  }
  return {
    candidateCue: cue,
    walkCues: target.walkCues,
    arrivalCue: cue + target.walkCues,
    preservesLock,
    lockIntact,
    clear: clearance.ok,
    onTime: cue + target.walkCues <= config.exitCue,
    conflicts: clearance.conflicts,
    conflictSummaries: summaries,
    minClearance,
    minClearanceTime,
    reason,
  }
}

/**
 * 由「已核验集合」推导候选表视图。
 * 建议开放规则：按核验顺序找到首个合格拍，且顺序在它之前的候选都已被排除；
 * 全部查完且没有合格拍时才标记无解（exhausted）。
 */
export function buildSweepView(
  plan: SweepPlan,
  verified: ReadonlyMap<number, CandidateAnalysis>,
): ProgressiveSweep {
  const analyses = [...verified.values()].sort((a, b) => a.candidateCue - b.candidateCue)
  const pendingCues = plan.onTimeCues.filter((c) => !verified.has(c))
  const done = pendingCues.length === 0
  const safeCues = analyses.filter(isSafeCandidate).map((a) => a.candidateCue)

  let recommendedCue: number | null = null
  for (const cue of plan.order) {
    const a = verified.get(cue)
    if (!a) break // 顺序在前的候选尚未排除，建议不能提前开放
    if (isSafeCandidate(a)) {
      recommendedCue = cue
      break
    }
  }
  const exhausted = done && recommendedCue === null

  let reason: string
  if (plan.onTimeCues.length === 0) {
    reason = '行走拍数已超过收队拍，没有任何起步拍能按时到位'
  } else if (recommendedCue !== null) {
    reason = recommendedReason(verified.get(recommendedCue)!, plan.originalCue)
  } else if (exhausted) {
    reason = recommendedReason(null, plan.originalCue)
  } else {
    reason = '正在按「原拍 → 晚拍 → 早拍」顺序核验候选，首个合格拍确定后即可预演'
  }

  return {
    plan,
    analyses,
    pendingCues,
    verifiedCount: analyses.length,
    totalCount: plan.onTimeCues.length,
    done,
    recommendedCue,
    recommendedReason: reason,
    safeCues,
    exhausted,
  }
}

/** 调度下一拍核验的方式；默认让出事件循环，界面保持可拖可改。 */
export type SweepSchedule = (step: () => void) => void

/**
 * 渐进核验器：按 plan.order 逐拍核验，每核验一拍就 emit 一次最新视图。
 * - 一轮内每拍只核验一次；
 * - cancel() 后，尚未开始的核验不再执行，已完成但未提交的迟到结果直接丢弃；
 * - 建议拍一旦开放即包含在视图里，其余候选继续核验。
 */
export class SweepRunner {
  private verified = new Map<number, CandidateAnalysis>()
  private cancelled = false
  private started = false

  constructor(
    private ctx: SweepContext,
    private plan: SweepPlan,
    private emit: (view: ProgressiveSweep) => void,
    private schedule: SweepSchedule = (step) => {
      setTimeout(step, 0)
    },
  ) {}

  start(): void {
    if (this.started) return
    this.started = true
    this.emitView()
    if (this.plan.onTimeCues.length > 0) this.schedule(this.step)
  }

  cancel(): void {
    this.cancelled = true
  }

  private step = (): void => {
    if (this.cancelled) return // 旧轮尚未开始的核验就此停止
    const next = this.plan.order.find((c) => !this.verified.has(c))
    if (next === undefined) return
    const analysis = analyzeCandidateCue(this.ctx, next)
    if (this.cancelled) return // 迟到结果丢弃，不再写回
    this.verified.set(next, analysis)
    this.emitView()
    if (this.verified.size < this.plan.onTimeCues.length) this.schedule(this.step)
  }

  private emitView(): void {
    if (this.cancelled) return
    this.emit(buildSweepView(this.plan, this.verified))
  }
}

/**
 * 为指定舞者枚举 [0, exitCue - walkCues] 内的所有整数起步拍。
 * 每个候选都会：
 *  1. 与锁定快照逐点比较，检查是否保住锁定段原轨迹；
 *  2. 与当前阵容其他舞者做连续最小间距核验（含两拍之间）。
 * 与渐进核验（SweepRunner）共用同一套单拍逻辑，补齐后结果一致。
 */
export function sweepCandidates(
  dancers: DancerSpec[],
  targetId: string,
  config: ClearanceConfig,
  lock: LockSnapshot | null,
): CandidateSweep | null {
  const plan = planSweep(dancers, targetId, config)
  if (!plan) return null
  if (plan.onTimeCues.length === 0) {
    return {
      dancerId: targetId,
      walkCues: plan.walkCues,
      originalCue: plan.originalCue,
      onTimeCues: [],
      analyses: [],
      safeCues: [],
      recommendedCue: null,
      recommendedReason: '行走拍数已超过收队拍，没有任何起步拍能按时到位',
    }
  }
  const ctx = makeSweepContext(dancers, targetId, config, lock)
  if (!ctx) return null
  const analyses = plan.onTimeCues.map((cue) => analyzeCandidateCue(ctx, cue))
  const safe = analyses.filter(isSafeCandidate)
  const recommended = chooseRecommended(safe, plan.originalCue)
  return {
    dancerId: targetId,
    walkCues: plan.walkCues,
    originalCue: plan.originalCue,
    onTimeCues: plan.onTimeCues,
    analyses,
    safeCues: safe.map((a) => a.candidateCue),
    recommendedCue: recommended?.candidateCue ?? null,
    recommendedReason: recommendedReason(recommended, plan.originalCue),
  }
}

/**
 * 确认：按最新走位（dancers，可能包含预演期间的他人改动）与最新锁定范围重查。
 * 通过返回 ok；不通过则调用方必须保留原起步拍，并展示冲突的两人与时刻。
 */
export function confirmCandidate(
  dancers: DancerSpec[],
  targetId: string,
  candidateCue: number,
  config: ClearanceConfig,
  lock: LockSnapshot | null,
): ConfirmationResult | null {
  const target = dancers.find((d) => d.id === targetId)
  if (!target) return null
  const candidate: DancerSpec = { ...target, startCue: candidateCue }
  const roster = dancers.map((d) => (d.id === targetId ? candidate : d))
  const errors: string[] = []

  if (!Number.isInteger(candidateCue) || candidateCue < 0) {
    errors.push('候选起步拍必须是非负整数')
  }
  const seen = new Set<string>()
  for (const issue of validateAll(roster, config)) {
    if (!seen.has(issue.message)) {
      seen.add(issue.message)
      errors.push(issue.message)
    }
  }
  for (const issue of validateLock(lock, config.exitCue)) {
    if (!seen.has(issue.message)) {
      seen.add(issue.message)
      errors.push(issue.message)
    }
  }
  const lockIssues = lockViolations(roster, lock)
  for (const v of lockIssues) {
    if (v.kind === 'changed') {
      errors.push(
        `${v.dancerName} 在第 ${formatCue(v.time)} 拍附近的走位与锁定不符，锁定段已被改动`,
      )
    } else if (v.kind === 'missing') {
      errors.push(`${v.snapshotName} 已不在阵容中，锁定段无法保住`)
    } else {
      errors.push(`${v.dancerName} 不在锁定快照中，需重新锁定后再确认`)
    }
  }
  const clearance = checkSchedule(roster, config)
  const summaries = conflictSummaries(clearance.conflicts, roster)
  for (let i = 0; i < clearance.conflicts.length; i++) {
    const c = clearance.conflicts[i]
    const s = summaries[i]
    errors.push(
      `${s.aName} 与 ${s.bName} 在第 ${formatCue(c.time)} 拍冲突：间距 ${formatMeters(c.distance)}，小于最小间距 ${formatMeters(c.minGap)}`,
    )
  }
  const ok = errors.length === 0
  return {
    ok,
    candidate,
    originalCue: target.startCue,
    errors,
    conflicts: clearance.conflicts,
    conflictSummaries: summaries,
    lockIssues,
    clearance,
    detail: ok
      ? `${target.name} 改为第 ${candidateCue} 拍起步；已按最新走位与锁定范围复检通过`
      : `${target.name} 仍保留原起步第 ${target.startCue} 拍；按最新走位与锁定范围复检未通过`,
  }
}

export function formatCue(t: number): string {
  if (!Number.isFinite(t)) return '—'
  if (Math.abs(t - Math.round(t)) < 1e-6) return String(Math.round(t))
  return String(Math.round(t * 100) / 100)
}

export function formatMeters(v: number): string {
  if (!Number.isFinite(v)) return '—'
  return `${(Math.round(v * 100) / 100).toFixed(2)} m`
}
