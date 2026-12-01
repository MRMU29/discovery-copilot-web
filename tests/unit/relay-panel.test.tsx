// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { z } from 'zod'
import { RelayPanel } from '@/components/relay/RelayPanel'

afterEach(cleanup)

const schema = z.object({ items: z.array(z.string()) })

function renderPanel(onBack?: () => void) {
  return render(
    <RelayPanel
      promptText="PROMPT TEXT"
      schema={schema}
      schemaDescription="{}"
      taskType="test-task"
      onApply={() => undefined}
      onBack={onBack}
    />,
  )
}

describe('RelayPanel', () => {
  it('给了 onBack 才渲染「返回上一步」，点它回到填写步骤', async () => {
    const onBack = vi.fn()
    renderPanel(onBack)
    expect(screen.getByText('PROMPT TEXT')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /返回上一步/ }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('没给 onBack 时不出这个按钮（避免出现点了没反应的死按钮）', () => {
    renderPanel()
    expect(screen.queryByRole('button', { name: /返回上一步/ })).toBeNull()
  })

  it('结果阶段仍能退回 Prompt，链路不断', async () => {
    renderPanel(() => undefined)
    await userEvent.click(screen.getByRole('button', { name: /粘贴/ }))
    expect(screen.getByRole('textbox')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /返回修改 Prompt/ }))
    expect(screen.getByText('PROMPT TEXT')).toBeInTheDocument()
  })
})
