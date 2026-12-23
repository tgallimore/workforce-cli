/**
 * Spec for `workforce flows enable` and `flows disable`, plus the regression checks on `flows duplicate`, `get`,
 * `export`, `delete` and `update`.
 *
 * `flowA` lives on the profile's hub (`hub-1`), `flowB` on another hub (`hub-2`) reachable with the `hub-b` profile.
 */
import {fileURLToPath} from 'node:url'
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest'

import {rejectToken} from '../../mocks/auth.js'
import {type FakeEnvironment, startFakeEnvironment} from '../../support/fake-environment.js'
import {inRecordedTerminal} from '../../support/terminal.js'
import {
  createFlow,
  deleteFlow,
  getFlowA,
  getFlowB,
  getFlowWithInvalidId,
  getFlowWithoutHub,
  setFlowStatus,
  setFlowStatusFails,
  updateFlow,
} from './set-flow-status.mocks.js'

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url))

let environment: FakeEnvironment

const mutations = () => environment.requests({type: 'mutation'})
const mutationFields = () => mutations().map((request) => request.field)
const mutationStatuses = () => mutations().map((request) => (request.variables.input as {status: string}).status)
const mutationTokens = () => mutations().map((request) => request.token)
const variablesOf = (operation: string, name: string) =>
  environment.requests({operation}).map((request) => request.variables[name])

const inTerminal = (callback: Parameters<typeof inRecordedTerminal>[1]) =>
  inRecordedTerminal({cols: 150, cwd: repoRoot, env: {...environment.env, OCLIF_COLUMNS: '300'}, rows: 30}, callback)

beforeAll(async () => {
  environment = await startFakeEnvironment()
})

beforeEach(async () => {
  await environment.reset()
})

afterAll(async () => {
  await environment.stop()
})

const setStatusCommands = [
  {command: 'enable', initial: 'DISABLED', section: 1, target: 'ENABLED'},
  {command: 'disable', initial: 'ENABLED', section: 2, target: 'DISABLED'},
] as const

describe.each(setStatusCommands)('flows $command', ({command, initial, section, target}) => {
  const prompt = `Are you sure you want to ${command} flow "flowA"?`

  it(`${section}.1: answering y changes the flow status`, async () => {
    environment.use(getFlowA(initial))
    environment.use(setFlowStatus())

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command} --id flowA`)
      await terminal.getByText(prompt).expect()
      await terminal.type('y')
      await terminal.keyboard.press('Enter')
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id flowA
          ✔ Are you sure you want to enable flow "flowA"? Yes
          Enabled flow "flowA"
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id flowA
          ✔ Are you sure you want to disable flow "flowA"? Yes
          Disabled flow "flowA"
          >"
        `)
      }

      await terminal.expectExitCode(0)
      environment.use(getFlowA(target))
      await terminal.submit('node bin/run.js flows get --id flowA --json 2>/dev/null')
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id flowA
          ✔ Are you sure you want to enable flow "flowA"? Yes
          Enabled flow "flowA"
          > node bin/run.js flows get --id flowA --json 2>/dev/null
          {
            "cmsHub": {
              "id": "hub-1"
            },
            "createdDate": "2026-01-01T00:00:00.000Z",
            "description": "Generates product descriptions",
            "flow": "definitionA",
            "id": "flowA",
            "label": "Product descriptions",
            "lastRunDate": null,
            "status": "ENABLED",
            "updatedDate": "2026-01-02T00:00:00.000Z"
          }
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id flowA
          ✔ Are you sure you want to disable flow "flowA"? Yes
          Disabled flow "flowA"
          > node bin/run.js flows get --id flowA --json 2>/dev/null
          {
            "cmsHub": {
              "id": "hub-1"
            },
            "createdDate": "2026-01-01T00:00:00.000Z",
            "description": "Generates product descriptions",
            "flow": "definitionA",
            "id": "flowA",
            "label": "Product descriptions",
            "lastRunDate": null,
            "status": "DISABLED",
            "updatedDate": "2026-01-02T00:00:00.000Z"
          }
          >"
        `)
      }

      await terminal.expectExitCode(0)
      expect(mutationStatuses()).toEqual([target])
    })
  })

  it(`${section}.2: answering n aborts without a mutation`, async () => {
    environment.use(getFlowA(initial))
    environment.use(setFlowStatus())

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command} --id flowA`)
      await terminal.getByText(prompt).expect()
      await terminal.type('n')
      await terminal.keyboard.press('Enter')
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id flowA
          ✔ Are you sure you want to enable flow "flowA"? No
          Aborted
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id flowA
          ✔ Are you sure you want to disable flow "flowA"? No
          Aborted
          >"
        `)
      }

      await terminal.expectExitCode(130)
      expect(mutationFields()).toEqual([])
    })
  })

  it(`${section}.3: --force skips the prompt`, async () => {
    environment.use(getFlowA(initial))
    environment.use(setFlowStatus())

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command} --id flowA --force`)
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id flowA --force
          Enabled flow "flowA"
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id flowA --force
          Disabled flow "flowA"
          >"
        `)
      }

      await terminal.expectExitCode(0)
      expect(mutationStatuses()).toEqual([target])
    })
  })

  it(`${section}.4: --force on a flow already in the target status still sends the change`, async () => {
    environment.use(getFlowA(target))
    environment.use(setFlowStatus())

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command} --id flowA --force`)
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id flowA --force
          Enabled flow "flowA"
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id flowA --force
          Disabled flow "flowA"
          >"
        `)
      }

      await terminal.expectExitCode(0)
      expect(mutationFields()).toEqual(['setContentFlowStatus'])
    })
  })

  it(`${section}.5: --force --json prints only JSON on stdout`, async () => {
    environment.use(getFlowA(initial))
    environment.use(setFlowStatus())

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command} --id flowA --force --json 2>/dev/null`)
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id flowA --force --json 2>/dev/null
          {
            "id": "flowA",
            "status": "ENABLED"
          }
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id flowA --force --json 2>/dev/null
          {
            "id": "flowA",
            "status": "DISABLED"
          }
          >"
        `)
      }

      await terminal.expectExitCode(0)
    })
  })

  it(`${section}.6: --id omitted on a TTY prompts for the Flow ID`, async () => {
    environment.use(getFlowA(initial))
    environment.use(setFlowStatus())

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command}`)
      await terminal.getByText('Flow ID').expect()
      await terminal.type('flowA')
      await terminal.keyboard.press('Enter')
      await terminal.getByText(prompt).expect()
      await terminal.type('y')
      await terminal.keyboard.press('Enter')
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable
          ✔ Flow ID flowA
          ✔ Are you sure you want to enable flow "flowA"? Yes
          Enabled flow "flowA"
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable
          ✔ Flow ID flowA
          ✔ Are you sure you want to disable flow "flowA"? Yes
          Disabled flow "flowA"
          >"
        `)
      }

      await terminal.expectExitCode(0)
    })
  })

  it(`${section}.7: --id omitted without a TTY errors and does not hang`, async () => {
    await inTerminal(async (terminal) => {
      await terminal.submit(`set -o pipefail; node bin/run.js flows ${command} 2>&1 | cat`)
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> set -o pipefail; node bin/run.js flows enable 2>&1 | cat
           ›   Error: The --id flag is required
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> set -o pipefail; node bin/run.js flows disable 2>&1 | cat
           ›   Error: The --id flag is required
          >"
        `)
      }

      await terminal.expectExitCode(2)
    })
  })

  it(`${section}.8: an unknown id is reported as not on the hub`, async () => {
    environment.use(getFlowWithInvalidId())
    environment.use(setFlowStatus())

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command} --id bogus`)
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id bogus
           ›   Error: Flow "bogus" does not exist on the hub assigned to profile "e2e"
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id bogus
           ›   Error: Flow "bogus" does not exist on the hub assigned to profile "e2e"
          >"
        `)
      }

      await terminal.expectExitCode(2)
      expect(mutationFields()).toEqual([])
    })
  })

  it(`${section}.9: a hub B flow while the profile is on hub A is reported as not on the hub`, async () => {
    await environment.addProfile('hub-b', {hubId: 'hub-2', token: 'token-b'})
    environment.use(getFlowB(initial))
    environment.use(setFlowStatus())

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command} --id flowB --force`)
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id flowB --force
           ›   Error: Flow "flowB" does not exist on the hub assigned to profile "e2e"
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id flowB --force
           ›   Error: Flow "flowB" does not exist on the hub assigned to profile "e2e"
          >"
        `)
      }

      await terminal.expectExitCode(2)
      expect(mutationFields()).toEqual([])
    })
  })

  it(`${section}.10: the API rejecting the update fails the command`, async () => {
    environment.use(getFlowA(initial))
    environment.use(setFlowStatusFails())

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command} --id flowA --force`)
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id flowA --force
           ›   Error: Failed to set flow "flowA" to ENABLED
           ›
           ›   A detailed report has been saved to:
           ›     <home>/.amplience/workforce/logs/error.log
           ›
           ›   Re-run with --verbose (or set DEBUG=1) to print the full stack trace.
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id flowA --force
           ›   Error: Failed to set flow "flowA" to DISABLED
           ›
           ›   A detailed report has been saved to:
           ›     <home>/.amplience/workforce/logs/error.log
           ›
           ›   Re-run with --verbose (or set DEBUG=1) to print the full stack trace.
          >"
        `)
      }

      await terminal.expectExitCode(1)
    })
  })

  it(`${section}.11: a flow with a null cmsHub is treated as not on the hub`, async () => {
    environment.use(getFlowWithoutHub())
    environment.use(setFlowStatus())

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command} --id flowA --force`)
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id flowA --force
           ›   Error: Flow "flowA" does not exist on the hub assigned to profile "e2e"
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id flowA --force
           ›   Error: Flow "flowA" does not exist on the hub assigned to profile "e2e"
          >"
        `)
      }

      await terminal.expectExitCode(2)
      expect(mutationFields()).toEqual([])
    })
  })

  it(`${section}.12: a bad or expired token gives a friendly error`, async () => {
    environment.use(getFlowA(initial))
    environment.use(setFlowStatus())
    environment.use(rejectToken('fake-token'))

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command} --id flowA --force`)
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id flowA --force
           ›   Error: Authentication failed. Check your credentials with "workforce whoami".
           ›
           ›   A detailed report has been saved to:
           ›     <home>/.amplience/workforce/logs/error.log
           ›
           ›   Re-run with --verbose (or set DEBUG=1) to print the full stack trace.
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id flowA --force
           ›   Error: Authentication failed. Check your credentials with "workforce whoami".
           ›
           ›   A detailed report has been saved to:
           ›     <home>/.amplience/workforce/logs/error.log
           ›
           ›   Re-run with --verbose (or set DEBUG=1) to print the full stack trace.
          >"
        `)
      }

      await terminal.expectExitCode(1)
    })
  })

  it(`${section}.13: --profile works with the hub B flow`, async () => {
    await environment.addProfile('hub-b', {hubId: 'hub-2', token: 'token-b'})
    environment.use(getFlowB(initial))
    environment.use(setFlowStatus())

    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js flows ${command} --id flowB --force --profile hub-b`)
      await terminal.waitCommand()
      await terminal.waitReady()
      if (command === 'enable') {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows enable --id flowB --force --profile hub-b
          Enabled flow "flowB"
          >"
        `)
      } else {
        expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
          "> node bin/run.js flows disable --id flowB --force --profile hub-b
          Disabled flow "flowB"
          >"
        `)
      }

      await terminal.expectExitCode(0)
      expect(mutationTokens()).toEqual(['token-b'])
    })
  })
})

describe('flows duplicate', () => {
  it('3.1: duplicates a hub A flow', async () => {
    environment.use(getFlowA('DISABLED'))
    environment.use(createFlow())

    await inTerminal(async (terminal) => {
      // The description prompt appears because stderr is a TTY; Enter accepts the source description.
      await terminal.submit('node bin/run.js flows duplicate --id flowA --label X --force')
      await terminal.getByText('Description').expect()
      await terminal.keyboard.press('Enter')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows duplicate --id flowA --label X --force
        ✔ Description Generates product descriptions

          ┌─────────────┬────────────────────────────────┐
          │    Flow     │                                │
          ├─────────────┼────────────────────────────────┤
          │ ID          │ flowCopy                       │
          ├─────────────┼────────────────────────────────┤
          │ Label       │ X                              │
          ├─────────────┼────────────────────────────────┤
          │ Description │ Generates product descriptions │
          └─────────────┴────────────────────────────────┘
        >"
      `)
      await terminal.expectExitCode(0)
      expect(variablesOf('CreateContentFlow', 'flow')).toEqual(['definitionA'])
      expect(variablesOf('CreateContentFlow', 'cmsHubId')).toEqual(['hub-1'])
    })
  })

  it('3.2: rejects a hub B flow with a hub A profile', async () => {
    environment.use(getFlowB('DISABLED'))
    environment.use(createFlow())

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows duplicate --id flowB --label X --force')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows duplicate --id flowB --label X --force
         ›   Error: Flow "flowB" does not belong to the hub of the selected profile. To copy a flow between hubs, use "workforce flows export --flow-id <value
        > --with-dependencies" and "workforce flows import --with-dependencies" so hub-specific dependency IDs are remapped.
        >"
      `)
      await terminal.expectExitCode(2)
      expect(mutationFields()).toEqual([])
    })
  })

  it('3.3: reports an unknown id', async () => {
    environment.use(getFlowWithInvalidId())
    environment.use(createFlow())

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows duplicate --id bogus --label X --force')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows duplicate --id bogus --label X --force
         ›   Error: No flow found with id "bogus". Run "workforce flows list" to see available flow IDs.
        >"
      `)
      await terminal.expectExitCode(2)
      expect(mutationFields()).toEqual([])
    })
  })

  it('3.4: --json prints only the created flow JSON', async () => {
    environment.use(getFlowA('DISABLED'))
    environment.use(createFlow())

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows duplicate --id flowA --label X --force --json 2>/dev/null')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows duplicate --id flowA --label X --force --json 2>/dev/null
        {
          "cmsHub": {
            "id": "hub-1"
          },
          "createdDate": "2026-01-01T00:00:00.000Z",
          "description": "Generates product descriptions",
          "flow": "definitionA",
          "id": "flowCopy",
          "label": "X",
          "lastRunDate": null,
          "status": "DISABLED",
          "updatedDate": "2026-01-02T00:00:00.000Z"
        }
        >"
      `)
      await terminal.expectExitCode(0)
    })
  })
})

describe('commands using fetchContentFlow', () => {
  it('4.get: flows get returns every field including cmsHub', async () => {
    environment.use(getFlowA('DISABLED'))

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows get --id flowA --json 2>/dev/null')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows get --id flowA --json 2>/dev/null
        {
          "cmsHub": {
            "id": "hub-1"
          },
          "createdDate": "2026-01-01T00:00:00.000Z",
          "description": "Generates product descriptions",
          "flow": "definitionA",
          "id": "flowA",
          "label": "Product descriptions",
          "lastRunDate": null,
          "status": "DISABLED",
          "updatedDate": "2026-01-02T00:00:00.000Z"
        }
        >"
      `)
      await terminal.expectExitCode(0)
    })
  })

  it('4.get-missing: flows get reports an unknown id', async () => {
    environment.use(getFlowWithInvalidId())

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows get --id bogus')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows get --id bogus
         ›   Error: No flow found with id "bogus". Run "workforce flows list" to see available flow IDs.
        >"
      `)
      await terminal.expectExitCode(2)
    })
  })

  it('4.get-hubB: flows get returns a hub B flow while the profile is on hub A', async () => {
    environment.use(getFlowB('DISABLED'))

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows get --id flowB --json 2>/dev/null')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows get --id flowB --json 2>/dev/null
        {
          "cmsHub": {
            "id": "hub-2"
          },
          "createdDate": "2026-01-01T00:00:00.000Z",
          "description": "Generates product descriptions",
          "flow": "definitionA",
          "id": "flowB",
          "label": "Product descriptions",
          "lastRunDate": null,
          "status": "DISABLED",
          "updatedDate": "2026-01-02T00:00:00.000Z"
        }
        >"
      `)
      await terminal.expectExitCode(0)
    })
  })

  it('4.export: flows export --flow-id returns every field including cmsHub', async () => {
    environment.use(getFlowA('DISABLED'))

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows export --flow-id flowA --json 2>/dev/null')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows export --flow-id flowA --json 2>/dev/null
        [
          {
            "cmsHub": {
              "id": "hub-1"
            },
            "createdDate": "2026-01-01T00:00:00.000Z",
            "description": "Generates product descriptions",
            "flow": "definitionA",
            "id": "flowA",
            "label": "Product descriptions",
            "lastRunDate": null,
            "status": "DISABLED",
            "updatedDate": "2026-01-02T00:00:00.000Z"
          }
        ]
        >"
      `)
      await terminal.expectExitCode(0)
    })
  })

  it('4.export-missing: flows export --flow-id reports an unknown id', async () => {
    environment.use(getFlowWithInvalidId())

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows export --flow-id bogus')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows export --flow-id bogus
         ›   Error: No flow found with id "bogus". Run "workforce flows list" to see available flow IDs.
        >"
      `)
      await terminal.expectExitCode(2)
    })
  })

  it('4.export-hubB: flows export --flow-id returns a hub B flow while the profile is on hub A', async () => {
    environment.use(getFlowB('DISABLED'))

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows export --flow-id flowB --json 2>/dev/null')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows export --flow-id flowB --json 2>/dev/null
        [
          {
            "cmsHub": {
              "id": "hub-2"
            },
            "createdDate": "2026-01-01T00:00:00.000Z",
            "description": "Generates product descriptions",
            "flow": "definitionA",
            "id": "flowB",
            "label": "Product descriptions",
            "lastRunDate": null,
            "status": "DISABLED",
            "updatedDate": "2026-01-02T00:00:00.000Z"
          }
        ]
        >"
      `)
      await terminal.expectExitCode(0)
    })
  })

  it('4.delete: flows delete still passes the hub check', async () => {
    environment.use(getFlowA('DISABLED'))
    environment.use(deleteFlow())

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows delete --id flowA --force')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows delete --id flowA --force
        Deleted flow "flowA"
        >"
      `)
      await terminal.expectExitCode(0)
      expect(mutationFields()).toEqual(['deleteContentFlow'])
    })
  })

  it('4.delete-missing: flows delete reports an unknown id', async () => {
    environment.use(getFlowWithInvalidId())

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows delete --id bogus --force')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows delete --id bogus --force
         ›   Error: Flow "bogus" does not exist on the hub assigned to profile "e2e"
        >"
      `)
      await terminal.expectExitCode(2)
    })
  })

  it('4.update: flows update still passes the hub check', async () => {
    environment.use(getFlowA('DISABLED'))
    environment.use(updateFlow())

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows update --id flowA --label New --force')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows update --id flowA --label New --force

          ┌─────────────┬────────────────────────────────┐
          │    Flow     │                                │
          ├─────────────┼────────────────────────────────┤
          │ ID          │ flowA                          │
          ├─────────────┼────────────────────────────────┤
          │ Label       │ New                            │
          ├─────────────┼────────────────────────────────┤
          │ Description │ Generates product descriptions │
          └─────────────┴────────────────────────────────┘
        >"
      `)
      await terminal.expectExitCode(0)
      expect(variablesOf('UpdateContentFlow', 'label')).toEqual(['New'])
    })
  })

  it('4.update-missing: flows update reports an unknown id', async () => {
    environment.use(getFlowWithInvalidId())

    await inTerminal(async (terminal) => {
      await terminal.submit('node bin/run.js flows update --id bogus --label New --force')
      await terminal.waitCommand()
      await terminal.waitReady()
      expect((await terminal.text({full: true})).replaceAll(environment.home, '<home>')).toMatchInlineSnapshot(`
        "> node bin/run.js flows update --id bogus --label New --force
         ›   Error: Flow "bogus" does not exist on the hub assigned to profile "e2e"
        >"
      `)
      await terminal.expectExitCode(2)
    })
  })
})
