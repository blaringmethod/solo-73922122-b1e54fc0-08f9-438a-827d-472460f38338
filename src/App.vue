<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import StageView from './components/StageView.vue'
import RosterEditor from './components/RosterEditor.vue'
import TimelinePanel from './components/TimelinePanel.vue'
import SwapPanel from './components/SwapPanel.vue'
import InspectorPanel from './components/InspectorPanel.vue'
import {
  DEFAULT_CONFIG,
  SweepRunner,
  checkSchedule,
  cloneDancers,
  confirmCandidate,
  makeLock,
  makeSweepContext,
  planSweep,
  validateAll,
} from './domain/engine'
import type { ConfirmationResult, ProgressiveSweep } from './domain/engine'
import type { ClearanceConfig, Conflict, DancerSpec, LockSnapshot, Point } from './domain/types'
import { demoDancers } from './domain/demo'

const colors = ref<Record<string, string>>({})
const palette = ['#e8b04b', '#6fc2b4', '#e2866b', '#9aaee8', '#c6a0dd', '#8fbf74', '#e6d26f', '#dd8fb3']

function assignColors(list: DancerSpec[]) {
  const next: Record<string, string> = {}
  list.forEach((d, i) => {
    next[d.id] = palette[i % palette.length]
  })
  colors.value = next
}

function loadDemo() {
  const list = demoDancers()
  dancers.value = list
  assignColors(list)
  selectedId.value = 'shen'
  activeCandidate.value = null
  preview.value = null
  confirmation.value = null
  lock.value = null
  cue.value = 8
}

const dancers = ref<DancerSpec[]>([])
const config = ref<ClearanceConfig>({ ...DEFAULT_CONFIG })
const lock = ref<LockSnapshot | null>(null)
const selectedId = ref('')
const cue = ref(0)
const activeCandidate = ref<number | null>(null)
const preview = ref<{ dancerId: string; candidateCue: number } | null>(null)
const confirmation = ref<ConfirmationResult | null>(null)
const focusConflict = ref<Conflict | null>(null)

loadDemo()

const selectedDancer = computed(() => dancers.value.find((d) => d.id === selectedId.value) ?? null)

/** 预演时把候选套到当前阵容上形成「预演阵容」；正式数据不动。 */
const previewRoster = computed<DancerSpec[]>(() => {
  if (!preview.value) return dancers.value
  return dancers.value.map((d) =>
    d.id === preview.value!.dancerId ? { ...d, startCue: preview.value!.candidateCue } : d,
  )
})

const activeRoster = computed(() => previewRoster.value)

const baseCheck = computed(() => checkSchedule(dancers.value, config.value))
const previewCheck = computed(() => checkSchedule(previewRoster.value, config.value))
const currentCheck = computed(() => (preview.value ? previewCheck.value : baseCheck.value))

const formalIssues = computed(() => validateAll(dancers.value, config.value))
const issues = computed(() => validateAll(previewRoster.value, config.value))
const validationErrors = computed(() =>
  issues.value.filter((i) => i.scope === 'config' || i.scope === 'dancer'),
)
const canCompute = computed(
  () =>
    formalIssues.value.length === 0 &&
    Number.isInteger(config.value.exitCue) &&
    config.value.exitCue >= 1 &&
    config.value.exitCue <= 32,
)

const sweepBlockedReason = computed(() => {
  if (formalIssues.value.length > 0) {
    return formalIssues.value[0].message
  }
  return ''
})

/**
 * 渐进候选表：逐拍核验，建议一开放即可预演，未查的拍显示待查。
 * 核验分片让出事件循环，等待期间可继续拖拍轴、改排。
 */
const sweep = ref<ProgressiveSweep | null>(null)
let sweepRunner: SweepRunner | null = null

/** 测试钩子：?sweepPace=毫秒 可放慢每拍核验节奏，便于实测「全表未齐」状态。 */
const sweepPace = (() => {
  const raw = new URLSearchParams(window.location.search).get('sweepPace')
  const v = raw === null ? 0 : Number(raw)
  return Number.isFinite(v) && v > 0 ? Math.min(v, 2000) : 0
})()

function rebuildSweep() {
  // 阵容、设置、锁段或试换对象有变：撤下旧候选，停止旧轮尚未开始的核验。
  sweepRunner?.cancel()
  sweepRunner = null
  sweep.value = null
  if (!selectedDancer.value || !canCompute.value) return
  // 一轮之内以快照为准；此后再有改动会触发新一轮，本轮迟到结果自然作废。
  const snapshot = cloneDancers(dancers.value)
  const cfg: ClearanceConfig = { ...config.value }
  const lk: LockSnapshot | null = lock.value
    ? { throughCue: lock.value.throughCue, specs: cloneDancers(lock.value.specs) }
    : null
  const plan = planSweep(snapshot, selectedId.value, cfg)
  if (!plan) return
  const ctx = makeSweepContext(snapshot, selectedId.value, cfg, lk)
  if (!ctx) return
  const runner = new SweepRunner(
    ctx,
    plan,
    (view) => {
      // 只接受当前轮的结果；旧轮 emit 不会到达这里（cancel 后不再 emit）。
      if (sweepRunner === runner) sweep.value = view
    },
    (step) => {
      window.setTimeout(step, sweepPace)
    },
  )
  sweepRunner = runner
  runner.start()
}

watch([dancers, config, lock, selectedId], rebuildSweep, { immediate: true })
onBeforeUnmount(() => sweepRunner?.cancel())

watch(selectedId, () => {
  // 跨人查看时保留预演；切回预演对象则恢复其候选高亮。
  const existing = preview.value?.dancerId === selectedId.value ? preview.value.candidateCue : null
  activeCandidate.value = existing
  if (existing === null) confirmation.value = null
})

function updateDancer(id: string, patch: Partial<DancerSpec>) {
  dancers.value = dancers.value.map((d) => (d.id === id ? { ...d, ...patch } : d))
  if (id === preview.value?.dancerId && patch.startCue !== undefined) {
    const next = patch.startCue
    if (next !== preview.value.candidateCue) {
      preview.value = null
      activeCandidate.value = null
    }
  }
  confirmation.value = null
}

function updatePoint(id: string, which: 'start' | 'end', axis: 'x' | 'y', value: number) {
  dancers.value = dancers.value.map((d) => {
    if (d.id !== id) return d
    const point: Point = { ...d[which], [axis]: value }
    return { ...d, [which]: point }
  })
  if (id === preview.value?.dancerId) {
    preview.value = null
    activeCandidate.value = null
  }
  confirmation.value = null
}

function addDancer() {
  if (dancers.value.length >= 8) return
  const id = `d${Date.now().toString(36)}`
  const n = dancers.value.length
  const name = `舞者${n + 1}`
  const dancer: DancerSpec = {
    id,
    name,
    start: { x: Math.min(15, 2 + n * 1.5), y: 2 },
    end: { x: Math.min(15, 2 + n * 1.5), y: 8 },
    startCue: 8,
    walkCues: 8,
  }
  dancers.value = [...dancers.value, dancer]
  assignColors(dancers.value)
  selectedId.value = id
  confirmation.value = null
}

function removeDancer(id: string) {
  if (dancers.value.length <= 1) return
  dancers.value = dancers.value.filter((d) => d.id !== id)
  assignColors(dancers.value)
  if (preview.value?.dancerId === id) {
    preview.value = null
    activeCandidate.value = null
  }
  if (selectedId.value === id) selectedId.value = dancers.value[0]?.id ?? ''
  confirmation.value = null
}

function updateConfig(patch: Partial<ClearanceConfig>) {
  config.value = { ...config.value, ...patch }
  if (patch.exitCue !== undefined && Number.isInteger(patch.exitCue)) {
    if (lock.value && lock.value.throughCue > patch.exitCue) {
      lock.value = { ...lock.value, throughCue: patch.exitCue }
    }
  }
  confirmation.value = null
}

function applyLock(throughCue: number) {
  if (!Number.isInteger(throughCue) || throughCue < 0 || throughCue > config.value.exitCue) return
  // 锁定以「正式走位」为准；若正在预演，正式走位仍是未套用候选的版本。
  lock.value = makeLock(dancers.value, throughCue)
  confirmation.value = null
}

function lockCurrentBeat() {
  applyLock(Math.max(0, Math.min(config.value.exitCue, Math.floor(cue.value))))
}

function extendLock(throughCue: number) {
  if (!lock.value) {
    applyLock(throughCue)
    return
  }
  if (!Number.isInteger(throughCue) || throughCue <= lock.value.throughCue) return
  if (throughCue > config.value.exitCue) return
  lock.value = { ...lock.value, throughCue }
  confirmation.value = null
}

function unlock() {
  lock.value = null
  confirmation.value = null
}

function selectCandidate(c: number) {
  activeCandidate.value = c
  confirmation.value = null
}

function startPreview(c: number) {
  if (!selectedDancer.value) return
  // 未查的拍暂不能预演：候选必须已在当前轮核验出结论。
  const verified = sweep.value?.analyses.some((a) => a.candidateCue === c)
  if (!verified) return
  preview.value = { dancerId: selectedDancer.value.id, candidateCue: c }
  activeCandidate.value = c
  confirmation.value = null
  cue.value = Math.min(config.value.exitCue, Math.max(0, c))
}

function cancelPreview() {
  preview.value = null
  confirmation.value = null
  activeCandidate.value = null
}

function confirmPreview() {
  if (!preview.value) return
  const result = confirmCandidate(
    dancers.value,
    preview.value.dancerId,
    preview.value.candidateCue,
    config.value,
    lock.value,
  )
  if (!result) return
  confirmation.value = result
  if (result.ok) {
    dancers.value = dancers.value.map((d) =>
      d.id === result.candidate.id ? { ...d, startCue: result.candidate.startCue } : d,
    )
    preview.value = null
    activeCandidate.value = result.candidate.startCue
  } else {
    // 退回：保留原起步拍，不套用候选。
    preview.value = null
    activeCandidate.value = result.candidate.startCue
  }
}

</script>

<template>
  <div class="app">
    <header class="masthead">
      <div class="brand">
        <div class="mark" aria-hidden="true">
          <span /><span /><span />
        </div>
        <div>
          <p class="kicker">群舞换位 · 试排台</p>
          <h1>让一位舞者晚几拍走，能不能避开迎面的人？</h1>
        </div>
      </div>
      <p class="lede">
        录入至多 8 人的起终点与步拍，锁定已定的正式走位，逐拍试换起步拍；
        全程连续核验最小间距，预演确认后才会改动排期。
      </p>
    </header>

    <main class="layout">
      <div class="left">
        <StageView
          :roster="activeRoster"
          :base-roster="dancers"
          :colors="colors"
          :cue="cue"
          :min-gap="config.minGap"
          :locked-through="lock?.throughCue ?? -1"
          :preview="preview"
          :focus-conflict="focusConflict"
        />
        <TimelinePanel
          :roster="activeRoster"
          :base-roster="dancers"
          :colors="colors"
          :cue="cue"
          :exit-cue="config.exitCue"
          :locked-through="lock?.throughCue ?? -1"
          :conflicts="currentCheck.conflicts"
          :preview="preview"
          @update:cue="cue = $event"
          @select="selectedId = $event"
        />
      </div>

      <div class="right">
        <RosterEditor
          :dancers="dancers"
          :colors="colors"
          :selected-id="selectedId"
          :locked-through="lock?.throughCue ?? -1"
          @update="updateDancer"
          @update-point="updatePoint"
          @select="selectedId = $event"
          @add="addDancer"
          @remove="removeDancer"
          @reset="loadDemo"
        />
        <SwapPanel
          :dancers="dancers"
          :selected-id="selectedId"
          :sweep="sweep"
          :active-candidate="activeCandidate"
          :previewing="Boolean(preview)"
          :confirmation="confirmation"
          :locked-through="lock?.throughCue ?? -1"
          :exit-cue="config.exitCue"
          :colors="colors"
          :validating="false"
          :blocked-reason="sweepBlockedReason"
          @select-dancer="selectedId = $event"
          @select-candidate="selectCandidate"
          @preview="startPreview"
          @confirm="confirmPreview"
          @cancel-preview="cancelPreview"
        />
      </div>

      <InspectorPanel
        :dancers="activeRoster"
        :config="config"
        :lock="lock"
        :issues="validationErrors"
        :base-check="currentCheck"
        :sweep="sweep"
        :preview="preview"
        :confirmation="confirmation"
        :cue="cue"
        :formal-dancers="dancers"
        @update-config="updateConfig"
        @lock="applyLock"
        @lock-current="lockCurrentBeat"
        @extend-lock="extendLock"
        @unlock="unlock"
        @focus-conflict="focusConflict = $event"
      />
    </main>

    <footer class="foot">
      <span>布局：左舞台 · 中拍轴 · 右录入/试换/复检</span>
      <span class="sep">·</span>
      <span>间距按连续时间核验（分段线性精确求解），非仅整数拍</span>
      <span class="sep">·</span>
      <span>最迟第 32 拍收队</span>
    </footer>
  </div>
</template>

<style scoped>
.app {
  max-width: 1480px;
  margin: 0 auto;
  padding: 28px 26px 40px;
}
.masthead {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  flex-wrap: wrap;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 22px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 16px;
}
.mark {
  display: flex;
  gap: 4px;
  align-items: flex-end;
  height: 34px;
}
.mark span {
  width: 8px;
  border-radius: 4px 4px 0 0;
  background: linear-gradient(180deg, #e8b04b, rgba(232, 176, 75, 0.15));
}
.mark span:nth-child(1) { height: 18px; opacity: 0.55; }
.mark span:nth-child(2) { height: 34px; }
.mark span:nth-child(3) { height: 25px; opacity: 0.75; }
.kicker {
  margin: 0 0 4px;
  font-size: 11px;
  letter-spacing: 0.22em;
  color: var(--muted);
}
h1 {
  margin: 0;
  font-family: var(--display);
  font-size: clamp(21px, 2.4vw, 29px);
  font-weight: 600;
  letter-spacing: 0.02em;
  line-height: 1.25;
}
.lede {
  margin: 0;
  max-width: 46ch;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--muted);
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(380px, 1fr);
  grid-template-areas: 'left right' 'inspector inspector';
  gap: 16px;
  align-items: start;
}
.left {
  grid-area: left;
  display: flex;
  flex-direction: column;
  gap: 15px;
  min-width: 0;
}
.right {
  grid-area: right;
  display: flex;
  flex-direction: column;
  gap: 15px;
  min-width: 0;
}
.layout > :last-child {
  grid-area: inspector;
}
.foot {
  margin-top: 22px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
  font-size: 10.5px;
  color: var(--muted);
  letter-spacing: 0.04em;
}
.sep {
  opacity: 0.5;
}
@media (min-width: 1180px) {
  .layout {
    grid-template-columns: minmax(0, 1.5fr) minmax(400px, 1fr);
    grid-template-areas: 'left right' 'inspector inspector';
  }
}
@media (max-width: 1080px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'left' 'right' 'inspector';
  }
}
</style>
