<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Conflict, DancerSpec, Point } from '../domain/types'
import { positionAt, dist } from '../domain/geometry'
import { STAGE_HEIGHT, STAGE_WIDTH } from '../domain/demo'

const props = defineProps<{
  roster: DancerSpec[]
  baseRoster: DancerSpec[]
  colors: Record<string, string>
  cue: number
  minGap: number
  lockedThrough: number
  preview: { dancerId: string; candidateCue: number } | null
  focusConflict: Conflict | null
}>()

const showGap = ref(false)
const label = computed(() => (showGap.value ? '隐藏间距圈' : '显示间距圈'))

const PAD = 34
const W = 820
const H = 548
const INNER_W = W - PAD * 2
const INNER_H = H - PAD * 2
const SCALE = Math.min(INNER_W / STAGE_WIDTH, INNER_H / STAGE_HEIGHT)
const OFFSET_X = PAD + (INNER_W - STAGE_WIDTH * SCALE) / 2
const OFFSET_Y = PAD + (INNER_H - STAGE_HEIGHT * SCALE) / 2

function sx(p: Point): number {
  return OFFSET_X + p.x * SCALE
}
function sy(p: Point): number {
  return OFFSET_Y + (STAGE_HEIGHT - p.y) * SCALE
}

const gridLines = computed(() => {
  const xs: number[] = []
  for (let x = 1; x < STAGE_WIDTH; x++) xs.push(x)
  const ys: number[] = []
  for (let y = 1; y < STAGE_HEIGHT; y++) ys.push(y)
  return { xs, ys }
})

interface Mark {
  id: string
  name: string
  color: string
  pos: Point
  state: 'waiting' | 'moving' | 'arrived'
  isPreviewTarget: boolean
  ghost: Point | null
}

const marks = computed<Mark[]>(() =>
  props.roster.map((d) => {
    const pos = positionAt(d, props.cue)
    let state: Mark['state'] = 'waiting'
    if (props.cue >= d.startCue + d.walkCues - 1e-9) state = 'arrived'
    else if (props.cue > d.startCue + 1e-9) state = 'moving'
    const isPreviewTarget = props.preview?.dancerId === d.id
    let ghost: Point | null = null
    if (isPreviewTarget) {
      const base = props.baseRoster.find((b) => b.id === d.id)
      if (base) ghost = positionAt(base, props.cue)
    }
    return {
      id: d.id,
      name: d.name,
      color: props.colors[d.id] ?? '#e8b04b',
      pos,
      state,
      isPreviewTarget,
      ghost,
    }
  }),
)

const paths = computed(() =>
  props.roster.map((d) => {
    const isPreviewTarget = props.preview?.dancerId === d.id
    return {
      id: d.id,
      name: d.name,
      color: props.colors[d.id] ?? '#e8b04b',
      from: d.start,
      to: d.end,
      isPreviewTarget,
      x1: sx(d.start),
      y1: sy(d.start),
      x2: sx(d.end),
      y2: sy(d.end),
    }
  }),
)

const conflictLine = computed(() => {
  const c = props.focusConflict
  if (!c) return null
  const a = props.roster.find((d) => d.id === c.aId)
  const b = props.roster.find((d) => d.id === c.bId)
  if (!a || !b) return null
  const pa = positionAt(a, c.time)
  const pb = positionAt(b, c.time)
  return {
    x1: sx(pa),
    y1: sy(pa),
    x2: sx(pb),
    y2: sy(pb),
    distance: dist(pa, pb),
    time: c.time,
    aName: a.name,
    bName: b.name,
    labelX: (sx(pa) + sx(pb)) / 2,
    labelY: (sy(pa) + sy(pb)) / 2 - 10,
  }
})

const cueFixed = computed(() => (Math.round(props.cue * 100) / 100).toFixed(2).replace(/\.00$/, '').replace(/0$/, ''))
const lockLabel = computed(() =>
  props.lockedThrough >= 0 ? `正式走位已锁至第 ${props.lockedThrough} 拍` : '尚未锁定正式走位',
)
</script>

<template>
  <section class="stage-panel" aria-label="舞台站位">
    <header class="stage-head">
      <div>
        <p class="eyebrow">STAGE · 16 × 10 m</p>
        <h2>第 <span class="cue-num">{{ cueFixed }}</span> 拍站位</h2>
      </div>
      <div class="stage-badges">
        <span class="badge" :class="{ locked: lockedThrough >= 0 }">{{ lockLabel }}</span>
        <span class="badge">最小间距 {{ minGap.toFixed(2) }} m</span>
        <button
          type="button"
          class="badge toggle"
          :aria-pressed="showGap"
          @click="showGap = !showGap"
        >
          {{ label }}
        </button>
      </div>
    </header>

    <svg
      class="stage"
      :viewBox="`0 0 ${W} ${H}`"
      role="img"
      aria-label="舞台走位图，显示每位舞者当前时刻的位置与完整路线"
    >
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
        </marker>
        <pattern id="grid-fine" width="10" height="10" patternUnits="userSpaceOnUse">
          <path d="M 10 0 L 0 0 0 10" fill="none" stroke="rgba(232, 226, 205, 0.05)" stroke-width="1" />
        </pattern>
      </defs>

      <rect
        :x="OFFSET_X"
        :y="OFFSET_Y"
        :width="STAGE_WIDTH * SCALE"
        :height="STAGE_HEIGHT * SCALE"
        class="floor"
        rx="3"
      />
      <rect
        :x="OFFSET_X"
        :y="OFFSET_Y"
        :width="STAGE_WIDTH * SCALE"
        :height="STAGE_HEIGHT * SCALE"
        fill="url(#grid-fine)"
        rx="3"
      />
      <g class="grid">
        <line
          v-for="x in gridLines.xs"
          :key="`gx-${x}`"
          :x1="OFFSET_X + x * SCALE"
          :x2="OFFSET_X + x * SCALE"
          :y1="OFFSET_Y"
          :y2="OFFSET_Y + STAGE_HEIGHT * SCALE"
        />
        <line
          v-for="y in gridLines.ys"
          :key="`gy-${y}`"
          :x1="OFFSET_X"
          :x2="OFFSET_X + STAGE_WIDTH * SCALE"
          :y1="OFFSET_Y + (STAGE_HEIGHT - y) * SCALE"
          :y2="OFFSET_Y + (STAGE_HEIGHT - y) * SCALE"
        />
      </g>

      <g class="direction-labels">
        <text :x="OFFSET_X" :y="OFFSET_Y - 12">上场侧 · 观众左</text>
        <text :x="OFFSET_X + STAGE_WIDTH * SCALE" :y="OFFSET_Y - 12" text-anchor="end">下场侧 · 观众右</text>
      </g>

      <g class="paths">
        <g v-for="p in paths" :key="`path-${p.id}`" :style="{ color: p.color }">
          <line
            :x1="p.x1"
            :y1="p.y1"
            :x2="p.x2"
            :y2="p.y2"
            class="path-line"
            :class="{ preview: p.isPreviewTarget }"
            marker-end="url(#arrow)"
          />
          <circle :cx="p.x1" :cy="p.y1" r="5" class="path-start" />
          <rect :x="p.x2 - 4.5" :y="p.y2 - 4.5" width="9" height="9" rx="1.5" class="path-end" />
        </g>
      </g>

      <g v-if="showGap" class="gap-rings">
        <circle
          v-for="m in marks"
          :key="`gap-${m.id}`"
          :cx="sx(m.pos)"
          :cy="sy(m.pos)"
          :r="minGap * SCALE"
          class="gap-ring"
        />
      </g>

      <g v-if="conflictLine" class="conflict-line">
        <line
          :x1="conflictLine.x1"
          :y1="conflictLine.y1"
          :x2="conflictLine.x2"
          :y2="conflictLine.y2"
        />
        <text :x="conflictLine.labelX" :y="conflictLine.labelY" text-anchor="middle">
          {{ conflictLine.aName }} × {{ conflictLine.bName }} · {{ conflictLine.distance.toFixed(2) }} m @ 第 {{ conflictLine.time.toFixed(2) }} 拍
        </text>
      </g>

      <g class="dancers">
        <g v-for="m in marks" :key="`mark-${m.id}`">
          <g v-if="m.ghost" class="ghost" :transform="`translate(${sx(m.ghost)}, ${sy(m.ghost)})`">
            <circle r="15" />
            <text y="4" text-anchor="middle">原</text>
          </g>
          <g :transform="`translate(${sx(m.pos)}, ${sy(m.pos)})`" :class="{ 'preview-target': m.isPreviewTarget }">
            <circle r="17" class="halo" :style="{ fill: m.color }" />
            <circle r="11" class="dot" :style="{ fill: m.color }" />
            <text y="4" text-anchor="middle" class="dot-label">{{ m.name.slice(0, 1) }}</text>
            <g class="tag" :transform="`translate(0, ${-26})`">
              <rect x="-37" y="-15" width="74" height="20" rx="10" />
              <text y="-1" text-anchor="middle">{{ m.name }}</text>
            </g>
            <text y="35" text-anchor="middle" class="state-label">
              {{ m.state === 'moving' ? '行进中' : m.state === 'arrived' ? '已到位' : '原地等' }}
            </text>
          </g>
        </g>
      </g>

      <g class="axis-caption">
        <text :x="OFFSET_X" :y="OFFSET_Y + STAGE_HEIGHT * SCALE + 26">0 m</text>
        <text :x="OFFSET_X + STAGE_WIDTH * SCALE" :y="OFFSET_Y + STAGE_HEIGHT * SCALE + 26" text-anchor="end">
          {{ STAGE_WIDTH }} m
        </text>
      </g>
    </svg>

    <p class="stage-foot">
      实线为正式路线，虚线为该舞者的试换路线；「原」标记为试换前的站位。间距圆半径 = 最小间距。
    </p>
  </section>
</template>

<style scoped>
.stage-panel {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 18px 20px 12px;
  box-shadow: var(--shadow);
}
.stage-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}
.eyebrow {
  margin: 0 0 2px;
  font-size: 11px;
  letter-spacing: 0.18em;
  color: var(--muted);
}
h2 {
  margin: 0;
  font-family: var(--display);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.04em;
}
.cue-num {
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}
.stage-badges {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.badge {
  font-size: 11.5px;
  padding: 4px 9px;
  border-radius: 999px;
  border: 1px solid var(--line);
  color: var(--muted);
  background: rgba(255, 255, 255, 0.02);
  white-space: nowrap;
}
.badge.toggle {
  cursor: pointer;
  font-family: inherit;
}
.badge.toggle:hover {
  color: var(--text);
  border-color: var(--line-strong);
}
.badge.locked {
  color: #d8c48f;
  border-color: rgba(216, 196, 143, 0.4);
  background: rgba(216, 196, 143, 0.08);
}
.stage {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 820 / 548;
}
.floor {
  fill: #1a2420;
  stroke: rgba(232, 226, 205, 0.18);
  stroke-width: 1.5;
}
.grid line {
  stroke: rgba(232, 226, 205, 0.09);
  stroke-width: 1;
}
.direction-labels text,
.axis-caption text {
  font-size: 10px;
  fill: var(--muted);
  letter-spacing: 0.08em;
}
.path-line {
  stroke: currentColor;
  stroke-width: 3;
  opacity: 0.32;
  stroke-linecap: round;
}
.path-line.preview {
  opacity: 0.85;
  stroke-dasharray: 7 6;
}
.path-start {
  fill: #1a2420;
  stroke: currentColor;
  stroke-width: 2;
  opacity: 0.7;
}
.path-end {
  fill: currentColor;
  opacity: 0.7;
}
.gap-ring {
  fill: none;
  stroke: rgba(232, 226, 205, 0.15);
  stroke-width: 1.2;
  stroke-dasharray: 4 5;
}
.conflict-line line {
  stroke: #f07a63;
  stroke-width: 2.5;
  stroke-dasharray: 5 4;
}
.conflict-line text {
  fill: #ffb2a2;
  font-size: 11px;
  paint-order: stroke;
  stroke: #121815;
  stroke-width: 4px;
  stroke-linejoin: round;
}
.dancers .halo {
  opacity: 0.18;
}
.dancers .dot {
  stroke: #101613;
  stroke-width: 1.5;
}
.dot-label {
  font-size: 10px;
  font-weight: 700;
  fill: #11170f;
}
.tag rect {
  fill: rgba(14, 20, 17, 0.88);
  stroke: rgba(232, 226, 205, 0.18);
}
.tag text {
  font-size: 10.5px;
  fill: #efe9d8;
}
.state-label {
  font-size: 9px;
  fill: var(--muted);
  letter-spacing: 0.12em;
}
.ghost circle {
  fill: none;
  stroke: rgba(232, 226, 205, 0.55);
  stroke-dasharray: 3 3;
  stroke-width: 1.5;
}
.ghost text {
  font-size: 10px;
  fill: rgba(232, 226, 205, 0.75);
}
.preview-target .dot {
  stroke: #ffe9b8;
  stroke-width: 2.5;
}
.stage-foot {
  margin: 6px 2px 0;
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.6;
}
</style>
