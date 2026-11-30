import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { SyncSnapshot } from './sync/sync.ts'
import { SyncStatus } from './SyncStatus.tsx'

/** A status source like the sync engine's, which the test changes with `set`. */
function fakeSync(initial: Partial<SyncSnapshot> = {}) {
  let snapshot: SyncSnapshot = {
    state: 'synced',
    waiting: 0,
    refused: 0,
    ...initial,
  }
  const listeners = new Set<() => void>()
  function set(change: Partial<SyncSnapshot>): void {
    snapshot = { ...snapshot, ...change }
    listeners.forEach((listener) => listener())
  }
  return {
    status: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dismissRefused: vi.fn(() => set({ refused: 0 })),
    set,
  }
}

/** The quiet label with the sync state. */
function label(container: HTMLElement): HTMLElement {
  const element = container.querySelector<HTMLElement>('.sync-status')
  if (!element) throw new Error('there is no sync label')
  return element
}

/** The text the user sees, with the white space as it shows. */
function textOf(element: HTMLElement): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim()
}

test.each<{ state: SyncSnapshot['state']; waiting: number; text: string }>([
  { state: 'synced', waiting: 0, text: '✓ Synced' },
  { state: 'syncing', waiting: 0, text: '↻ Syncing…' },
  { state: 'syncing', waiting: 2, text: '↻ Syncing…' },
  { state: 'offline', waiting: 3, text: 'Offline · 3 waiting' },
  { state: 'offline', waiting: 1, text: 'Offline · 1 waiting' },
  { state: 'offline', waiting: 0, text: 'Offline' },
  {
    state: 'unreachable',
    waiting: 3,
    text: "Can't reach the server · 3 waiting",
  },
  { state: 'unreachable', waiting: 0, text: "Can't reach the server" },
])(
  'shows $state with $waiting waiting as "$text", quietly',
  ({ state, waiting, text }) => {
    const { container } = render(
      <SyncStatus sync={fakeSync({ state, waiting })} />,
    )

    expect(textOf(label(container))).toBe(text)
    expect(label(container)).not.toHaveClass('warn')
    expect(label(container)).not.toHaveClass('err')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Dismiss' }),
    ).not.toBeInTheDocument()
  },
)

test('follows the status as it changes', () => {
  const sync = fakeSync({ state: 'syncing' })
  const { container } = render(<SyncStatus sync={sync} />)
  expect(textOf(label(container))).toBe('↻ Syncing…')

  act(() => sync.set({ state: 'unreachable', waiting: 2 }))
  expect(textOf(label(container))).toBe("Can't reach the server · 2 waiting")

  act(() => sync.set({ state: 'synced', waiting: 0 }))
  expect(textOf(label(container))).toBe('✓ Synced')
})

test('one refused change shows in the warning colour, next to the label', () => {
  const { container } = render(
    <SyncStatus sync={fakeSync({ state: 'synced', refused: 1 })} />,
  )

  const alert = screen.getByRole('alert')
  expect(textOf(alert)).toBe('1 change refused by the server')
  expect(alert).toHaveClass('warn')
  expect(label(container)).toHaveTextContent('✓ Synced')
  expect(label(container)).not.toHaveClass('warn')
})

test('more refused changes show in the plural', () => {
  render(<SyncStatus sync={fakeSync({ state: 'synced', refused: 2 })} />)

  expect(textOf(screen.getByRole('alert'))).toBe(
    '2 changes refused by the server',
  )
})

test('dismissing the refused changes tells the sync and hides the message', async () => {
  const user = userEvent.setup()
  const sync = fakeSync({ state: 'synced', refused: 2 })
  const { container } = render(<SyncStatus sync={sync} />)

  await user.click(screen.getByRole('button', { name: 'Dismiss' }))

  expect(sync.dismissRefused).toHaveBeenCalledOnce()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Dismiss' }),
  ).not.toBeInTheDocument()
  expect(label(container)).toHaveTextContent('✓ Synced')
})

test('a change refused later shows the message', () => {
  const sync = fakeSync({ state: 'syncing' })
  render(<SyncStatus sync={sync} />)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  act(() => sync.set({ state: 'synced', refused: 1 }))

  expect(screen.getByRole('alert')).toHaveTextContent(
    '1 change refused by the server',
  )
})
