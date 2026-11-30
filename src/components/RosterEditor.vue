<script setup lang="ts">
import { computed, ref } from 'vue'
import type { DancerSpec } from '../domain/types'
import { arrivalCue } from '../domain/geometry'
import { STAGE_HEIGHT, STAGE_WIDTH } from '../domain/demo'

const props = defineProps<{
  dancers: DancerSpec[]
  colors: Record<string, string>
  selectedId: string
  lockedThrough: number
}>()

const emit = defineEmits<{
  (e: 'update', id: string, patch: Partial<DancerSpec>): void
  (e: 'update-point', id: string, which: 'start' | 'end', axis: 'x' | 'y', value: number): void
  (e: 'select', id: string): void
  (e: 'add'): void
  (e: 'remove', id: string): void
  (e: 'reset'): void
}>()

const collapsed = ref(false)

const canAdd = computed(() => props.dancers.length < 8)

function fmt(v: number): string {
  return Number.isFinite(v) ? String(v) : ''
}

function parse(e: Event): number {
  const raw = (e.target as HTMLInputElement).value.trim()
  return raw === '' ? Number.NaN : Number(raw)
}

function onPatch(id: string, key: keyof DancerSpec, e: Event) {
  if (key === 'name') {
    emit('update', id, { name: (e.target as HTMLInputElement).value })
  } else if (key === 'startCue' || key === 'walkCues') {
    emit('update', id, { [key]: parse(e) } as Partial<DancerSpec>)
  }
}

function onPoint(id: string, which: 'start' | 'end', axis: 'x' | 'y', e: Event) {
  emit('update-point', id, which, axis, parse(e))
}

function lockedMark(d: DancerSpec): string {
  return props.lockedThrough >= 0 && d.startCue <= props.lockedThrough ? '锁定段内有动作' : ''
}
</script>

<template>
  <section class="roster panel" aria-label="舞者录入">
    <header class="roster-head">
      <div>
        <p class="eyebrow">ROSTER · 至多 8 人</p>
        <h2>舞者与走位</h2>
      </div>
      <div class="roster-actions">
        <span class="count">{{ dancers.length }} / 8</span>
        <button class="ghost" type="button" @click="emit('reset')">载入示例</button>
        <button class="ghost" type="button" @click="collapsed = !collapsed">
          {{ collapsed ? '展开' : '收起' }}
        </button>
      </div>
    </header>

    <div v-if="!collapsed" class="rows">
      <div class="row row-head" aria-hidden="true">
        <span>舞者</span>
        <span>起点 x / y</span>
        <span>终点 x / y</span>
        <span>起步拍</span>
        <span>行走拍</span>
        <span>到位</span>
        <span />
      </div>

      <div
        v-for="d in dancers"
        :key="d.id"
        class="row"
        :class="{ selected: d.id === selectedId }"
        :data-testid="`dancer-row-${d.id}`"
      >
        <button
          type="button"
          class="pick"
          :style="{ '--dot': colors[d.id] }"
          :aria-pressed="d.id === selectedId"
          :title="`选中 ${d.name}`"
          @click="emit('select', d.id)"
        >
          <span class="swatch" />
          <input
            class="name-input"
            :value="d.name"
            :data-testid="`dancer-${d.id}-name`"
            aria-label="姓名"
            maxlength="12"
            @input="onPatch(d.id, 'name', $event)"
          />
        </button>

        <div class="coord">
          <input
            type="number" step="0.1" min="0" :max="STAGE_WIDTH"
            :value="fmt(d.start.x)" :data-testid="`dancer-${d.id}-start-x`"
            aria-label="起点 x" @input="onPoint(d.id, 'start', 'x', $event)"
          />
          <input
            type="number" step="0.1" min="0" :max="STAGE_HEIGHT"
            :value="fmt(d.start.y)" :data-testid="`dancer-${d.id}-start-y`"
            aria-label="起点 y" @input="onPoint(d.id, 'start', 'y', $event)"
          />
        </div>

        <div class="coord">
          <input
            type="number" step="0.1" min="0" :max="STAGE_WIDTH"
            :value="fmt(d.end.x)" :data-testid="`dancer-${d.id}-end-x`"
            aria-label="终点 x" @input="onPoint(d.id, 'end', 'x', $event)"
          />
          <input
            type="number" step="0.1" min="0" :max="STAGE_HEIGHT"
            :value="fmt(d.end.y)" :data-testid="`dancer-${d.id}-end-y`"
            aria-label="终点 y" @input="onPoint(d.id, 'end', 'y', $event)"
          />
        </div>

        <input
          class="cue-input"
          type="number" step="1" min="0" max="32"
          :value="fmt(d.startCue)" :data-testid="`dancer-${d.id}-start-cue`"
          aria-label="起步拍" @input="onPatch(d.id, 'startCue', $event)"
        />

        <input
          class="cue-input"
          type="number" step="1" min="1" max="32"
          :value="fmt(d.walkCues)" :data-testid="`dancer-${d.id}-walk-cues`"
          aria-label="行走拍数" @input="onPatch(d.id, 'walkCues', $event)"
        />

        <span class="arrival" :title="lockedMark(d)">
          {{ Number.isFinite(arrivalCue(d)) ? `第 ${arrivalCue(d)} 拍` : '—' }}
          <i v-if="lockedMark(d)" class="lock-pin" />
        </span>

        <button
          type="button"
          class="remove"
          :disabled="dancers.length <= 1"
          :aria-label="`移除 ${d.name}`"
          @click="emit('remove', d.id)"
        >
          ×
        </button>
      </div>
    </div>

    <footer class="roster-foot">
      <button
        type="button"
        class="add"
        :disabled="!canAdd"
        data-testid="add-dancer"
        @click="emit('add')"
      >
        + 添加舞者
      </button>
      <p class="hint">
        匀速直走；起步前与到位后原地等候。拍数须为整数，最迟第 32 拍收队。
        <span v-if="dancers.length" class="muted">当前 {{ dancers.length }} 人。</span>
      </p>
    </footer>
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
.roster-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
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
.roster-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.count {
  font-size: 11px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.ghost {
  background: transparent;
  border: 1px solid var(--line);
  color: var(--muted);
  font-size: 11.5px;
  border-radius: 999px;
  padding: 4px 10px;
  cursor: pointer;
}
.ghost:hover {
  color: var(--text);
  border-color: var(--line-strong);
}
.rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.row {
  display: grid;
  grid-template-columns: minmax(88px, 1.5fr) minmax(84px, 1fr) minmax(84px, 1fr) 54px 54px 62px 22px;
  gap: 8px;
  align-items: center;
  padding: 6px 8px;
  border-radius: 10px;
  border: 1px solid transparent;
}
.row:not(.row-head):hover {
  background: rgba(255, 255, 255, 0.022);
}
.row.selected {
  border-color: rgba(232, 176, 75, 0.32);
  background: rgba(232, 176, 75, 0.06);
}
.row-head {
  font-size: 10px;
  letter-spacing: 0.12em;
  color: var(--muted);
  padding-bottom: 0;
  text-transform: uppercase;
}
.pick {
  display: flex;
  align-items: center;
  gap: 8px;
  background: transparent;
  border: none;
  padding: 0;
  cursor: pointer;
  min-width: 0;
  text-align: left;
}
.swatch {
  width: 9px;
  height: 9px;
  flex: none;
  border-radius: 50%;
  background: var(--dot, var(--accent));
  box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.05);
}
.name-input {
  width: 100%;
  min-width: 0;
  background: transparent;
  border: none;
  border-bottom: 1px dashed transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  padding: 3px 0;
}
.name-input:hover {
  border-bottom-color: var(--line-strong);
}
.name-input:focus {
  outline: none;
  border-bottom-color: var(--accent);
}
.coord {
  display: flex;
  gap: 4px;
}
.coord input,
.cue-input {
  height: 28px;
  width: 100%;
  min-width: 0;
  background: rgba(0, 0, 0, 0.22);
  border: 1px solid var(--line);
  border-radius: 7px;
  color: var(--text);
  font: inherit;
  font-size: 12px;
  padding: 5px 4px;
  text-align: center;
  font-variant-numeric: tabular-nums;
  appearance: textfield;
  -moz-appearance: textfield;
}
.coord input::-webkit-inner-spin-button,
.coord input::-webkit-outer-spin-button,
.cue-input::-webkit-inner-spin-button,
.cue-input::-webkit-outer-spin-button {
  appearance: none;
  margin: 0;
}
.coord input:focus,
.cue-input:focus {
  outline: none;
  border-color: var(--accent);
}
.cue-input {
  text-align: center;
}
.arrival {
  font-size: 11.5px;
  color: var(--muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.lock-pin {
  display: inline-block;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #d8c48f;
  margin-left: 5px;
  vertical-align: middle;
}
.remove {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid transparent;
  background: transparent;
  color: var(--muted);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}
.remove:hover:not(:disabled) {
  border-color: rgba(240, 122, 99, 0.4);
  color: #f08775;
}
.remove:disabled {
  opacity: 0.25;
  cursor: default;
}
.roster-foot {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 12px;
  flex-wrap: wrap;
}
.add {
  background: rgba(232, 176, 75, 0.1);
  border: 1px dashed rgba(232, 176, 75, 0.45);
  color: #e9c37d;
  border-radius: 999px;
  padding: 6px 14px;
  font-size: 12px;
  cursor: pointer;
}
.add:hover:not(:disabled) {
  background: rgba(232, 176, 75, 0.16);
}
.add:disabled {
  opacity: 0.4;
  cursor: default;
}
.hint {
  margin: 0;
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.6;
}
.muted {
  color: var(--muted);
}
@media (max-width: 860px) {
  .row-head {
    display: none;
  }
  .row {
    grid-template-columns: minmax(110px, 1fr) 110px 110px;
    grid-auto-rows: auto;
    row-gap: 6px;
  }
  .arrival {
    grid-column: 2 / 3;
  }
}
</style>
