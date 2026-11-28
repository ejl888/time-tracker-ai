/** What went wrong with the browser's storage; `damaged` is stored data that can't be read. */
export type StorageProblem = 'save' | 'read' | 'damaged'

/** A storage action that succeeded. */
export type StorageAction = 'read' | 'save'

/** The open storage problems, shared by all repositories, to show one app-wide message. */
export interface StorageStatus {
  /** The most recently reported problem that is still open. */
  problem(): StorageProblem | undefined
  /**
   * Reports a problem of the repository `source`. There is at most one open save problem, plus one read or damaged
   * problem per repository; a new one replaces the open one of the same kind.
   */
  fail(problem: StorageProblem, source: string): void
  /**
   * Reports a successful action of the repository `source`: any save clears the save problem; a read clears only
   * the read or damaged problem of the same repository.
   */
  succeed(action: StorageAction, source: string): void
  /** Clears every open problem. */
  dismiss(): void
  /** How many failures were reported, also repeats of the current problem. */
  failures(): number
  /** Calls the listener on every change; returns a function that stops it. */
  subscribe(listener: () => void): () => void
}

interface OpenProblem {
  problem: StorageProblem
  source: string
}

/** Whether a successful action clears the open problem. */
function clears(
  open: OpenProblem,
  action: StorageAction,
  source: string,
): boolean {
  if (open.problem === 'save') return action === 'save'
  return action === 'read' && source === open.source
}

/** The action whose success clears the problem; a new problem replaces the open one this action would clear. */
function clearedBy(problem: StorageProblem): StorageAction {
  return problem === 'save' ? 'save' : 'read'
}

export function createStorageStatus(): StorageStatus {
  /** Open problems, oldest first. */
  let open: OpenProblem[] = []
  let failures = 0
  const listeners = new Set<() => void>()

  function set(next: OpenProblem[]) {
    if (
      next.length === open.length &&
      next.every((item, i) => item === open[i])
    )
      return
    open = next
    listeners.forEach((listener) => listener())
  }

  function without(action: StorageAction, source: string): OpenProblem[] {
    return open.filter((item) => !clears(item, action, source))
  }

  return {
    problem: () => open.at(-1)?.problem,
    fail(problem, source) {
      failures++
      set([...without(clearedBy(problem), source), { problem, source }])
    },
    succeed(action, source) {
      set(without(action, source))
    },
    dismiss: () => set([]),
    failures: () => failures,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
