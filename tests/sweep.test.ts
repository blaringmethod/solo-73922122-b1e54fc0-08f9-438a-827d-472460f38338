import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CONFIG,
  SweepRunner,
  analyzeCandidateCue,
  buildSweepView,
  isSafeCandidate,
  makeLock,
  makeSweepContext,
  planSweep,
  sweepCandidates,
  verificationOrder,
} from '../src/domain/engine'
import type {
  CandidateAnalysis,
  ClearanceConfig,
  DancerSpec,
  ProgressiveSweep,
} from '../src/domain/types'

function dancer(
  partial: Partial<DancerSpec> & Pick<DancerSpec, 'id' | 'start' | 'end' | 'startCue' | 'walkCues'>,
): DancerSpec {
  return { name: partial.id, ...partial }
}

const config: ClearanceConfig = { ...DEFAULT_CONFIG, exitCue: 32, minGap: 1.2 }

const shen = dancer({
  id: 'shen', name: '沈青', start: { x: 1, y: 5 }, end: { x: 15, y: 5 }, startCue: 8, walkCues: 10,
})
const lu = dancer({
  id: 'lu', name: '陆白', start: { x: 8, y: 1 }, end: { x: 8, y: 7 }, startCue: 8, walkCues: 10,
})
const zhou = dancer({
  id: 'zhou', name: '周雨', start: { x: 3, y: 8 }, end: { x: 3, y: 2 }, startCue: 2, walkCues: 7,
})
const jiang = dancer({
  id: 'jiang', name: '江晚', start: { x: 13, y: 2 }, end: { x: 13, y: 7 }, startCue: 4, walkCues: 8,
})
const gu = dancer({
  id: 'gu', name: '顾弦', start: { x: 2, y: 0 }, end: { x: 12, y: 0 }, startCue: 10, walkCues: 8,
})
const li = dancer({
  id: 'li', name: '黎声', start: { x: 14, y: 9.2 }, end: { x: 5, y: 9.2 }, startCue: 12, walkCues: 9,
})
const demo = [shen, lu, zhou, jiang, gu, li]

/** 手动调度的 runner：把分片回调攒起来，由测试逐片推进。 */
function manualRunner(
  dancers: DancerSpec[],
  targetId: string,
  cfg: ClearanceConfig,
  lock: ReturnType<typeof makeLock> | null,
) {
  const plan = planSweep(dancers, targetId, cfg)!
  const ctx = makeSweepContext(dancers, targetId, cfg, lock)!
  const views: ProgressiveSweep[] = []
  const queue: (() => void)[] = []
  const runner = new SweepRunner(
    ctx,
    plan,
    (view) => views.push(view),
    (step) => queue.push(step),
  )
  return {
    plan,
    views,
    runner,
    /** 推进一个分片；返回是否还有分片在排队。 */
    step(): boolean {
      const fn = queue.shift()
      if (!fn) return false
      fn()
      return queue.length > 0
    },
    pendingSteps: () => queue.length,
  }
}

/** 逐字段比较两条候选结论（分级、间距与冲突拍必须一致）。 */
function expectAnalysisEqual(a: CandidateAnalysis, b: CandidateAnalysis) {
  expect(a.candidateCue).toBe(b.candidateCue)
  expect(a.preservesLock).toBe(b.preservesLock)
  expect(a.lockIntact).toBe(b.lockIntact)
  expect(a.clear).toBe(b.clear)
  expect(a.onTime).toBe(b.onTime)
  expect(a.minClearance).toBeCloseTo(b.minClearance, 9)
  expect(a.minClearanceTime).toBeCloseTo(b.minClearanceTime, 9)
  expect(a.reason).toBe(b.reason)
  expect(a.conflicts).toEqual(b.conflicts)
  expect(a.conflictSummaries).toEqual(b.conflictSummaries)
}

describe('核验顺序', () => {
  it('原拍优先，晚拍由近到远，最后早拍由近到远', () => {
    expect(verificationOrder(8, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual([
      8, 9, 10, 7, 6, 5, 4, 3, 2, 1, 0,
    ])
    expect(verificationOrder(3, [0, 1, 2, 3, 4])).toEqual([3, 4, 2, 1, 0])
  })

  it('顺序表覆盖全部候选且无重复', () => {
    const plan = planSweep(demo, 'shen', config)!
    expect(plan.onTimeCues).toHaveLength(23)
    expect([...plan.order].sort((a, b) => a - b)).toEqual(plan.onTimeCues)
    expect(plan.order[0]).toBe(8)
    expect(plan.order.slice(1, 15)).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22])
    expect(plan.order.slice(15)).toEqual([7, 6, 5, 4, 3, 2, 1, 0])
  })

  it('行走拍数超过收队拍时没有候选', () => {
    const tight: ClearanceConfig = { ...config, exitCue: 5 }
    const plan = planSweep(demo, 'shen', tight)!
    expect(plan.onTimeCues).toEqual([])
    expect(plan.order).toEqual([])
  })
})

describe('单拍核验与整表一致', () => {
  it('analyzeCandidateCue 逐拍结果与 sweepCandidates 完全一致', () => {
    const lock = makeLock(demo, 8)
    const sweep = sweepCandidates(demo, 'shen', config, lock)!
    const ctx = makeSweepContext(demo, 'shen', config, lock)!
    for (const cue of sweep.onTimeCues) {
      const single = analyzeCandidateCue(ctx, cue)
      const batch = sweep.analyses.find((a) => a.candidateCue === cue)!
      expectAnalysisEqual(single, batch)
    }
  })

  it('未锁定时逐拍结果同样一致', () => {
    const sweep = sweepCandidates(demo, 'shen', config, null)!
    const ctx = makeSweepContext(demo, 'shen', config, null)!
    for (const cue of sweep.onTimeCues) {
      expectAnalysisEqual(analyzeCandidateCue(ctx, cue), sweep.analyses[cue])
    }
  })
})

describe('建议开放规则', () => {
  it('原拍合格：第一轮核验后立即开放建议，其余拍继续查', () => {
    const safeCfg: ClearanceConfig = { ...config, minGap: 0.5 }
    const h = manualRunner(demo, 'shen', safeCfg, null)
    h.runner.start()
    // 初始视图：全部待查，建议未开放
    expect(h.views[0].verifiedCount).toBe(0)
    expect(h.views[0].pendingCues).toHaveLength(23)
    expect(h.views[0].recommendedCue).toBeNull()
    expect(h.views[0].done).toBe(false)

    h.step() // 核验第 8 拍（原拍）
    const view = h.views[h.views.length - 1]
    expect(view.recommendedCue).toBe(8)
    expect(view.recommendedReason).toContain('原起步')
    expect(view.done).toBe(false)
    expect(view.pendingCues.length).toBe(22)
  })

  it('原拍不合格：建议等到「前面都排除」的首个合格拍才开放', () => {
    const lock = makeLock(demo, 8)
    const h = manualRunner(demo, 'shen', config, lock)
    h.runner.start()
    // 依次核验 8（冲突）、9、10、11（均不合格）——建议一直未开放
    for (let i = 0; i < 4; i++) {
      h.step()
      const v = h.views[h.views.length - 1]
      expect(v.recommendedCue).toBeNull()
      expect(v.exhausted).toBe(false)
    }
    h.step() // 第 12 拍合格
    const view = h.views[h.views.length - 1]
    expect(view.recommendedCue).toBe(12)
    expect(view.recommendedReason).toContain('晚 4 拍')
    expect(view.done).toBe(false)
    // 其余候选继续核验，最终全部查完
    while (h.step()) {
      // 推进剩余分片
    }
    const final = h.views[h.views.length - 1]
    expect(final.done).toBe(true)
    expect(final.recommendedCue).toBe(12)
    expect(final.exhausted).toBe(false)
  })

  it('顺序在前的候选未排除时，即使后面已有合格拍也不提前开放', () => {
    const plan = planSweep(demo, 'shen', config)!
    const ctx = makeSweepContext(demo, 'shen', config, null)!
    // 只核验了第 12 拍（合格），但顺序在前的 8、9、10、11 未查
    const verified = new Map<number, CandidateAnalysis>()
    verified.set(12, analyzeCandidateCue(ctx, 12))
    const view = buildSweepView(plan, verified)
    expect(isSafeCandidate(verified.get(12)!)).toBe(true)
    expect(view.recommendedCue).toBeNull()
    expect(view.done).toBe(false)
  })

  it('全部查完且没有合格拍才报无解', () => {
    const harsh: ClearanceConfig = { ...config, minGap: 30 }
    const h = manualRunner(demo, 'shen', harsh, null)
    h.runner.start()
    h.step()
    // 核验中：不报无解
    expect(h.views[h.views.length - 1].exhausted).toBe(false)
    expect(h.views[h.views.length - 1].recommendedCue).toBeNull()
    while (h.step()) {
      // 推进剩余分片
    }
    const final = h.views[h.views.length - 1]
    expect(final.done).toBe(true)
    expect(final.exhausted).toBe(true)
    expect(final.recommendedCue).toBeNull()
    expect(final.recommendedReason).toContain('没有同时满足')
    expect(final.safeCues).toEqual([])
  })
})

describe('SweepRunner 一轮行为', () => {
  it('一轮内每拍只核验一次，补齐后与整表 sweep 一致', () => {
    const lock = makeLock(demo, 8)
    const h = manualRunner(demo, 'shen', config, lock)
    h.runner.start()
    while (h.step()) {
      // 推进全部分片
    }
    const final = h.views[h.views.length - 1]
    expect(final.done).toBe(true)
    expect(final.verifiedCount).toBe(23)
    // 每拍恰好一条结论
    expect(new Set(final.analyses.map((a) => a.candidateCue)).size).toBe(23)
    const sweep = sweepCandidates(demo, 'shen', config, lock)!
    expect(final.safeCues).toEqual(sweep.safeCues)
    expect(final.recommendedCue).toBe(sweep.recommendedCue)
    expect(final.recommendedReason).toBe(sweep.recommendedReason)
    for (const a of final.analyses) {
      expectAnalysisEqual(a, sweep.analyses.find((b) => b.candidateCue === a.candidateCue)!)
    }
  })

  it('cancel 后停止未开始的核验，已排队的分片不再产生结果', () => {
    const h = manualRunner(demo, 'shen', config, null)
    h.runner.start()
    h.step() // 核验了第 8 拍
    const before = h.views[h.views.length - 1]
    expect(before.verifiedCount).toBe(1)
    h.runner.cancel()
    // 旧轮剩余分片仍在队列里，触发后必须直接丢弃
    const queued = h.pendingSteps()
    expect(queued).toBeGreaterThan(0)
    while (h.step()) {
      // 全部触发一遍
    }
    expect(h.views[h.views.length - 1].verifiedCount).toBe(1)
    expect(h.views.filter((v) => v.verifiedCount > 1)).toHaveLength(0)
  })

  it('没有候选时一轮即完结并报原因', () => {
    const tight: ClearanceConfig = { ...config, exitCue: 5 }
    const h = manualRunner(demo, 'shen', tight, null)
    h.runner.start()
    expect(h.pendingSteps()).toBe(0)
    const view = h.views[h.views.length - 1]
    expect(view.done).toBe(true)
    expect(view.exhausted).toBe(true)
    expect(view.recommendedReason).toContain('收队拍')
  })
})
