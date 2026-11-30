<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { Conflict, DancerSpec } from '../domain/types'
import { arrivalCue } from '../domain/geometry'

const props = defineProps<{
  roster: DancerSpec[]
  baseRoster: DancerSpec[]
  colors: Record<string, string>
  cue: number
  exitCue: number
  lockedThrough: number
  conflicts: Conflict[]
  preview: { dancerId: string; candidateCue: number } | null
}>()

const emit = defineEmits<{
  (e: 'update:cue', cue: number): void
  (e: 'select', id: string): void
}>()

const track = ref<HTMLElement | null>(null)
const dragging = ref(false)
const playing = ref(false)
let raf = 0
let last = 0

const pct = (t: number) => `${(Math.min(props.exitCue, Math.max(0, t)) / props.exitCue) * 100}%`
const widthPct = (walk: number) => `${(Math.min(walk, props.exitCue) / props.exitCue) * 100}%`

const rulerTicks = computed(() => {
  const step = props.exitCue <= 16 ? 2 : 4
  const ticks: number[] = []
  for (let t = 0; t <= props.exitCue; t += step) ticks.push(t)
  if (ticks[ticks.length - 1] !== props.exitCue) ticks.push(props.exitCue)
  return ticks
})

const lockPct = computed(() =>
  props.lockedThrough >= 0 ? (Math.min(props.lockedThrough, props.exitCue) / props.exitCue) * 100 : 0,
)

const lanes = computed(() =>
  props.roster.map((d) => {
    const base = props.baseRoster.find((b) => b.id === d.id)
    const isTarget = props.preview?.dancerId === d.id
    const ghostStart = isTarget && base ? base.startCue : null
    const ghostWalk = isTarget && base ? base.walkCues : null
    return {
      id: d.id,
      name: d.name,
      color: props.colors[d.id] ?? '#e8b04b',
      startCue: d.startCue,
      walkCues: d.walkCues,
      arrival: arrivalCue(d),
      selected: isTarget,
      ghostStart,
      ghostWalk,
    }
  }),
)

const conflictMarks = computed(() =>
  props.conflicts.slice(0, 12).map((c) => ({
    ...c,
    left: pct(c.time),
  })),
)

function cueFromClientX(clientX: number): number {
  const el = track.value
  if (!el) return 0
  const rect = el.getBoundingClientRect()
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  return Math.round(ratio * props.exitCue * 20) / 20
}

function onPointerDown(e: PointerEvent) {
  stopPlayback()
  dragging.value = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  emit('update:cue', cueFromClientX(e.clientX))
}

function onPointerMove(e: PointerEvent) {
  if (!dragging.value) return
  emit('update:cue', cueFromClientX(e.clientX))
}

function onPointerUp(e: PointerEvent) {
  if (!dragging.value) return
  dragging.value = false
  ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
}

function onKey(e: KeyboardEvent) {
  const big = e.shiftKey ? 2 : 0.5
  let next: number | null = null
  if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = props.cue - big
  else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = props.cue + big
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = props.exitCue
  else if (e.key === ' ') {
    e.preventDefault()
    togglePlay()
    return
  }
  if (next === null) return
  e.preventDefault()
  stopPlayback()
  emit('update:cue', Math.min(props.exitCue, Math.max(0, Math.round(next * 20) / 20)))
}

function stopPlayback() {
  playing.value = false
  if (raf) cancelAnimationFrame(raf)
  raf = 0
}

function step(dt: number) {
  if (!playing.value) return
  const next = props.cue + dt * 1.8
  if (next >= props.exitCue) {
    emit('update:cue', props.exitCue)
    playing.value = false
    return
  }
  emit('update:cue', Math.round(next * 100) / 100)
  raf = requestAnimationFrame(step)
}

function togglePlay() {
  if (playing.value) {
    stopPlayback()
    return
  }
  if (props.cue >= props.exitCue) emit('update:cue', 0)
  playing.value = true
  last = performance.now()
  raf = requestAnimationFrame(() => {
    const now = performance.now()
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    step(dt)
    if (playing.value) {
      raf = requestAnimationFrame(function loop() {
        const t = performance.now()
        const d = Math.min(0.1, (t - last) / 1000)
        last = t
        step(d)
        if (playing.value) raf = requestAnimationFrame(loop)
      })
    }
  })
}

onBeforeUnmount(stopPlayback)

const cueLabel = computed(() => {
  const r = Math.round(props.cue * 20) / 20
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0$/, '')
})
</script>

<template>
  <section class="timeline panel" aria-label="拍轴">
    <header class="tl-head">
      <div>
        <p class="eyebrow">CUE AXIS · 0 – {{ exitCue }}</p>
        <h2>拍轴与走位窗口</h2>
      </div>
      <div class="tl-controls">
        <button type="button" class="round" aria-label="回到第 0 拍" @click="stopPlayback(); emit('update:cue', 0)">⟲</button>
        <button
          type="button"
          class="round play"
          :aria-label="playing ? '暂停' : '播放'"
          @click="togglePlay"
        >
          {{ playing ? '❚❚' : '▶' }}
        </button>
        <span class="cue-readout" data-testid="cue-readout">第 {{ cueLabel }} 拍</span>
      </div>
    </header>

    <div
      ref="track"
      class="track"
      role="slider"
      tabindex="0"
      :aria-valuemin="0"
      :aria-valuemax="exitCue"
      :aria-valuenow="cue"
      aria-label="拖动查看站位"
      data-testid="cue-track"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @keydown="onKey"
    >
      <div class="ruler">
        <span
          v-for="t in rulerTicks"
          :key="`tick-${t}`"
          class="tick"
          :style="{ left: `${(t / exitCue) * 100}%` }"
        >
          {{ t }}
        </span>
      </div>

      <div class="lanes">
        <div
          v-if="lockedThrough >= 0"
          class="lock-zone"
          :style="{ width: `${lockPct}%` }"
          :title="`锁定段：第 0 – ${lockedThrough} 拍`"
        >
          <span class="lock-tag">锁定</span>
        </div>
        <div
          v-for="lane in lanes"
          :key="lane.id"
          class="lane"
          :class="{ target: lane.selected }"
          @click.stop="emit('select', lane.id)"
        >
          <span class="lane-name">{{ lane.name }}</span>
          <div class="lane-rail">
            <div
              v-if="lane.ghostStart !== null"
              class="bar ghost"
              :style="{ left: pct(lane.ghostStart), width: widthPct(lane.ghostWalk ?? 0), borderColor: lane.color }"
            />
            <div
              class="bar"
              :style="{
                left: pct(lane.startCue),
                width: widthPct(lane.walkCues),
                background: lane.color,
              }"
            />
            <span class="arrival-tick" :style="{ left: pct(lane.arrival) }" />
          </div>
        </div>
      </div>

      <span
        v-for="(c, i) in conflictMarks"
        :key="`conflict-${i}`"
        class="conflict-flag"
        :style="{ left: c.left }"
        :title="`冲突 @ 第 ${c.time.toFixed(2)} 拍`"
      />

      <div class="playhead" :style="{ left: `${(Math.min(cue, exitCue) / exitCue) * 100}%` }">
        <span class="playhead-cap" />
      </div>
    </div>

    <footer class="tl-foot">
      <span><i class="key">拖动</i> 拍轴或按 ← → 查看站位</span>
      <span><i class="key">锁定</i> 段为已定正式走位（第 0 – {{ lockedThrough >= 0 ? lockedThrough : '—' }} 拍）</span>
      <span>色条 = 行走窗口；虚线 = 试换前窗口；红旗 = 冲突时刻</span>
    </footer>
  </section>
</template>

<style scoped>
.panel {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 16px 20px 14px;
  box-shadow: var(--shadow);
}
.tl-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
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
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0.04em;
}
.tl-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}
.round {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}
.round:hover {
  border-color: var(--line-strong);
}
.round.play {
  background: rgba(232, 176, 75, 0.12);
  border-color: rgba(232, 176, 75, 0.4);
  color: #e9c37d;
}
.cue-readout {
  min-width: 86px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  color: var(--text);
}
.track {
  position: relative;
  padding: 22px 0 26px;
  cursor: ew-resize;
  touch-action: none;
  outline: none;
  user-select: none;
}
.track:focus-visible {
  box-shadow: 0 0 0 2px rgba(232, 176, 75, 0.4);
  border-radius: 8px;
}
.ruler {
  position: relative;
  height: 16px;
  margin: 0 0 4px;
  border-top: 1px solid var(--line);
}
.tick {
  position: absolute;
  top: 2px;
  transform: translateX(-50%);
  font-size: 9.5px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.tick::before {
  content: '';
  position: absolute;
  left: 50%;
  top: -6px;
  width: 1px;
  height: 5px;
  background: var(--line-strong);
}
.lanes {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px 0;
}
.lock-zone {
  position: absolute;
  inset: 0 auto 0 0;
  background: rgba(216, 196, 143, 0.07);
  border-right: 1px dashed rgba(216, 196, 143, 0.45);
  pointer-events: none;
  border-radius: 4px 0 0 4px;
}
.lock-tag {
  position: absolute;
  top: -2px;
  right: 6px;
  font-size: 9px;
  letter-spacing: 0.14em;
  color: #d8c48f;
  opacity: 0.8;
}
.lane {
  display: grid;
  grid-template-columns: 52px 1fr;
  gap: 8px;
  align-items: center;
  height: 20px;
  cursor: pointer;
  position: relative;
  z-index: 1;
}
.lane:hover .lane-name {
  color: var(--text);
}
.lane-name {
  font-size: 10.5px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: color 0.15s;
}
.lane-rail {
  position: relative;
  height: 12px;
  background: rgba(255, 255, 255, 0.025);
  border-radius: 3px;
}
.bar {
  position: absolute;
  top: 2px;
  height: 8px;
  border-radius: 4px;
  min-width: 3px;
  opacity: 0.8;
}
.bar.ghost {
  top: 0;
  height: 12px;
  background: transparent;
  border: 1px dashed;
  opacity: 0.6;
}
.lane.target .bar:not(.ghost) {
  opacity: 1;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35);
}
.arrival-tick {
  position: absolute;
  top: -1px;
  width: 2px;
  height: 14px;
  background: rgba(255, 255, 255, 0.28);
  transform: translateX(-1px);
}
.conflict-flag {
  position: absolute;
  bottom: 19px;
  width: 0;
  height: 0;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-bottom: 7px solid #f07a63;
  transform: translateX(-4px);
  z-index: 2;
  pointer-events: none;
}
.playhead {
  position: absolute;
  top: 12px;
  bottom: 18px;
  width: 1.5px;
  background: #efe6cd;
  pointer-events: none;
  z-index: 3;
  box-shadow: 0 0 8px rgba(239, 230, 205, 0.4);
}
.playhead-cap {
  position: absolute;
  top: -6px;
  left: -4px;
  width: 9.5px;
  height: 9.5px;
  border-radius: 50%;
  background: #efe6cd;
}
.tl-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  font-size: 10.5px;
  color: var(--muted);
  border-top: 1px solid var(--line);
  padding-top: 8px;
  line-height: 1.5;
}
.key {
  font-style: normal;
  color: #cdbf9c;
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 0 4px;
  margin-right: 3px;
  font-size: 9.5px;
}
</style>
