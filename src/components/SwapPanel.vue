<script setup lang="ts">
import { computed } from 'vue'
import type { CandidateAnalysis, ConfirmationResult, DancerSpec, ProgressiveSweep } from '../domain/types'
import { formatCue, formatMeters } from '../domain/engine'

const props = defineProps<{
  dancers: DancerSpec[]
  selectedId: string
  sweep: ProgressiveSweep | null
  activeCandidate: number | null
  previewing: boolean
  confirmation: ConfirmationResult | null
  lockedThrough: number
  exitCue: number
  colors: Record<string, string>
  validating: boolean
  blockedReason: string
}>()

const emit = defineEmits<{
  (e: 'select-dancer', id: string): void
  (e: 'select-candidate', cue: number): void
  (e: 'preview', cue: number): void
  (e: 'confirm'): void
  (e: 'cancel-preview'): void
}>()

const target = computed(() => props.dancers.find((d) => d.id === props.selectedId) ?? null)

/** 候选表骨架（含待查拍）；已核验的结论按拍号另查。 */
const grid = computed(() => props.sweep?.plan.onTimeCues ?? [])

function analysis(cue: number): CandidateAnalysis | undefined {
  return props.sweep?.analyses.find((a) => a.candidateCue === cue)
}

const activeNow = computed<CandidateAnalysis | null>(() =>
  props.activeCandidate === null ? null : (analysis(props.activeCandidate) ?? null),
)

const previewRisky = computed(() => {
  const a = activeNow.value
  if (!props.previewing || !a) return false
  return !a.preservesLock || !a.clear || !a.onTime
})

function tier(a: CandidateAnalysis | undefined): 'safe' | 'conflict' | 'lock' | 'offtime' | 'pending' {
  if (!a) return 'pending'
  if (a.preservesLock && a.clear && a.onTime) return 'safe'
  if (!a.preservesLock) return 'lock'
  if (!a.onTime) return 'offtime'
  return 'conflict'
}

const tierLabel: Record<string, string> = {
  safe: '可换',
  conflict: '间距不足',
  lock: '破坏锁定',
  offtime: '超时',
  pending: '待查',
}

const conflictPairText = computed(() => {
  const c = props.confirmation
  if (!c || c.conflictSummaries.length === 0) return ''
  const s = c.conflictSummaries[0]
  return `${s.aName} × ${s.bName}`
})

const recommended = computed(() => props.sweep?.recommendedCue ?? null)

const lockIssueForCandidate = computed(
  () =>
    props.confirmation?.lockIssues.some(
      (v) => v.dancerId === props.confirmation?.candidate.id,
    ) ?? false,
)
</script>

<template>
  <section class="swap panel" aria-label="试换起步拍">
    <header class="swap-head">
      <div>
        <p class="eyebrow">SWAP TRIAL · 单人换拍</p>
        <h2>试换起步拍</h2>
      </div>
      <span class="lock-badge" :class="{ on: lockedThrough >= 0 }">
        {{ lockedThrough >= 0 ? `锁定 0–${lockedThrough} 拍` : '未锁定' }}
      </span>
    </header>

    <label class="field">
      <span class="field-label">试换对象</span>
      <select
        :value="selectedId"
        data-testid="swap-dancer"
        @change="emit('select-dancer', ($event.target as HTMLSelectElement).value)"
      >
        <option v-for="d in dancers" :key="d.id" :value="d.id">
          {{ d.name }} · 第 {{ d.startCue }} 拍起步 / 走 {{ d.walkCues }} 拍
        </option>
      </select>
    </label>

    <div v-if="target" class="target-meta">
      <span class="chip" :style="{ '--c': colors[target.id] }">{{ target.name }}</span>
      <span>原起步 <b>第 {{ target.startCue }} 拍</b></span>
      <span>行走 <b>{{ target.walkCues }} 拍</b></span>
      <span>按时窗口 <b>0 – {{ exitCue - target.walkCues }}</b></span>
    </div>

    <div v-if="!sweep" class="empty">
      <template v-if="blockedReason">
        暂不能试换：{{ blockedReason }}。请先修正录入或设置。
      </template>
      <template v-else-if="target && (!Number.isInteger(target.walkCues) || target.walkCues <= 0)">
        该舞者的行走拍数必须是正整数。
      </template>
      <template v-else>请先选中一位舞者。</template>
    </div>

    <template v-else>
      <div class="sweep-meta">
        <div>
          <span class="meta-label">按时到位的整数起步拍</span>
          <span class="meta-value" data-testid="ontime-count">{{ sweep.plan.onTimeCues.length }} 个</span>
          <span class="meta-sub">（0 – {{ sweep.plan.onTimeCues[sweep.plan.onTimeCues.length - 1] ?? '—' }} 拍）</span>
        </div>
        <div>
          <span class="meta-label">全部通过</span>
          <span class="meta-value safe" data-testid="safe-count">{{ sweep.safeCues.length }} 个</span>
          <span v-if="!sweep.done" class="meta-sub" data-testid="verify-progress">已核验 {{ sweep.verifiedCount }} / {{ sweep.totalCount }}</span>
        </div>
      </div>

      <div class="grid-wrap">
        <div class="grid" role="listbox" aria-label="候选起步拍">
          <button
            v-for="cue in grid"
            :key="cue"
            type="button"
            class="cell"
            :class="[tier(analysis(cue)), { active: cue === activeCandidate, original: cue === sweep.plan.originalCue, recommended: cue === recommended }]"
            role="option"
            :aria-selected="cue === activeCandidate"
            :aria-label="`第 ${cue} 拍：${tierLabel[tier(analysis(cue))]}${analysis(cue)?.reason ? '，' + analysis(cue)!.reason : ''}`"
            :title="analysis(cue)?.reason ?? (analysis(cue) ? `第 ${cue} 拍起步 · 最小间距 ${formatMeters(analysis(cue)!.minClearance)} @ 第 ${formatCue(analysis(cue)!.minClearanceTime)} 拍` : `第 ${cue} 拍 · 待查，暂不能预演`)"
            :data-testid="`candidate-${cue}`"
            @click="emit('select-candidate', cue)"
          >
            <span class="cell-cue">{{ cue }}</span>
            <span class="cell-marks">
              <i v-if="cue === sweep.plan.originalCue" class="mark original-mark" title="原起步拍">原</i>
              <i v-if="cue === recommended" class="mark rec-mark" title="系统建议">荐</i>
              <i v-if="!analysis(cue)" class="mark pending-mark" title="待查">…</i>
            </span>
          </button>
        </div>
      </div>

      <div class="legend">
        <span><i class="sw safe" /> 可换</span>
        <span><i class="sw conflict" /> 间距不足</span>
        <span><i class="sw lock" /> 破坏锁定</span>
        <span><i class="sw pending" /> 待查</span>
      </div>

      <div class="recommend" data-testid="recommendation">
        <template v-if="recommended !== null">
          <p class="rec-title">
            建议预演：<b>第 {{ recommended }} 拍起步</b>
            <span v-if="recommended === sweep.plan.originalCue" class="rec-tag">原拍即可</span>
            <span v-else class="rec-tag">{{ recommended > sweep.plan.originalCue ? '晚' : '早' }} {{ Math.abs(recommended - sweep.plan.originalCue) }} 拍</span>
          </p>
          <p class="rec-sub">
            {{ sweep.recommendedReason }}
            <template v-if="!sweep.done">其余候选仍在核验，可继续拖拍轴、改排。</template>
          </p>
          <div class="rec-actions">
            <button
              type="button"
              class="btn primary"
              data-testid="preview-recommended"
              :disabled="previewing"
              @click="emit('preview', recommended)"
            >
              {{ previewing ? '预演中…' : '预演建议' }}
            </button>
            <button
              v-if="previewing"
              type="button"
              class="btn"
              data-testid="cancel-preview"
              @click="emit('cancel-preview')"
            >
              退出预演
            </button>
          </div>
        </template>
        <template v-else-if="!sweep.done">
          <p class="rec-title pending" data-testid="recommendation-pending">正在核验候选拍…</p>
          <p class="rec-sub">
            已核验 {{ sweep.verifiedCount }} / {{ sweep.totalCount }} 拍（原拍 → 晚拍 → 早拍）；
            首个合格拍确定后立即开放预演，等待期间可继续拖拍轴、改排。
          </p>
        </template>
        <template v-else>
          <p class="rec-title warn">没有全部通过的起步拍</p>
          <p class="rec-sub">{{ sweep.recommendedReason }}</p>
        </template>
      </div>

      <div
        v-if="activeCandidate !== null"
        class="detail"
        data-testid="candidate-detail"
      >
        <template v-if="analysis(activeCandidate)">
          <div class="detail-head">
            <span class="detail-cue">第 {{ activeCandidate }} 拍</span>
            <span class="pill" :class="tier(analysis(activeCandidate))">
              {{ tierLabel[tier(analysis(activeCandidate))] }}
            </span>
            <span class="detail-sub">
              到位第 {{ analysis(activeCandidate)!.arrivalCue }} 拍 ·
              全程最小间距 {{ formatMeters(analysis(activeCandidate)!.minClearance) }}
            </span>
          </div>
          <p v-if="analysis(activeCandidate)!.reason" class="detail-reason">
            {{ analysis(activeCandidate)!.reason }}
          </p>
          <ul v-if="analysis(activeCandidate)!.conflictSummaries.length" class="conflict-list">
            <li v-for="(c, i) in analysis(activeCandidate)!.conflictSummaries.slice(0, 4)" :key="i">
              <b>{{ c.aName }}</b> 与 <b>{{ c.bName }}</b>
              · 第 {{ formatCue(c.time) }} 拍
            </li>
          </ul>
          <div class="detail-actions">
            <button
              type="button"
              class="btn"
              data-testid="preview-selected"
              :disabled="previewing"
              @click="emit('preview', activeCandidate)"
            >
              预演此拍
            </button>
          </div>
        </template>
        <template v-else>
          <div class="detail-head">
            <span class="detail-cue">第 {{ activeCandidate }} 拍</span>
            <span class="pill pending">待查</span>
          </div>
          <p class="detail-reason" data-testid="candidate-pending">
            该拍尚未核验，暂不能预演；核验按「原拍 → 晚拍 → 早拍」顺序进行，结果出来后会自动更新。
          </p>
          <div class="detail-actions">
            <button type="button" class="btn" data-testid="preview-selected" disabled>
              预演此拍
            </button>
          </div>
        </template>
      </div>

      <div v-if="previewing" class="preview-banner" data-testid="preview-banner">
        <div>
          <p class="pb-title">预演中 · 尚未生效</p>
          <p class="pb-sub">
            {{ target?.name }} 临时改为第 {{ activeCandidate }} 拍起步。可继续改排他人或延长锁定段；
            确认时会按最新走位与锁定范围重查。
          </p>
          <p v-if="previewRisky" class="pb-warn" data-testid="preview-risky">
            按最新走位复检：此候选已不满足条件，确认会被驳回并保留原起步拍。
          </p>
        </div>
        <button
          type="button"
          class="btn primary"
          data-testid="confirm-preview"
          :disabled="validating"
          @click="emit('confirm')"
        >
          {{ validating ? '复检中…' : '确认采用' }}
        </button>
      </div>

      <div
        v-if="confirmation"
        class="result"
        :class="confirmation.ok ? 'ok' : 'bad'"
        role="status"
        data-testid="confirmation-result"
      >
        <p class="result-title">
          {{ confirmation.ok ? '已确认 · 走位已更新' : '未采用 · 保留原起步拍' }}
        </p>
        <p class="result-detail" data-testid="confirmation-detail">{{ confirmation.detail }}</p>
        <template v-if="!confirmation.ok">
          <p v-if="conflictPairText" class="pair-line" data-testid="conflict-pair">
            冲突：<b>{{ conflictPairText }}</b>
            <span v-if="confirmation.conflicts[0]">
              · 第 {{ formatCue(confirmation.conflicts[0].time) }} 拍
              · 间距 {{ formatMeters(confirmation.conflicts[0].distance) }}
            </span>
          </p>
          <ul class="error-list">
            <li v-for="(e, i) in confirmation.errors.slice(0, 6)" :key="i">{{ e }}</li>
          </ul>
          <p v-if="lockIssueForCandidate" class="result-hint">
            该候选会改动锁定段内的原轨迹；需先调整锁定范围，才能重新试换此拍。
          </p>
        </template>
        <p v-else class="result-detail" data-testid="confirmation-applied">
          {{ confirmation.candidate.name }} 当前起步拍：第 {{ confirmation.candidate.startCue }} 拍
        </p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.panel {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 18px 20px;
  box-shadow: var(--shadow);
}
.swap-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 12px;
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
.lock-badge {
  font-size: 10.5px;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--line);
  color: var(--muted);
  white-space: nowrap;
}
.lock-badge.on {
  color: #d8c48f;
  border-color: rgba(216, 196, 143, 0.4);
  background: rgba(216, 196, 143, 0.08);
}
.field {
  display: block;
  margin-bottom: 10px;
}
.field-label {
  display: block;
  font-size: 10.5px;
  letter-spacing: 0.14em;
  color: var(--muted);
  margin-bottom: 4px;
}
select {
  width: 100%;
  background: rgba(0, 0, 0, 0.25);
  border: 1px solid var(--line);
  border-radius: 9px;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  padding: 8px 10px;
}
select:focus {
  outline: none;
  border-color: var(--accent);
}
.target-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 12px;
  font-size: 11.5px;
  color: var(--muted);
  margin-bottom: 12px;
}
.target-meta b {
  color: var(--text);
  font-weight: 500;
}
.chip {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  color: #101510;
  background: var(--c);
  font-weight: 600;
}
.sweep-meta {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid var(--line);
  margin-bottom: 10px;
}
.meta-label {
  display: block;
  font-size: 10px;
  letter-spacing: 0.1em;
  color: var(--muted);
}
.meta-value {
  font-family: var(--display);
  font-size: 18px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.meta-value.safe {
  color: #8fcaa8;
}
.meta-sub {
  font-size: 10.5px;
  color: var(--muted);
  margin-left: 4px;
}
.grid-wrap {
  overflow-x: auto;
  padding-bottom: 3px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
  gap: 4px;
  min-width: 320px;
}
.cell {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  aspect-ratio: 1;
  min-height: 38px;
  border-radius: 7px;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.02);
  color: var(--muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
  transition: transform 0.1s, border-color 0.15s, background 0.15s;
}
.cell:hover {
  transform: translateY(-1px);
  border-color: var(--line-strong);
}
.cell.safe {
  background: rgba(111, 194, 150, 0.1);
  border-color: rgba(111, 194, 150, 0.38);
  color: #b7e0c6;
}
.cell.conflict {
  background: rgba(226, 134, 107, 0.1);
  border-color: rgba(226, 134, 107, 0.32);
  color: #e9a693;
}
.cell.lock {
  background: rgba(216, 196, 143, 0.06);
  border-color: rgba(216, 196, 143, 0.22);
  color: #b8a97f;
}
.cell.offtime {
  opacity: 0.35;
}
.cell.pending {
  border-style: dashed;
  opacity: 0.55;
  cursor: pointer;
}
.cell.pending .cell-cue {
  color: var(--muted);
}
.cell.original {
  outline: 1px solid rgba(239, 230, 205, 0.5);
  outline-offset: -3px;
}
.cell.recommended::after {
  content: '';
  position: absolute;
  inset: -3px;
  border-radius: 9px;
  border: 1.5px solid #e8b04b;
  pointer-events: none;
}
.cell.active {
  transform: translateY(-2px);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.35);
  border-color: #efe6cd;
}
.cell-cue {
  font-family: var(--display);
  font-size: 13px;
}
.cell-marks {
  display: flex;
  gap: 2px;
  height: 10px;
}
.mark {
  font-style: normal;
  font-size: 8.5px;
  line-height: 10px;
  padding: 0 3px;
  border-radius: 3px;
}
.original-mark {
  background: rgba(239, 230, 205, 0.16);
  color: #efe6cd;
}
.rec-mark {
  background: rgba(232, 176, 75, 0.3);
  color: #ffdfa3;
}
.pending-mark {
  background: rgba(255, 255, 255, 0.08);
  color: var(--muted);
  letter-spacing: 0.05em;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  font-size: 10.5px;
  color: var(--muted);
  margin: 9px 0 12px;
}
.legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.sw {
  width: 9px;
  height: 9px;
  border-radius: 3px;
  display: inline-block;
}
.sw.safe { background: rgba(111, 194, 150, 0.5); }
.sw.conflict { background: rgba(226, 134, 107, 0.5); }
.sw.lock { background: rgba(216, 196, 143, 0.35); }
.sw.offtime { background: rgba(255, 255, 255, 0.12); }
.sw.pending { background: rgba(255, 255, 255, 0.18); border: 1px dashed rgba(255, 255, 255, 0.35); box-sizing: border-box; }
.recommend {
  border-radius: 11px;
  border: 1px solid rgba(232, 176, 75, 0.25);
  background: linear-gradient(160deg, rgba(232, 176, 75, 0.09), rgba(232, 176, 75, 0.02));
  padding: 11px 13px;
  margin-bottom: 12px;
}
.rec-title {
  margin: 0;
  font-size: 13px;
  color: var(--text);
}
.rec-title.warn {
  color: #e9a693;
}
.rec-title.pending {
  color: #c3cdf0;
}
.rec-title b {
  font-family: var(--display);
  font-size: 15px;
  color: #ffdfa3;
}
.rec-tag {
  margin-left: 7px;
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(232, 176, 75, 0.16);
  color: #e9c37d;
  vertical-align: 1px;
}
.rec-sub {
  margin: 3px 0 0;
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.55;
}
.rec-actions {
  display: flex;
  gap: 8px;
  margin-top: 9px;
}
.btn {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--line-strong);
  color: var(--text);
  border-radius: 8px;
  padding: 7px 14px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.07);
}
.btn.primary {
  background: #e8b04b;
  border-color: #e8b04b;
  color: #1b1609;
  font-weight: 600;
}
.btn.primary:hover:not(:disabled) {
  background: #f0bd60;
}
.btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.detail {
  border-top: 1px solid var(--line);
  padding-top: 11px;
  margin-bottom: 12px;
}
.detail-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.detail-cue {
  font-family: var(--display);
  font-size: 15px;
}
.pill {
  font-size: 10px;
  padding: 1px 8px;
  border-radius: 999px;
}
.pill.safe { background: rgba(111, 194, 150, 0.16); color: #b7e0c6; }
.pill.conflict { background: rgba(226, 134, 107, 0.16); color: #e9a693; }
.pill.lock { background: rgba(216, 196, 143, 0.14); color: #d8c48f; }
.pill.offtime { background: rgba(255, 255, 255, 0.06); color: var(--muted); }
.pill.pending { background: rgba(255, 255, 255, 0.07); color: var(--muted); border: 1px dashed rgba(255, 255, 255, 0.25); }
.detail-sub {
  font-size: 11px;
  color: var(--muted);
}
.detail-reason {
  margin: 6px 0 0;
  font-size: 12px;
  color: #e9b7a8;
}
.conflict-list {
  margin: 6px 0 0;
  padding-left: 16px;
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.7;
}
.conflict-list b {
  color: var(--text);
  font-weight: 500;
}
.detail-actions {
  margin-top: 8px;
}
.preview-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  border-radius: 11px;
  border: 1px solid rgba(154, 174, 232, 0.4);
  background: rgba(154, 174, 232, 0.09);
  padding: 11px 13px;
  margin-bottom: 12px;
}
.pb-title {
  margin: 0;
  font-size: 12.5px;
  color: #c3cdf0;
  font-weight: 600;
  letter-spacing: 0.04em;
}
.pb-warn {
  margin: 5px 0 0;
  font-size: 11px;
  color: #f0b8a8;
}
.pb-sub {
  margin: 3px 0 0;
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.55;
  max-width: 38ch;
}
.result {
  border-radius: 11px;
  padding: 11px 13px;
  border: 1px solid;
}
.result.ok {
  border-color: rgba(111, 194, 150, 0.4);
  background: rgba(111, 194, 150, 0.08);
}
.result.bad {
  border-color: rgba(226, 134, 107, 0.38);
  background: rgba(226, 134, 107, 0.07);
}
.result-title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.03em;
}
.result.ok .result-title { color: #b7e0c6; }
.result.bad .result-title { color: #f0a998; }
.result-detail {
  margin: 4px 0 0;
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.6;
}
.pair-line {
  margin: 7px 0 0;
  font-size: 12px;
  color: #f0c2b6;
}
.pair-line b {
  color: #ffd9cf;
}
.error-list {
  margin: 6px 0 0;
  padding-left: 16px;
  font-size: 11px;
  color: var(--muted);
  line-height: 1.65;
}
.result-hint {
  margin: 8px 0 0;
  font-size: 11px;
  color: #e9b7a8;
  line-height: 1.55;
}
.empty {
  font-size: 12px;
  color: var(--muted);
  padding: 12px 0;
}
</style>
