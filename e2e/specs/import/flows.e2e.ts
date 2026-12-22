/** End-to-end tests for flows import. */
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {describe, expect, it} from 'vitest'

import {audiences, dependencyFlow, existingFlow, existingFlowId, flowInputs, newFlowId, sourceAudienceId, targetAudience, targetAudienceId} from './import.fixtures.js'
import {type DependencyImportResult, type ImportResult, quote, testEmptyImport, useImportHarness} from './import.harness.js'
import {createAudience, createFlow, getExistingFlow, listAudiences, listFlows, statefulFlows, updateFlow} from './import.mocks.js'

const harness = useImportHarness()
const {createdFlowDefinition, inTerminal, mutations, result, runJson, writeDependency, writeInput} = harness

describe('flows import', () => {
  it('updates a matching flow and creates an unmatched flow', async () => {
    const file = await writeInput('flows.jsonl', flowInputs)
    harness.environment.use(listFlows([existingFlow]), createFlow(), updateFlow())

    const summary = await runJson<ImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --force --no-backup`,
    )

    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 1})
    expect(mutations().map((request) => request.operation)).toEqual(['UpdateContentFlow', 'CreateContentFlow'])
    expect(harness.environment.requests({operation: 'UpdateContentFlow'})).toMatchObject([
      {variables: {description: 'Updated description', flow: '{"nodes":[]}', id: existingFlowId, label: 'Existing flow'}},
    ])
    expect(harness.environment.requests({operation: 'CreateContentFlow'})).toMatchObject([
      {variables: {cmsHubId: 'hub-1', description: 'New description', flow: '{"nodes":[]}', label: 'New flow'}},
    ])
  })

  it('reads created and updated flows back from a stateful fake', async () => {
    const file = await writeInput('flows.jsonl', flowInputs)
    harness.environment.use(...statefulFlows())

    await inTerminal(async (terminal) => {
      await terminal.submit(
        `node bin/run.js flows import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --force --no-backup --json > ${quote(harness.output)}`,
      )
      await terminal.waitCommand()
      await terminal.expectExitCode(0)
      expect((await result<ImportResult>()).counts).toMatchObject({created: 1, failed: 0, updated: 1})

      for (const [id, description] of [[existingFlowId, 'Updated description'], [newFlowId, 'New description']]) {
        await terminal.submit(`node bin/run.js flows get --id ${quote(id)} --json > ${quote(harness.output)}`)
        await terminal.waitCommand()
        await terminal.expectExitCode(0)
        expect(await result()).toMatchObject({description, id})
      }
    })

    expect(mutations().map((request) => request.operation)).toEqual(['UpdateContentFlow', 'CreateContentFlow'])
    expect(harness.environment.requests({operation: 'UpdateContentFlow'})).toMatchObject([
      {variables: {description: 'Updated description', id: existingFlowId}},
    ])
    expect(harness.environment.requests({operation: 'CreateContentFlow'})).toMatchObject([
      {variables: {cmsHubId: 'hub-1', description: 'New description', label: 'New flow'}},
    ])
  })

  it('imports only referenced dependencies and rewrites their IDs', async () => {
    const file = await writeInput('flows.jsonl', [dependencyFlow])
    await writeDependency('audiences', audiences)
    harness.environment.use(listAudiences([]), createAudience(), listFlows([]), createFlow())

    const summary = await runJson<DependencyImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --with-dependencies --force --no-backup`,
    )

    expect(summary.counts).toMatchObject({created: 1, failed: 0})
    expect(summary.dependencies.audience).toMatchObject({created: 1, failed: 0})
    expect(mutations().map((request) => request.operation)).toEqual(['CreateContentGenerationAudience', 'CreateContentFlow'])
    expect(harness.environment.requests({operation: 'CreateContentGenerationAudience'})).toMatchObject([
      {variables: {input: {cmsHubId: 'hub-1', label: 'Readers'}}},
    ])
    expect(createdFlowDefinition()).toEqual({audience: targetAudienceId})
  })

  it('resolves an existing dependency without mutating it', async () => {
    const file = await writeInput('flows.jsonl', [dependencyFlow])
    await writeDependency('audiences', audiences)
    harness.environment.use(listAudiences([targetAudience]), listFlows([]), createFlow())

    const summary = await runJson<ImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --force --no-backup`,
    )

    expect(summary.counts).toMatchObject({created: 1, failed: 0})
    expect(mutations().map((request) => request.operation)).toEqual(['CreateContentFlow'])
    expect(createdFlowDefinition()).toEqual({audience: targetAudienceId})
  })

  it('skips a flow whose serialized definition is invalid', async () => {
    const file = await writeInput('flows.jsonl', [{...flowInputs[0], flow: '{invalid'}])
    const log = path.join(harness.workdir, 'invalid-flow.log')
    harness.environment.use(listFlows([]))

    const summary = await runJson<DependencyImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --force --no-backup --log-file ${quote(log)}`,
    )

    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 1, updated: 0})
    expect(mutations()).toEqual([])
    expect(await readFile(log, 'utf8')).toContain('The flow definition is not valid JSON')
  })

  it('previews changes without mutations', async () => {
    const file = await writeInput('flows.jsonl', flowInputs)
    harness.environment.use(listFlows([existingFlow]))

    const summary = await runJson<ImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --dry-run`,
    )

    expect(summary.dryRun).toBe(true)
    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 1})
    expect(mutations()).toEqual([])
  })

  it('skips a flow when its dependency is missing', async () => {
    const file = await writeInput('flows.jsonl', [dependencyFlow])
    const log = path.join(harness.workdir, 'import.log')
    harness.environment.use(listFlows([]))

    const summary = await runJson<ImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --with-dependencies --force --no-backup --log-file ${quote(log)}`,
    )

    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 1, updated: 0})
    expect(mutations()).toEqual([])
    expect(await readFile(log, 'utf8')).toContain(`audience "${sourceAudienceId}" (not found in the dependency files)`)
  })

  it('does not mutate when confirmation is declined', async () => {
    const file = await writeInput('flows.jsonl', flowInputs)

    await inTerminal(async (terminal) => {
      await terminal.submit(
        `node bin/run.js flows import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --no-backup`,
      )
      await terminal.getByText('You are about to import 2 flow(s)').expect()
      await terminal.type('n')
      await terminal.keyboard.press('Enter')
      await terminal.waitCommand()
      await terminal.expectExitCode(130)
    })

    expect(mutations()).toEqual([])
  })

  it('backs up the pre-update flow and journals the update by default', async () => {
    const file = await writeInput('flows.jsonl', [flowInputs[0]])
    const backup = path.join(harness.workdir, 'backup')
    harness.environment.use(listFlows([existingFlow]), getExistingFlow(), updateFlow())

    const summary = await runJson<ImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --force --backup-dir ${quote(backup)}`,
    )

    expect(summary.counts).toMatchObject({created: 0, failed: 0, updated: 1})
    expect(JSON.parse(await readFile(path.join(backup, 'manifest.json'), 'utf8'))).toMatchObject({
      hubId: 'hub-1',
      journal: 'journal.jsonl',
      snapshots: {flow: 1},
    })
    const snapshot = (await readFile(path.join(backup, 'flows.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    expect(snapshot).toMatchObject([{description: 'Old description', id: existingFlowId}])
    const journal = (await readFile(path.join(backup, 'journal.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    expect(journal).toMatchObject([
      {action: 'updated', kind: 'flow', previous: {file: 'flows.jsonl', id: existingFlowId}, targetId: existingFlowId},
    ])
    expect(harness.environment.requests().map((request) => request.operation)).toEqual([
      'ListContentFlows',
      'GetContentFlow',
      'UpdateContentFlow',
    ])
  })

  testEmptyImport(harness, 'flows', true)
})
