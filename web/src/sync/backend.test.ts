import { afterEach, expect, test, vi } from 'vitest'
import type { Label } from '../domain/records.ts'
import { BackendError, createBackendClient } from './backend.ts'
import type { ChangesPage } from './backend.ts'

const SUPPORT: Label = {
  id: '0b6f5a1e-1111-4e5f-9a6b-0c1d2e3f4a5b',
  createdAt: '2026-11-18T08:00:00.000Z',
  updatedAt: '2026-11-18T08:00:00.000Z',
  deleted: false,
  name: 'Support',
  billable: true,
}

const PROBLEM = {
  type: 'about:blank',
  title: 'Bad Request',
  status: 400,
  detail: 'Unknown field: sequence',
}

/** Stubs the global fetch with one answer, or a failure, for every call. */
function stubFetch(answer: () => Response | Promise<Response>) {
  const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    answer(),
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** The URL, method and body of the only fetch call. */
function onlyCall(fetch: ReturnType<typeof stubFetch>) {
  expect(fetch).toHaveBeenCalledTimes(1)
  const [input, init] = fetch.mock.calls[0]
  const url = input instanceof Request ? input.url : String(input)
  return { url, method: init?.method ?? 'GET', init }
}

function problem(): Response {
  return new Response(JSON.stringify(PROBLEM), {
    status: 400,
    headers: { 'Content-Type': 'application/problem+json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('put sends the whole record as JSON to its path', async () => {
  const fetch = stubFetch(() => new Response(null, { status: 204 }))

  await createBackendClient().put('label', SUPPORT)

  const { url, method, init } = onlyCall(fetch)
  expect(url).toBe(`/api/labels/${SUPPORT.id}`)
  expect(method).toBe('PUT')
  expect(new Headers(init?.headers).get('Content-Type')).toBe(
    'application/json',
  )
  expect(JSON.parse(String(init?.body))).toEqual(SUPPORT)
})

test('changes asks for the changes after the sequence number and gives the page', async () => {
  const page: ChangesPage = {
    labels: [SUPPORT],
    entries: [],
    contracts: [],
    expectedHours: [],
    sequence: 8,
    more: false,
  }
  const fetch = stubFetch(
    () =>
      new Response(JSON.stringify(page), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  )

  expect(await createBackendClient().changes(5)).toEqual(page)

  const { url, method } = onlyCall(fetch)
  expect(url).toBe('/api/changes?since=5')
  expect(method).toBe('GET')
})

test('a 400 is a change the backend refused, with its problem', async () => {
  stubFetch(problem)

  const error = await createBackendClient()
    .put('label', SUPPORT)
    .catch((caught: unknown) => caught)

  expect(error).toBeInstanceOf(BackendError)
  expect(error).toMatchObject({ reason: 'refused', problem: PROBLEM })
})

test('a network error means the backend is unreachable', async () => {
  stubFetch(() => Promise.reject(new TypeError('Failed to fetch')))
  const client = createBackendClient()

  for (const call of [
    () => client.put('label', SUPPORT),
    () => client.changes(0),
  ]) {
    const error = await call().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(BackendError)
    expect(error).toMatchObject({ reason: 'unreachable' })
  }
})

test('a 502 from the proxy means the backend is unreachable', async () => {
  stubFetch(() => new Response('Bad Gateway', { status: 502 }))
  const client = createBackendClient()

  for (const call of [
    () => client.put('label', SUPPORT),
    () => client.changes(0),
  ]) {
    const error = await call().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(BackendError)
    expect(error).toMatchObject({ reason: 'unreachable' })
  }
})
