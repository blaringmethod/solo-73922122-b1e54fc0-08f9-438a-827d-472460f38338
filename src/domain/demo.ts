// 演示阵容：一支 6 人小队在全场换位。
// 沈青与陆白在第 13 拍附近迎面交叉，适合用于「让一人晚几拍走」的场景。
import type { DancerSpec } from './types'

export const STAGE_WIDTH = 16
export const STAGE_HEIGHT = 10

export function demoDancers(): DancerSpec[] {
  return [
    { id: 'shen', name: '沈青', start: { x: 1, y: 5 }, end: { x: 15, y: 5 }, startCue: 8, walkCues: 10 },
    { id: 'lu', name: '陆白', start: { x: 8, y: 1 }, end: { x: 8, y: 7 }, startCue: 8, walkCues: 10 },
    { id: 'zhou', name: '周雨', start: { x: 3, y: 8 }, end: { x: 3, y: 2 }, startCue: 2, walkCues: 7 },
    { id: 'jiang', name: '江晚', start: { x: 13, y: 2 }, end: { x: 13, y: 7 }, startCue: 4, walkCues: 8 },
    { id: 'gu', name: '顾弦', start: { x: 2, y: 0 }, end: { x: 12, y: 0 }, startCue: 10, walkCues: 8 },
    { id: 'li', name: '黎声', start: { x: 14, y: 9.2 }, end: { x: 5, y: 9.2 }, startCue: 12, walkCues: 9 },
  ]
}
