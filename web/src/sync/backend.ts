import type {
  BaseRecord,
  Contract,
  Entry,
  ExpectedHours,
  Label,
} from '../domain/records.ts'
import type { Kind } from './kinds.ts'

/** A page of changes from `GET /api/changes`; see docs/data-model.md → Sync API. */
export interface ChangesPage {
  labels: Label[]
  entries: Entry[]
  contracts: Contract[]
  expectedHours: ExpectedHours[]
  /** The highest sequence number in the page, or `since` when the page is empty. */
  sequence: number
  more: boolean
}

/** The backend's sync API. */
export interface BackendClient {
  /** Stores the whole record; the change that arrives last wins. */
  put(kind: Kind, record: BaseRecord): Promise<void>
  /** The records changed after the sequence number `since`. */
  changes(since: number): Promise<ChangesPage>
}

/**
 * Why a request failed: `unreachable` when the backend can't be reached or can't answer now, so a retry may work;
 * `refused` when it rejected the request (400), so a retry won't.
 */
export type BackendFailure = 'unreachable' | 'refused'

export class BackendError extends Error {
  readonly reason: BackendFailure
  /** The ProblemDetail of a refused request, or the error of an unreachable one. */
  readonly problem: unknown

  constructor(reason: BackendFailure, problem: unknown) {
    super(`The backend request failed: ${reason}`)
    this.name = 'BackendError'
    this.reason = reason
    this.problem = problem
  }
}

/** The path of each kind under the API. */
const PATHS: Record<Kind, string> = {
  label: 'labels',
  entry: 'entries',
  contract: 'contracts',
  expectedHours: 'expected-hours',
}

/** The JSON body of a response, or undefined when it has none or it is not JSON. */
function bodyOf(response: Response): Promise<unknown> {
  return response.json().catch(() => undefined)
}

/**
 * Sends a request with the global `fetch` and classifies a failure: 400 is refused; a network error and any other
 * failing status, such as 502 from the proxy while the backend is down, are unreachable.
 */
async function request(url: string, init?: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    throw new BackendError('unreachable', error)
  }
  if (response.status === 400) {
    throw new BackendError('refused', await bodyOf(response))
  }
  if (!response.ok) {
    throw new BackendError('unreachable', await bodyOf(response))
  }
  return response
}

/** The backend client over `fetch` on the API under `base`. */
export function createBackendClient(base = '/api'): BackendClient {
  return {
    async put(kind, record) {
      await request(`${base}/${PATHS[kind]}/${record.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record),
      })
    },
    async changes(since) {
      const response = await request(`${base}/changes?since=${since}`)
      return (await response.json()) as ChangesPage
    },
  }
}
