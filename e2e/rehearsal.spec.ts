import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function gotoApp(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('晚几拍走')
  await expect(page.getByTestId('safe-count')).toBeVisible()
}

async function setNumber(page: Page, testId: string, value: string) {
  const input = page.getByTestId(testId)
  await input.fill(value)
  await input.blur()
}

async function lockThrough(page: Page, cue: number) {
  const input = page.getByTestId('lock-cue')
  await input.fill(String(cue))
  await page.getByTestId('lock-now').click()
}

test('示例阵容初始就有迎面冲突，候选按锁定与间距分层', async ({ page }) => {
  await gotoApp(page)

  await expect(page.getByTestId('ontime-count')).toContainText('23')
  await expect(page.getByTestId('safe-count')).toContainText('13')
  await expect(page.getByTestId('conflict-list')).toContainText('沈青')
  await expect(page.getByTestId('conflict-list')).toContainText('陆白')

  await expect(page.getByTestId('candidate-8')).toHaveClass(/original/)
  await expect(page.getByTestId('candidate-8')).toHaveClass(/conflict/)
  await expect(page.getByTestId('candidate-12')).toHaveClass(/safe/)
  await expect(page.getByTestId('candidate-12')).toHaveClass(/recommended/)
  await expect(page.getByTestId('candidate-22')).toHaveClass(/safe/)
  await expect(page.getByTestId('candidate-23')).toHaveCount(0)

  await expect(page.getByTestId('recommendation')).toContainText('第 12 拍')
  await expect(page.getByTestId('recommendation')).toContainText('晚 4 拍')
})

test('拖动拍轴查看站位，并锁定到当前整拍', async ({ page }) => {
  await gotoApp(page)

  const track = page.getByTestId('cue-track')
  const box = (await track.boundingBox())!
  await page.mouse.move(box.x + box.width * (8 / 32), box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * (16 / 32), box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()

  await expect(page.getByTestId('cue-readout')).toContainText('第 16 拍')
  await expect(page.locator('.stage-head h2')).toContainText('第 16 拍')

  await track.press('ArrowLeft')
  await expect(page.getByTestId('cue-readout')).toContainText('第 15.5 拍')

  await page.getByTestId('lock-current').click()
  await expect(page.getByTestId('lock-violations')).toHaveCount(0)
  await expect(page.locator('.lock-badge')).toContainText('锁定 0–15 拍')
})

test('选人试换：锁定后续候选不能动锁定段；按建议预演再确认后走位更新', async ({ page }) => {
  await gotoApp(page)
  await lockThrough(page, 8)

  // 早于锁定拍的候选会破坏锁定段
  await expect(page.getByTestId('candidate-6')).toHaveClass(/lock/)
  await expect(page.getByTestId('candidate-6')).not.toHaveClass(/safe/)
  await expect(page.getByTestId('candidate-8')).toHaveClass(/conflict/)

  // 试换对象切换
  await page.getByTestId('swap-dancer').selectOption('lu')
  await expect(page.getByTestId('ontime-count')).toContainText('23')

  await page.getByTestId('swap-dancer').selectOption('shen')
  await page.getByTestId('candidate-12').click()
  await expect(page.getByTestId('candidate-detail')).toContainText('第 12 拍')
  await expect(page.getByTestId('candidate-detail')).toContainText('可换')

  await page.getByTestId('preview-selected').click()
  await expect(page.getByTestId('preview-banner')).toContainText('尚未生效')
  await expect(page.getByTestId('confirmation-result')).toHaveCount(0)

  // 预演期间正式数据未变：取消后仍是第 8 拍
  await page.getByTestId('cancel-preview').click()
  await expect(page.getByTestId('preview-banner')).toHaveCount(0)
  await expect(page.getByTestId('dancer-shen-start-cue')).toHaveValue('8')

  await page.getByTestId('candidate-12').click()
  await page.getByTestId('preview-selected').click()
  await page.getByTestId('confirm-preview').click()
  await expect(page.getByTestId('confirmation-result')).toHaveClass(/ok/)
  await expect(page.getByTestId('confirmation-applied')).toContainText('第 12 拍')
  await expect(page.getByTestId('dancer-shen-start-cue')).toHaveValue('12')
  await expect(page.getByTestId('conflict-list')).toHaveCount(0)
})

test('预演期间改排他人，确认时按最新走位重查并退回原起步拍', async ({ page }) => {
  await gotoApp(page)
  await lockThrough(page, 8)

  await page.getByTestId('candidate-12').click()
  await page.getByTestId('preview-selected').click()
  await expect(page.getByTestId('preview-banner')).toBeVisible()

  // 期间把陆白也改到第 12 拍起步
  await setNumber(page, 'dancer-lu-start-cue', '12')
  await expect(page.getByTestId('preview-banner')).toBeVisible()

  await expect(page.getByTestId('preview-risky')).toBeVisible()

  await page.getByTestId('confirm-preview').click()
  await expect(page.getByTestId('confirmation-result')).toHaveClass(/bad/)
  await expect(page.getByTestId('confirmation-detail')).toContainText('仍保留原起步第 8 拍')
  await expect(page.getByTestId('conflict-pair')).toContainText('沈青')
  await expect(page.getByTestId('conflict-pair')).toContainText('陆白')
  await expect(page.getByTestId('conflict-pair')).toContainText('第 17')

  // 退回：正式起步拍仍是 8
  await expect(page.getByTestId('dancer-shen-start-cue')).toHaveValue('8')
})

test('预演期间延长锁定段，确认时按最新锁定范围重查并否决', async ({ page }) => {
  await gotoApp(page)
  await lockThrough(page, 8)

  await page.getByTestId('candidate-12').click()
  await page.getByTestId('preview-selected').click()

  // 预演期间把锁定延长到第 11 拍（包含沈青原起步与行进轨迹）
  await setNumber(page, 'lock-cue', '11')
  await page.getByTestId('lock-now').click()
  await expect(page.getByTestId('lock-violations')).toHaveCount(0)

  await expect(page.getByTestId('preview-risky')).toBeVisible()

  await page.getByTestId('confirm-preview').click()
  await expect(page.getByTestId('confirmation-result')).toHaveClass(/bad/)
  await expect(page.getByTestId('confirmation-detail')).toContainText('仍保留原起步第 8 拍')
  await expect(page.getByTestId('confirmation-result')).toContainText('锁定')
  await expect(page.getByTestId('dancer-shen-start-cue')).toHaveValue('8')
})

test('录入校验：起步拍/行走拍必须整数，超收队与超 8 人被拦下', async ({ page }) => {
  await gotoApp(page)

  await setNumber(page, 'dancer-shen-start-cue', '8.5')
  await expect(page.locator('.issues')).toContainText('起步拍必须是非负整数')
  await expect(page.locator('.swap .empty')).toContainText('暂不能试换')
  await expect(page.getByTestId('ontime-count')).toHaveCount(0)
  await setNumber(page, 'dancer-shen-start-cue', '8')

  await setNumber(page, 'dancer-shen-walk-cues', '0')
  await expect(page.locator('.issues')).toContainText('行走拍数必须是正整数')
  await setNumber(page, 'dancer-shen-walk-cues', '10')

  await setNumber(page, 'dancer-shen-start-cue', '30')
  await expect(page.locator('.issues')).toContainText('超过第 32 拍收队')
  await setNumber(page, 'dancer-shen-start-cue', '8')

  for (let i = 0; i < 2; i++) await page.getByTestId('add-dancer').click()
  await expect(page.getByTestId('add-dancer')).toBeDisabled()
  await expect(page.locator('.roster .count')).toContainText('8 / 8')
})

test('拍间冲突也被核验：整拍站位合格不代表安全', async ({ page }) => {
  await gotoApp(page)
  // 清空为两人：沈青 (0,0)->(2,0) 与 陆白 (1,-1)->(1,3) 在 t=0.6 穿插
  // 通过界面改坐标：保留示例里的前两位，其余移走
  for (const id of ['zhou', 'jiang', 'gu', 'li']) {
    await page.getByTestId(`dancer-row-${id}`).getByRole('button', { name: /移除/ }).click()
  }
  await expect(page.locator('.roster .count')).toContainText('2 / 8')

  await setNumber(page, 'dancer-shen-start-x', '0')
  await setNumber(page, 'dancer-shen-start-y', '0')
  await setNumber(page, 'dancer-shen-end-x', '2')
  await setNumber(page, 'dancer-shen-end-y', '0')
  await setNumber(page, 'dancer-lu-start-x', '1')
  await setNumber(page, 'dancer-lu-start-y', '0')
  await setNumber(page, 'dancer-lu-end-x', '1')
  await setNumber(page, 'dancer-lu-end-y', '2')
  await setNumber(page, 'dancer-shen-start-cue', '0')
  await setNumber(page, 'dancer-shen-walk-cues', '2')
  await setNumber(page, 'dancer-lu-start-cue', '0')
  await setNumber(page, 'dancer-lu-walk-cues', '2')

  await expect(page.getByTestId('conflict-list')).toContainText('沈青')
  await expect(page.getByTestId('conflict-list')).toContainText('陆白')
  // 整拍 0/1/2 的间距都约 1 m，穿插发生在第 0.5 拍
  await expect(page.getByTestId('conflict-list')).toContainText('第 0.5 拍')
})
