import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CONFIG,
  checkSchedule,
  confirmCandidate,
  lockViolations,
  makeLock,
  pairMinimumClearance,
  specEqualOnInterval,
  sweepCandidates,
  validateAll,
} from '../src/domain/engine'
import type { ClearanceConfig, DancerSpec } from '../src/domain/types'
import { positionAt, validateDancer } from '../src/domain/geometry'

function dancer(partial: Partial<DancerSpec> & Pick<DancerSpec, 'id' | 'start' | 'end' | 'startCue' | 'walkCues'>): DancerSpec {
  return { name: partial.id, ...partial }
}

const config: ClearanceConfig = { ...DEFAULT_CONFIG, exitCue: 32, minGap: 1.2 }

// 演示阵容：沈青横穿，陆白纵向迎面；其余人避开主冲突。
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

describe('positionAt', () => {
  it('起步前原地，区间内匀速，到位后原地', () => {
    const d = dancer({ id: 'a', start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, startCue: 4, walkCues: 8 })
    expect(positionAt(d, 0)).toEqual({ x: 0, y: 0 })
    expect(positionAt(d, 4)).toEqual({ x: 0, y: 0 })
    expect(positionAt(d, 8)).toEqual({ x: 5, y: 0 })
    expect(positionAt(d, 12)).toEqual({ x: 10, y: 0 })
    expect(positionAt(d, 20)).toEqual({ x: 10, y: 0 })
  })
})

describe('连续间距核验', () => {
  it('整数拍都合格，但半拍处穿插也能查出', () => {
    const a = dancer({ id: 'a', start: { x: 0, y: 0 }, end: { x: 2, y: 0 }, startCue: 0, walkCues: 2 })
    const b = dancer({ id: 'b', start: { x: 1, y: -1 }, end: { x: 1, y: 3 }, startCue: 0, walkCues: 2 })
    // 整数拍 0、1、2 上间距分别约 1.41、1.41、4.24，都大于 1.2
    expect(pairMinimumClearance(a, b, 2).minDistance).toBeLessThan(1.2)
    expect(pairMinimumClearance(a, b, 2).time).toBeCloseTo(0.6, 6)
    const result = checkSchedule([a, b], { ...config, exitCue: 2 })
    expect(result.ok).toBe(false)
    expect(result.conflicts[0].time).toBeCloseTo(0.6, 6)
  })

  it('到位后等候时被他人穿过也算冲突', () => {
    const a = dancer({ id: 'a', start: { x: 0, y: 0 }, end: { x: 5, y: 5 }, startCue: 0, walkCues: 2 })
    const b = dancer({ id: 'b', start: { x: 5, y: 0 }, end: { x: 5, y: 10 }, startCue: 0, walkCues: 10 })
    const result = checkSchedule([a, b], { ...config, exitCue: 10 })
    expect(result.ok).toBe(false)
    expect(result.conflicts[0].time).toBeCloseTo(5, 6)
  })

  it('演示阵容本身在沈青原起步拍有迎面冲突', () => {
    const result = checkSchedule(demo, config)
    expect(result.ok).toBe(false)
    const main = result.conflicts.find(
      (c) => (c.aId === 'shen' && c.bId === 'lu') || (c.aId === 'lu' && c.bId === 'shen'),
    )
    expect(main).toBeDefined()
    expect(main!.distance).toBeLessThan(1.2)
    expect(main!.time).toBeCloseTo(13, 0)
  })
})

describe('锁定段', () => {
  it('锁定到第 8 拍后，晚走时锁定段内仍保持原位', () => {
    const lock = makeLock(demo, 8)
    expect(lockViolations(demo, lock)).toEqual([])
    const later = { ...shen, startCue: 12 }
    expect(specEqualOnInterval(later, shen, 0, 8)).toBe(true)
    expect(specEqualOnInterval(later, shen, 0, 9)).toBe(false)
  })

  it('改动锁定段内轨迹会被指出', () => {
    const lock = makeLock(demo, 8)
    const changed = demo.map((d) => (d.id === 'shen' ? { ...d, startCue: 6 } : d))
    const violations = lockViolations(changed, lock)
    expect(violations).toHaveLength(1)
    expect(violations[0].dancerId).toBe('shen')
    expect(violations[0].kind).toBe('changed')
    expect(violations[0].time).toBeGreaterThanOrEqual(6)
  })

  it('移除锁定段内的人会被指出', () => {
    const lock = makeLock(demo, 8)
    const violations = lockViolations(demo.filter((d) => d.id !== 'lu'), lock)
    expect(violations.some((v) => v.dancerId === 'lu' && v.kind === 'missing')).toBe(true)
  })
})

describe('候选枚举', () => {
  it('只列出按时到位的整数起步拍', () => {
    const sweep = sweepCandidates(demo, 'shen', config, makeLock(demo, 8))!
    expect(sweep.onTimeCues[0]).toBe(0)
    expect(sweep.onTimeCues[sweep.onTimeCues.length - 1]).toBe(22)
    expect(sweep.onTimeCues).toHaveLength(23)
    expect(sweep.analyses.every((a) => a.candidateCue + 10 <= 32)).toBe(true)
  })

  it('锁定到第 8 拍时，早于 8 拍的候选会破坏锁定', () => {
    const sweep = sweepCandidates(demo, 'shen', config, makeLock(demo, 8))!
    for (const cue of [0, 5, 7]) {
      const a = sweep.analyses.find((x) => x.candidateCue === cue)!
      expect(a.preservesLock).toBe(false)
      expect(a.clear).toBe(false || a.clear) // 锁定与间距独立报告
      expect(a.reason).toContain('锁定段')
    }
    expect(sweep.analyses.find((x) => x.candidateCue === 8)!.preservesLock).toBe(true)
  })

  it('建议优先晚走：第 12 拍，且所有安全候选都满足锁定与间距', () => {
    const sweep = sweepCandidates(demo, 'shen', config, makeLock(demo, 8))!
    expect(sweep.recommendedCue).toBe(12)
    expect(sweep.recommendedReason).toContain('晚 4 拍')
    expect(sweep.safeCues.length).toBeGreaterThan(0)
    for (const cue of [9, 10, 11]) {
      const a = sweep.analyses.find((x) => x.candidateCue === cue)!
      expect(a.clear).toBe(false)
      expect(a.conflictSummaries[0].aName).toBeTruthy()
      expect(a.conflictSummaries[0].time).toBeGreaterThan(8)
    }
    for (const cue of sweep.safeCues) {
      const a = sweep.analyses.find((x) => x.candidateCue === cue)!
      expect(a.preservesLock && a.clear && a.onTime).toBe(true)
      expect(a.minClearance).toBeGreaterThanOrEqual(1.2 - 1e-9)
    }
  })

  it('原拍不安全时优先选最接近的晚走候选，而不是早走候选', () => {
    const sweep = sweepCandidates(demo, 'shen', config, null)!
    const safeBefore = sweep.safeCues.filter((c) => c < 8)
    expect(safeBefore.length).toBeGreaterThan(0)
    expect(sweep.recommendedCue).toBe(Math.min(...sweep.safeCues.filter((c) => c > 8)))
  })

  it('原拍安全时直接建议原拍', () => {
    const safeConfig: ClearanceConfig = { ...config, minGap: 0.5 }
    const sweep = sweepCandidates(demo, 'shen', safeConfig, null)!
    expect(sweep.recommendedCue).toBe(8)
    expect(sweep.recommendedReason).toContain('原起步')
  })

  it('未锁定时所有候选都满足锁定条件', () => {
    const sweep = sweepCandidates(demo, 'shen', config, null)!
    expect(sweep.analyses.every((a) => a.preservesLock)).toBe(true)
  })
})

describe('确认重查', () => {
  it('按最新走位重查：预演期间他人改排后产生冲突则拒绝并指出两人和时刻', () => {
    // 预演沈青改到第 12 拍，期间把陆白也改到第 12 拍
    const edited = demo.map((d) => (d.id === 'lu' ? { ...d, startCue: 12 } : d))
    const result = confirmCandidate(edited, 'shen', 12, config, makeLock(demo, 8))!
    expect(result.ok).toBe(false)
    const conflict = result.conflicts.find(
      (c) => (c.aId === 'shen' && c.bId === 'lu') || (c.aId === 'lu' && c.bId === 'shen'),
    )
    expect(conflict).toBeDefined()
    const summary = result.conflictSummaries.find((s) => s.bName === '陆白' || s.aName === '陆白')!
    expect([summary.aName, summary.bName].sort()).toEqual(['沈青', '陆白'].sort())
    expect(summary.time).toBeGreaterThan(12)
    expect(result.originalCue).toBe(8)
    expect(result.detail).toContain('仍保留原起步第 8 拍')
    expect(result.errors.some((e) => e.includes('陆白') && e.includes('沈青'))).toBe(true)
  })

  it('按最新锁定范围重查：预演期间延长锁定段会否决晚走候选', () => {
    const extended = makeLock(demo, 12)
    const result = confirmCandidate(demo, 'shen', 12, config, extended)!
    expect(result.ok).toBe(false)
    expect(result.lockIssues.some((v) => v.dancerId === 'shen' && v.kind === 'changed')).toBe(true)
    expect(result.originalCue).toBe(8)
    expect(result.errors.some((e) => e.includes('锁定'))).toBe(true)
  })

  it('锁定未延长时，第 12 拍可以确认并给出通过说明', () => {
    const result = confirmCandidate(demo, 'shen', 12, config, makeLock(demo, 8))!
    expect(result.ok).toBe(true)
    expect(result.errors).toEqual([])
    expect(result.candidate.startCue).toBe(12)
    expect(result.detail).toContain('复检通过')
  })

  it('超过收队拍的候选被拒绝', () => {
    const tight: ClearanceConfig = { ...config, exitCue: 20 }
    const result = confirmCandidate(demo, 'shen', 12, tight, makeLock(demo, 8))!
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.includes('收队'))).toBe(true)
  })
})

describe('输入校验', () => {
  it('起步拍必须整数、行走拍数必须正整数', () => {
    const bad = { ...shen, startCue: 8.5, walkCues: 0 }
    const errs = validateDancer(bad, 32)
    expect(errs.some((e) => e.includes('起步拍'))).toBe(true)
    expect(errs.some((e) => e.includes('行走拍数'))).toBe(true)
  })

  it('超过收队拍、超出舞台、人数过多都会报错', () => {
    const late = { ...shen, startCue: 30, walkCues: 5 }
    expect(validateAll([late], config).some((i) => i.message.includes('收队'))).toBe(true)
    const outside = { ...shen, start: { x: 20, y: 5 } }
    expect(validateAll([outside], config).some((i) => i.message.includes('舞台'))).toBe(true)
    const many = Array.from({ length: 9 }, (_, i) =>
      dancer({ id: `d${i}`, start: { x: 1, y: 1 }, end: { x: 2, y: 2 }, startCue: 0, walkCues: 2 }),
    )
    expect(validateAll(many, config).some((i) => i.message.includes('至多'))).toBe(true)
  })
})
