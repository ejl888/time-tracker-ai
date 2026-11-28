import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// A file's first render can take over a second on a busy CI runner, so findBy and waitFor wait up to 3 s.
configure({ asyncUtilTimeout: 3000 })

// Vitest globals are off, so Testing Library cannot register its own cleanup.
afterEach(() => {
  cleanup()
})
