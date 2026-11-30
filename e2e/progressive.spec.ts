import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

/**
 * 渐进核验：用 ?sweepPace=毫秒 放慢每拍核验节奏，
 * 实测「全表未齐」时的预演与改排。
 */
async function gotoApp(page: Page, pace = 200) {
  await page.goto(`/?sweepPace=${pace}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('晚几拍走')
  await expect(page.getByTestId('ontime-count')).toBeVisible()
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

test('全表未齐：建议一开放即可预演，未查的拍显示待查且不能预演', async ({ page }) => {
  await gotoApp(page, 200)
  await lockThrough(page, 8)

  // 建议（第 12 拍）在其余候选查完之前就开放
  await expect(page.getByTestId('recommendation')).toContainText('第 12 拍')
  await expect(page.getByTestId('recommendation')).toContainText('晚 4 拍')
  await expect(page.getByTestId('verify-progress')).toBeVisible()
  await expect(page.getByTestId('candidate-22')).toHaveClass(/pending/)
  await expect(page.getByTestId('candidate-12')).toHaveClass(/safe/)

  // 未查的拍：显示待查，预演按钮不可用
  await page.getByTestId('candidate-22').click()
  await expect(page.getByTestId('candidate-detail')).toContainText('待查')
  await expect(page.getByTestId('candidate-pending')).toContainText('暂不能预演')
  await expect(page.getByTestId('preview-selected')).toBeDisabled()

  // 全表未齐时直接按建议进入预演
  await page.getByTestId('preview-recommended').click()
  await expect(page.getByTestId('preview-banner')).toContainText('尚未生效')
  await expect(page.getByTestId('verify-progress')).toBeVisible()

  // 等待核验期间可以继续拖拍轴（候选表不被撤下）
  const track = page.getByTestId('cue-track')
  const box = (await track.boundingBox())!
  await page.mouse.move(box.x + box.width * (8 / 32), box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * (16 / 32), box.y + box.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect(page.getByTestId('cue-readout')).toContainText('第 16 拍')
  await expect(page.getByTestId('candidate-12')).toHaveClass(/safe/)
  await expect(page.getByTestId('preview-banner')).toBeVisible()

  // 等待期间改排他人：旧候选撤下重查（待查重现），预演保留
  await setNumber(page, 'dancer-lu-start-cue', '12')
  await expect(page.getByTestId('preview-banner')).toBeVisible()
  await expect(page.getByTestId('candidate-22')).toHaveClass(/pending/)

  // 新一轮核验到第 12 拍后，预演横幅提示复检不合格
  await expect(page.getByTestId('preview-risky')).toBeVisible()

  // 确认按最新正式走位重查：驳回并保留原起步拍
  await page.getByTestId('confirm-preview').click()
  await expect(page.getByTestId('confirmation-result')).toHaveClass(/bad/)
  await expect(page.getByTestId('confirmation-detail')).toContainText('仍保留原起步第 8 拍')
  await expect(page.getByTestId('conflict-pair')).toContainText('沈青')
  await expect(page.getByTestId('conflict-pair')).toContainText('陆白')
  await expect(page.getByTestId('dancer-shen-start-cue')).toHaveValue('8')

  // 改排触发的新一轮最终也会查完全表（锁定 8 + 陆白改 12 后共 11 个可换拍）
  await expect(page.getByTestId('safe-count')).toContainText('11 个', { timeout: 15000 })
  await expect(page.getByTestId('verify-progress')).toHaveCount(0)
  await expect(page.getByTestId('candidate-22')).toHaveClass(/safe/)
})

test('原拍合格：建议立即可点，其余拍继续补查', async ({ page }) => {
  await gotoApp(page, 200)
  await setNumber(page, 'min-gap', '0.5')

  // 原拍安全：第一拍核验完就开放建议，其余 22 拍仍是待查
  await expect(page.getByTestId('recommendation')).toContainText('第 8 拍')
  await expect(page.getByTestId('recommendation')).toContainText('原拍即可')
  await expect(page.getByTestId('verify-progress')).toBeVisible()
  await expect(page.getByTestId('candidate-9')).toHaveClass(/pending/)
  await expect(page.getByTestId('candidate-8')).toHaveClass(/safe/)

  // 建议可点：全表未齐时进入预演并确认成功
  await page.getByTestId('preview-recommended').click()
  await expect(page.getByTestId('preview-banner')).toBeVisible()
  await page.getByTestId('confirm-preview').click()
  await expect(page.getByTestId('confirmation-result')).toHaveClass(/ok/)
  await expect(page.getByTestId('dancer-shen-start-cue')).toHaveValue('8')

  // 其余候选继续补查，最终全表查完
  await expect(page.getByTestId('candidate-22')).toHaveClass(/safe/, { timeout: 15000 })
  await expect(page.getByTestId('verify-progress')).toHaveCount(0)
})

test('全部查完且没有合格拍才报无解', async ({ page }) => {
  await gotoApp(page, 100)
  await setNumber(page, 'min-gap', '30')

  // 核验中：不报无解，显示进行中
  await expect(page.getByTestId('recommendation-pending')).toBeVisible()
  await expect(page.getByTestId('recommendation')).not.toContainText('没有全部通过')

  // 全表查完才报无解
  await expect(page.getByTestId('recommendation')).toContainText('没有全部通过的起步拍', {
    timeout: 15000,
  })
  await expect(page.getByTestId('safe-count')).toContainText('0 个')
  await expect(page.getByTestId('candidate-8')).toHaveClass(/conflict/)
})

test('切换试换对象：撤下旧候选，按新对象重新逐拍核验', async ({ page }) => {
  await gotoApp(page, 200)
  await lockThrough(page, 8)
  await expect(page.getByTestId('recommendation')).toContainText('第 12 拍')

  // 换人：旧候选撤下，新一轮从待查开始
  await page.getByTestId('swap-dancer').selectOption('lu')
  await expect(page.getByTestId('candidate-22')).toHaveClass(/pending/)
  await expect(page.getByTestId('ontime-count')).toContainText('23')

  // 新对象的建议也会尽早开放（陆白晚 1 拍即可避开沈青）
  await expect(page.getByTestId('recommendation')).toContainText('第 9 拍')
  await expect(page.getByTestId('verify-progress')).toBeVisible()
  await expect(page.getByTestId('safe-count')).toContainText('6 个', { timeout: 15000 })
})
