import { expect, test } from 'vitest'
import type { Label } from '../domain/records.ts'
import type { Repository } from '../domain/repository.ts'
import { ignoreReported } from './ignoreReported.ts'
import { ReportingRepository } from './reportingRepository.ts'
import { createStorageStatus } from './storageStatus.ts'

/** A repository whose every call fails with the given error. */
function failing(error: unknown): Repository<Label> {
  return {
    all: () => Promise.reject(error),
    get: () => Promise.reject(error),
    save: () => Promise.reject(error),
  }
}

function reporting(inner: Repository<Label>) {
  return new ReportingRepository(
    inner,
    createStorageStatus(),
    'timetracker.labels',
  )
}

test('swallows a failure that a reporting repository reported', async () => {
  const repository = reporting(
    failing(
      new DOMException('The quota has been exceeded.', 'QuotaExceededError'),
    ),
  )

  await expect(repository.all().catch(ignoreReported)).resolves.toBeUndefined()
})

test('swallows damaged data that a reporting repository reported', async () => {
  const repository = reporting(failing(new SyntaxError('Unexpected token')))

  await expect(
    repository
      .get('7f8c2a4e-1b3d-4e5f-9a6b-0c1d2e3f4a5b')
      .catch(ignoreReported),
  ).resolves.toBeUndefined()
})

test('rethrows any other error, so bugs are not hidden', async () => {
  const bug = new Error('bug')

  await expect(Promise.reject(bug).catch(ignoreReported)).rejects.toBe(bug)
})
