<script setup lang="ts">
import { computed } from 'vue'
import type { ClearanceConfig, DancerSpec, LockSnapshot, ScheduleCheck, ValidationIssue } from '../domain/types'
import { formatCue as fmtCue, formatMeters, lockViolations } from '../domain/engine'
import type { CandidateSweep, ConfirmationResult } from '../domain/types'
import { arrivalCue } from '../domain/geometry'

const props = defineProps<{
  dancers: DancerSpec[]
  config: ClearanceConfig
  lock: LockSnapshot | null
  issues: ValidationIssue[]
  baseCheck: ScheduleCheck
  sweep: CandidateSweep | null
  preview: { dancerId: string; candidateCue: number } | null
  confirmation: ConfirmationResult | null
  cue: number
  /** 正式阵容：锁定核验只看这里，预演候选不算锁定改动。 */
  formalDancers: DancerSpec[]
}>()

const emit = defineEmits<{
  (e: 'update-config', patch: Partial<ClearanceConfig>): void
  (e: 'lock', throughCue: number): void
  (e: 'extend-lock', throughCue: number): void
  (e: 'unlock'): void
  (e: 'lock-current'): void
  (e: 'focus-conflict', conflict: import('../domain/types').Conflict | null): void
}>()

const exitCue = computed(() => props.config.exitCue)

const lockViolationsList = computed(() => lockViolations(props.formalDancers, props.lock))

const lockDefault = computed(() => {
  if (!props.formalDancers.length) return 0
  // 默认锁定到最早起步前一刻，确保锁定段内不包含任何动作。
  return Math.max(0, Math.min(...props.formalDancers.map((d) => d.startCue)) - 1)
})

const lockDraft = computed({
  get: () => props.lock?.throughCue ?? lockDefault.value,
  set: (v: number) => emit('lock', v),
})

const formatCue = (t: number) => fmtCue(t)

const baseConflicts = computed(() => props.baseCheck.conflicts)
const previewConflicts = computed(() =>
  props.preview
    ? (props.sweep?.analyses.find((a) => a.candidateCue === props.preview!.candidateCue)?.conflicts ?? [])
    : [],
)
const shownConflicts = computed(() => props.preview ? previewConflicts.value : baseConflicts.value)

function onBaseConfig(kind: 'minGap' | 'exitCue', e: Event) {
  const raw = (e.target as HTMLInputElement).value.trim()
  const v = raw === '' ? Number.NaN : Number(raw)
  emit('update-config', { [kind]: v } as Partial<ClearanceConfig>)
}

function onLockInput(e: Event) {
  const raw = (e.target as HTMLInputElement).value.trim()
  if (raw === '') return
  const v = Number(raw)
  if (Number.isInteger(v) && v >= 0 && v <= exitCue.value) emit('lock', v)
}

function extendTo(cue: number) {
  if (Number.isInteger(cue)) emit('extend-lock', cue)
}

const targetName = (id: string) =>
  props.dancers.find((d) => d.id === id)?.name ??
  props.formalDancers.find((d) => d.id === id)?.name ??
  id

const scheduleRows = computed(() =>
  [...props.dancers]
    .sort((a, b) => a.startCue - b.startCue || a.name.localeCompare(b.name, 'zh'))
    .map((d) => ({
      id: d.id,
      name: d.name,
      startCue: d.startCue,
      walkCues: d.walkCues,
      arrivalCue: arrivalCue(d),
      waiting: d.startCue > 0,
    })),
)
</script>

<template>
  <aside class="inspector">
    <section class="card" aria-label="间距与锁定">
      <header class="card-head">
        <h2>间距与锁定</h2>
        <span class="status" :class="baseCheck.ok ? 'good' : 'warn'">
          {{ baseCheck.ok ? '正式走位无冲突' : `${baseConflicts.length} 处冲突` }}
        </span>
      </header>

      <div class="field-row">
        <label class="field">
          <span class="field-label">最小间距（m）</span>
          <input
            type="number" step="0.1" min="0.1" :value="config.minGap"
            data-testid="min-gap"
            @input="onBaseConfig('minGap', $event)"
          />
        </label>
        <label class="field">
          <span class="field-label">收队拍（≤ 32）</span>
          <input
            type="number" step="1" min="1" max="32" :value="config.exitCue"
            data-testid="exit-cue"
            @input="onBaseConfig('exitCue', $event)"
          />
        </label>
      </div>

      <div class="lock-box">
        <div class="lock-row">
          <label class="field grow">
            <span class="field-label">锁定正式走位至第几拍</span>
            <input
              type="number" step="1" min="0" :max="config.exitCue"
              :value="lock?.throughCue ?? ''"
              placeholder="未锁定"
              data-testid="lock-cue"
              @input="onLockInput"
            />
          </label>
          <button
            type="button"
            class="btn"
            data-testid="lock-now"
            @click="emit('lock', lockDraft)"
          >
            锁定
          </button>
          <button
            v-if="lock"
            type="button"
            class="btn subtle"
            data-testid="unlock"
            @click="emit('unlock')"
          >
            解除
          </button>
        </div>
        <button
          type="button"
          class="btn lock-current"
          data-testid="lock-current"
          @click="emit('lock-current')"
        >
          锁定 0 – 第 {{ Math.floor(cue) }} 拍（当前整拍）
        </button>
        <p v-if="preview" class="lock-hint">
          正在预演：锁定只取正式走位，试换候选不计为锁定改动；延长锁定会扩大确认时需要保住的原轨迹。
        </p>
        <p class="lock-hint">
          {{ lock
            ? `当前锁定第 0 – ${lock.throughCue} 拍（${lock.specs.length} 人）。锁定段内任何轨迹改动都会被拦下。`
            : '未锁定：试换只核对间距。锁定后，候选须保住第 0 拍至锁定拍的原轨迹。' }}
        </p>
        <div v-if="lock && lockViolationsList.length" class="violation" data-testid="lock-violations">
          <p>锁定段已被改动：</p>
          <ul>
            <li v-for="v in lockViolationsList" :key="v.dancerId + v.kind">
              {{ v.dancerName }}
              <template v-if="v.kind === 'changed'">在第 {{ formatCue(v.time) }} 拍附近偏离锁定轨迹</template>
              <template v-else-if="v.kind === 'missing'">已移出阵容</template>
              <template v-else>不在锁定快照中</template>
            </li>
          </ul>
        </div>
      </div>

      <details v-if="sweep && sweep.safeCues.length" class="quick-lock">
        <summary>预演期间可延长锁定段</summary>
        <p class="lock-hint">
          将锁定延长到候选起步前，可验证「锁定段内轨迹不变」是否仍成立。
        </p>
        <div class="quick-actions">
          <button
            v-for="cue in [sweep.originalCue, sweep.recommendedCue].filter((c): c is number => c !== null && c > (lock?.throughCue ?? -1))"
            :key="cue"
            type="button"
            class="btn subtle"
            :data-testid="`extend-to-${cue}`"
            @click="extendTo(cue)"
          >
            延至第 {{ cue }} 拍
          </button>
          <button
            v-if="config.exitCue - 1 > (lock?.throughCue ?? -1)"
            type="button"
            class="btn subtle"
            @click="emit('extend-lock', config.exitCue - 1)"
          >
            延至第 {{ config.exitCue - 1 }} 拍
          </button>
        </div>
      </details>
    </section>

    <section class="card" aria-label="冲突与复检">
      <header class="card-head">
        <h2>{{ preview ? '预演复检' : '正式走位复检' }}</h2>
        <span class="status" :class="shownConflicts.length === 0 ? 'good' : 'bad'">
          {{ shownConflicts.length === 0 ? '间距合格' : `${shownConflicts.length} 处` }}
        </span>
      </header>
      <p class="card-sub">
        {{ preview ? `候选：${targetName(preview.dancerId)} 第 ${preview.candidateCue} 拍起步（临时）` : '整段 0 拍至收队拍逐时核验，含两拍之间。' }}
      </p>

      <ul v-if="shownConflicts.length" class="conflict-list" data-testid="conflict-list">
        <li
          v-for="(c, i) in shownConflicts.slice(0, 8)"
          :key="i"
          @mouseenter="emit('focus-conflict', c)"
          @mouseleave="emit('focus-conflict', null)"
        >
          <span class="names">{{ targetName(c.aId) }} × {{ targetName(c.bId) }}</span>
          <span class="meta">第 {{ formatCue(c.time) }} 拍 · 间距 {{ formatMeters(c.distance) }}</span>
        </li>
      </ul>
      <p v-else class="all-clear">
        所有舞者在走动、等候及拍与拍之间均保持最小间距。
      </p>

      <div v-if="confirmation" class="confirm-note" :class="confirmation.ok ? 'good' : 'bad'">
        {{ confirmation.ok ? '上次确认通过。' : '上次确认未通过，原起步拍已保留。' }}
      </div>
    </section>

    <section class="card" aria-label="时间表">
      <header class="card-head">
        <h2>时间表</h2>
        <span class="status neutral">{{ scheduleRows.length }} 人</span>
      </header>
      <table class="schedule">
        <thead>
          <tr>
            <th>舞者</th>
            <th>起步</th>
            <th>行走</th>
            <th>到位</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in scheduleRows" :key="r.id">
            <td>{{ r.name }}</td>
            <td class="num">{{ r.startCue }}</td>
            <td class="num">{{ r.walkCues }}</td>
            <td class="num">{{ r.arrivalCue }}</td>
          </tr>
        </tbody>
      </table>
      <p class="card-sub">收队拍 {{ config.exitCue }}：所有到位拍须不晚于此。</p>
    </section>

    <section v-if="issues.length" class="card issues" aria-label="录入问题">
      <header class="card-head">
        <h2>录入问题</h2>
        <span class="status bad">{{ issues.length }}</span>
      </header>
      <ul>
        <li v-for="(issue, i) in issues.slice(0, 10)" :key="i">{{ issue.message }}</li>
      </ul>
    </section>
  </aside>
</template>

<style scoped>
.inspector {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 14px;
  align-items: start;
}
.card {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 15px 17px;
  box-shadow: var(--shadow);
}
.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}
h2 {
  margin: 0;
  font-family: var(--display);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.05em;
}
.status {
  font-size: 10.5px;
  padding: 2px 8px;
  border-radius: 999px;
  white-space: nowrap;
}
.status.good { color: #a7d9bb; background: rgba(111, 194, 150, 0.12); }
.status.warn { color: #e9c37d; background: rgba(232, 176, 75, 0.12); }
.status.bad { color: #f0a998; background: rgba(226, 134, 107, 0.14); }
.status.neutral { color: var(--muted); background: rgba(255, 255, 255, 0.04); }
.field-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-bottom: 12px;
}
.field {
  display: block;
}
.field.grow {
  flex: 1;
  min-width: 0;
}
.field-label {
  display: block;
  font-size: 10.5px;
  letter-spacing: 0.1em;
  color: var(--muted);
  margin-bottom: 4px;
}
input {
  width: 100%;
  background: rgba(0, 0, 0, 0.24);
  border: 1px solid var(--line);
  border-radius: 8px;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  padding: 6px 9px;
  font-variant-numeric: tabular-nums;
}
input:focus {
  outline: none;
  border-color: var(--accent);
}
.lock-box {
  border-top: 1px solid var(--line);
  padding-top: 11px;
}
.lock-row {
  display: flex;
  align-items: flex-end;
  gap: 7px;
}
.btn {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-strong);
  color: var(--text);
  border-radius: 8px;
  padding: 6px 12px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.btn:hover {
  background: rgba(255, 255, 255, 0.08);
}
.btn.subtle {
  background: rgba(216, 196, 143, 0.07);
  border-color: rgba(216, 196, 143, 0.25);
  color: #d8c48f;
  padding: 4px 10px;
  font-size: 11px;
}
.lock-current {
  width: 100%;
  margin-top: 7px;
  background: rgba(216, 196, 143, 0.1);
  border-color: rgba(216, 196, 143, 0.32);
  color: #e2cd93;
}
.lock-hint {
  margin: 7px 0 0;
  font-size: 11px;
  color: var(--muted);
  line-height: 1.55;
}
.violation {
  margin-top: 8px;
  border-radius: 8px;
  border: 1px solid rgba(226, 134, 107, 0.32);
  background: rgba(226, 134, 107, 0.07);
  padding: 7px 10px;
  font-size: 11px;
  color: #e9b7a8;
}
.violation p {
  margin: 0 0 3px;
  font-weight: 600;
}
.violation ul {
  margin: 0;
  padding-left: 15px;
  line-height: 1.6;
}
.quick-lock {
  margin-top: 10px;
  font-size: 11.5px;
}
.quick-lock summary {
  cursor: pointer;
  color: #d8c48f;
  font-size: 11.5px;
  list-style: none;
}
.quick-lock summary::before {
  content: '▸ ';
}
.quick-lock[open] summary::before {
  content: '▾ ';
}
.quick-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 7px;
}
.card-sub {
  margin: 0 0 8px;
  font-size: 11px;
  color: var(--muted);
  line-height: 1.55;
}
.conflict-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.conflict-list li {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 9px;
  border-radius: 7px;
  background: rgba(240, 122, 99, 0.08);
  border: 1px solid rgba(240, 122, 99, 0.2);
  font-size: 11px;
  cursor: default;
}
.conflict-list li:hover {
  background: rgba(240, 122, 99, 0.14);
}
.names {
  color: #f0c2b6;
  font-weight: 600;
}
.meta {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.all-clear {
  margin: 0;
  font-size: 11.5px;
  color: #a7d9bb;
  line-height: 1.6;
}
.confirm-note {
  margin-top: 9px;
  font-size: 11px;
  padding: 6px 9px;
  border-radius: 7px;
}
.confirm-note.good { color: #a7d9bb; background: rgba(111, 194, 150, 0.1); }
.confirm-note.bad { color: #f0a998; background: rgba(226, 134, 107, 0.1); }
.schedule {
  width: 100%;
  border-collapse: collapse;
  font-size: 11.5px;
}
.schedule th {
  text-align: left;
  font-weight: 500;
  color: var(--muted);
  font-size: 10px;
  letter-spacing: 0.1em;
  padding: 0 4px 5px;
  border-bottom: 1px solid var(--line);
}
.schedule td {
  padding: 5px 4px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.03);
  color: var(--text);
}
.schedule td.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}
.issues ul {
  margin: 0;
  padding-left: 16px;
  font-size: 11px;
  color: #e9b7a8;
  line-height: 1.65;
}
</style>
