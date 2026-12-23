/** Spec for `workforce whoami`. */
import {fileURLToPath} from 'node:url'
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest'

import {type FakeEnvironment, startFakeEnvironment} from '../../support/fake-environment.js'
import {inRecordedTerminal} from '../../support/terminal.js'
import {whoamiMocks} from './whoami.mocks.js'

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url))

let environment: FakeEnvironment

beforeAll(async () => {
  environment = await startFakeEnvironment()
})

beforeEach(async () => {
  await environment.reset()
})

afterAll(async () => {
  await environment.stop()
})

describe('workforce whoami', () => {
  it('shows the user and hub for the default profile', async () => {
    environment.use(...whoamiMocks())

    await inRecordedTerminal({cols: 100, cwd: repoRoot, env: environment.env, rows: 30}, async (terminal) => {
      await terminal.submit('node bin/run.js whoami')
      await terminal.waitCommand()
      await terminal.waitReady()

      expect(await terminal.text({full: true})).toMatchInlineSnapshot(`
        "> node bin/run.js whoami

          ┌─────────┬──────────────────┐
          │  User   │                  │
          ├─────────┼──────────────────┤
          │ Profile │ e2e              │
          ├─────────┼──────────────────┤
          │ Name    │ Jane Doe         │
          ├─────────┼──────────────────┤
          │ Email   │ jane@example.com │
          ├─────────┼──────────────────┤
          │ ID      │ user-1           │
          └─────────┴──────────────────┘

          ┌─────────────────┬──────────┐
          │       Hub       │          │
          ├─────────────────┼──────────┤
          │ Name            │ Demo Hub │
          ├─────────────────┼──────────┤
          │ ID              │ hub-1    │
          ├─────────────────┼──────────┤
          │ Organization    │ Acme Org │
          ├─────────────────┼──────────┤
          │ Organization ID │ org-1    │
          └─────────────────┴──────────┘
        >"
      `)
      await terminal.expectExitCode(0)
    })
  })
})
