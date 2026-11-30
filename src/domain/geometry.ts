import type { DancerSpec, Point } from './types'

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

export function isPoint(value: unknown): value is Point {
  if (typeof value !== 'object' || value === null) return false
  const p = value as Record<string, unknown>
  return (
    typeof p.x === 'number' && Number.isFinite(p.x) &&
    typeof p.y === 'number' && Number.isFinite(p.y)
  )
}

/** 某人在时刻 t 的位置：起步前原地、匀速直线、到位后原地。 */
export function positionAt(d: DancerSpec, t: number): Point {
  if (d.walkCues <= 0) {
    // 防御：零步或异常数据直接回到终点，校验层会拦截这类输入。
    return t < d.startCue ? { ...d.start } : { ...d.end }
  }
  const arrival = d.startCue + d.walkCues
  if (t <= d.startCue) return { ...d.start }
  if (t >= arrival) return { ...d.end }
  const k = (t - d.startCue) / d.walkCues
  return {
    x: d.start.x + (d.end.x - d.start.x) * k,
    y: d.start.y + (d.end.y - d.start.y) * k,
  }
}

/** 两人在 [from, to] 上分段的连接点，用于精确比较轨迹。 */
export function segmentBreakpoints(d: DancerSpec, from: number, to: number): number[] {
  const out = [from, to]
  for (const cue of [d.startCue, d.startCue + d.walkCues]) {
    if (cue > from && cue < to) out.push(cue)
  }
  return out
}

export function arrivalCue(d: DancerSpec): number {
  return d.startCue + d.walkCues
}

export function validateDancer(d: DancerSpec, exitCue: number): string[] {
  const errs: string[] = []
  const label = d.name.trim() || d.id || '未命名'
  if (!d.id) errs.push('缺少舞者标识')
  if (!d.name.trim()) errs.push('姓名不能为空')
  if (!isPoint(d.start)) errs.push('起点坐标无效')
  else if (d.start.x < 0 || d.start.x > 16 || d.start.y < 0 || d.start.y > 10) {
    errs.push(`起点 (${d.start.x}, ${d.start.y}) 超出 16×10 的舞台范围`)
  }
  if (!isPoint(d.end)) errs.push('终点坐标无效')
  else if (d.end.x < 0 || d.end.x > 16 || d.end.y < 0 || d.end.y > 10) {
    errs.push(`终点 (${d.end.x}, ${d.end.y}) 超出 16×10 的舞台范围`)
  }
  if (!Number.isInteger(d.startCue) || d.startCue < 0) {
    errs.push('起步拍必须是非负整数')
  }
  if (!Number.isInteger(d.walkCues) || d.walkCues <= 0) {
    errs.push('行走拍数必须是正整数')
  }
  if (Number.isInteger(d.startCue) && Number.isInteger(d.walkCues) && d.walkCues > 0) {
    const arrival = d.startCue + d.walkCues
    if (arrival > exitCue) {
      errs.push(`到位拍为第 ${arrival} 拍，超过第 ${exitCue} 拍收队`)
    }
  }
  if (errs.length > 0 && !d.name.trim()) errs.unshift(`${label} 的数据不完整`)
  return errs
}
