/** End-to-end tests for hubs import. */
import {readFile, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {describe, expect, it} from 'vitest'

import {audiences, dependencyFlow, targetAudienceId, tone} from './import.fixtures.js'
import {type HubResult, jsonl, quote, useImportHarness} from './import.harness.js'
import {createAudience, createFlow, createTone, listAudiences, listFlows, listTones} from './import.mocks.js'

const harness = useImportHarness()
const {createdFlowDefinition, inTerminal, mutations, runJson} = harness

describe('hubs import', () => {
  it('imports referenced and unrelated entities from a whole hub directory', async () => {
    await writeFile(path.join(harness.dependencies, 'flows.jsonl'), jsonl([dependencyFlow]))
    await writeFile(path.join(harness.dependencies, 'audiences.jsonl'), jsonl([audiences[0]]))
    await writeFile(path.join(harness.dependencies, 'tones.jsonl'), jsonl([tone]))
    harness.environment.use(listTones([]), createTone(), listAudiences([]), createAudience(), listFlows([]), createFlow())

    const summary = await runJson<HubResult>(`hubs import --dir ${quote(harness.dependencies)} --force --no-backup`)

    expect(summary.total).toBe(3)
    expect(summary.counts).toMatchObject({
      audience: {created: 1, failed: 0},
      flow: {created: 1, failed: 0},
      tone: {created: 1, failed: 0},
    })
    expect(mutations().map((request) => request.operation)).toEqual([
      'CreateContentGenerationTone',
      'CreateContentGenerationAudience',
      'CreateContentFlow',
    ])
    expect(createdFlowDefinition()).toEqual({audience: targetAudienceId})
  })

  it('hubs import rejects a directory with no entity files', async () => {
    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js hubs import --dir ${quote(harness.dependencies)} --force --no-backup`)
      await terminal.waitCommand()
      await terminal.getByText('No entities found').expect()
      await terminal.expectExitCode(2)
    })
    expect(harness.environment.requests()).toEqual([])
  })

  it('hubs import refuses a backup taken from another hub', async () => {
    await writeFile(path.join(harness.dependencies, 'manifest.json'), JSON.stringify({hubId: 'other-hub', profile: 'source'}))
    const error = path.join(harness.workdir, 'backup-error.txt')
    await inTerminal(async (terminal) => {
      await terminal.submit(`node bin/run.js hubs import --dir ${quote(harness.dependencies)} --force --no-backup 2> ${quote(error)}`)
      await terminal.waitCommand()
      await terminal.expectExitCode(2)
    })
    expect(await readFile(error, 'utf8')).toContain('is a backup of hub')
    expect(harness.environment.requests()).toEqual([])
  })
})
