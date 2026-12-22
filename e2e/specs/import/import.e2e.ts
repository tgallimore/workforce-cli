/** End-to-end import decisions, dependency orchestration, and backup behavior. */
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from 'vitest'

import {type FakeEnvironment, startFakeEnvironment} from '../../support/fake-environment.js'
import {inRecordedTerminal} from '../../support/terminal.js'
import {
  audiences,
  dependencyFlow,
  existingFlow,
  existingFlowId,
  flowInputs,
  newFlowId,
  sourceAudienceId,
  targetAudience,
  targetAudienceId,
  tone,
} from './import.fixtures.js'
import {
  createAudience,
  createFlow,
  createTone,
  getExistingFlow,
  listAudiences,
  listFlows,
  listTones,
  statefulFlows,
  updateFlow,
  updateTone,
} from './import.mocks.js'

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url))
const quote = (value: string) => `'${value.replaceAll("'", String.raw`'\''`)}'`
const jsonl = (items: object[]) => items.map((item) => JSON.stringify(item)).join('\n')
const mutations = () => environment.requests({type: 'mutation'})

type Counts = {created: number; failed: number; skipped: number; updated: number}
type ImportResult = {
  counts: Counts
  dryRun: boolean
  total: number
}
type DependencyImportResult = ImportResult & {dependencies: Record<string, Counts>}
type HubResult = {counts: Record<string, Counts>; dryRun: boolean; total: number}

let environment: FakeEnvironment
let workdir: string
let dependencies: string
let output: string

const inTerminal = (callback: Parameters<typeof inRecordedTerminal>[1]) =>
  inRecordedTerminal({cols: 120, cwd: repoRoot, env: environment.env, rows: 35}, callback)

async function writeInput(name: string, items: object[]): Promise<string> {
  const file = path.join(workdir, name)
  await writeFile(file, jsonl(items))
  return file
}

async function writeDependencies(): Promise<void> {
  await writeFile(path.join(dependencies, 'audiences.jsonl'), jsonl(audiences))
}

async function result<T>(): Promise<T> {
  return JSON.parse(await readFile(output, 'utf8')) as T
}

async function runJson<T>(command: string): Promise<T> {
  await inTerminal(async (terminal) => {
    await terminal.submit(`node bin/run.js ${command} --json > ${quote(output)}`)
    await terminal.waitCommand()
    await terminal.expectExitCode(0)
  })
  return result<T>()
}

function createdFlowDefinition(): unknown {
  const requests = environment.requests({operation: 'CreateContentFlow'})
  expect(requests).toHaveLength(1)
  const value = requests[0].variables.flow
  if (typeof value !== 'string') throw new TypeError('Expected a serialized flow definition')
  return JSON.parse(value)
}

function expectDependencyBeforeFlow(): void {
  const operations = mutations().map((request) => request.operation)
  expect(operations).toEqual(['CreateContentGenerationAudience', 'CreateContentFlow'])
}

beforeAll(async () => {
  environment = await startFakeEnvironment()
})

beforeEach(async () => {
  await environment.reset()
  workdir = await mkdtemp(path.join(tmpdir(), 'workforce-import-e2e-'))
  dependencies = path.join(workdir, 'dependencies')
  output = path.join(workdir, 'output.json')
  await mkdir(dependencies)
})

afterEach(async () => {
  await rm(workdir, {force: true, recursive: true})
})

afterAll(async () => {
  await environment.stop()
})

describe('import decisions', () => {
  it('updates a matching flow and creates an unmatched flow', async () => {
    const file = await writeInput('flows.jsonl', flowInputs)
    environment.use(listFlows([existingFlow]), createFlow(), updateFlow())

    const summary = await runJson<ImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(dependencies)} --force --no-backup`,
    )

    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 1})
    expect(mutations().map((request) => request.operation)).toEqual(['UpdateContentFlow', 'CreateContentFlow'])
    expect(environment.requests({operation: 'UpdateContentFlow'})).toMatchObject([
      {variables: {description: 'Updated description', flow: '{"nodes":[]}', id: existingFlowId, label: 'Existing flow'}},
    ])
    expect(environment.requests({operation: 'CreateContentFlow'})).toMatchObject([
      {variables: {cmsHubId: 'hub-1', description: 'New description', flow: '{"nodes":[]}', label: 'New flow'}},
    ])
  })

  it('reads created and updated flows back from a stateful fake', async () => {
    const file = await writeInput('flows.jsonl', flowInputs)
    environment.use(...statefulFlows())

    await inTerminal(async (terminal) => {
      await terminal.submit(
        `node bin/run.js flows import --file ${quote(file)} --dependencies-dir ${quote(dependencies)} --force --no-backup --json > ${quote(output)}`,
      )
      await terminal.waitCommand()
      await terminal.expectExitCode(0)
      expect((await result<ImportResult>()).counts).toMatchObject({created: 1, failed: 0, updated: 1})

      for (const [id, description] of [[existingFlowId, 'Updated description'], [newFlowId, 'New description']]) {
        await terminal.submit(`node bin/run.js flows get --id ${quote(id)} --json > ${quote(output)}`)
        await terminal.waitCommand()
        await terminal.expectExitCode(0)
        expect(await result()).toMatchObject({description, id})
      }
    })

    expect(mutations().map((request) => request.operation)).toEqual(['UpdateContentFlow', 'CreateContentFlow'])
    expect(environment.requests({operation: 'UpdateContentFlow'})).toMatchObject([
      {variables: {description: 'Updated description', id: existingFlowId}},
    ])
    expect(environment.requests({operation: 'CreateContentFlow'})).toMatchObject([
      {variables: {cmsHubId: 'hub-1', description: 'New description', label: 'New flow'}},
    ])
  })

  it('creates and updates a simple entity using its own mutation inputs', async () => {
    const file = await writeInput('tones.jsonl', [
      {description: 'Updated tone', id: 'source-existing', label: 'Existing tone'},
      {description: 'New tone', id: 'source-new', label: 'New tone'},
    ])
    environment.use(listTones([{description: 'Old tone', id: 'existing-tone', label: 'Existing tone'}]), createTone(), updateTone())

    const summary = await runJson<ImportResult>(`tones import --file ${quote(file)} --force --no-backup`)

    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 1})
    expect(mutations().map((request) => request.operation)).toEqual([
      'UpdateContentGenerationTone',
      'CreateContentGenerationTone',
    ])
    expect(environment.requests({operation: 'UpdateContentGenerationTone'})).toMatchObject([
      {variables: {input: {description: 'Updated tone', id: 'existing-tone', label: 'Existing tone'}}},
    ])
    expect(environment.requests({operation: 'CreateContentGenerationTone'})).toMatchObject([
      {variables: {input: {cmsHubId: 'hub-1', description: 'New tone', label: 'New tone'}}},
    ])
  })
})

describe('multi-entity imports', () => {
  it('imports only referenced dependencies and rewrites their IDs', async () => {
    const file = await writeInput('flows.jsonl', [dependencyFlow])
    await writeDependencies()
    environment.use(listAudiences([]), createAudience(), listFlows([]), createFlow())

    const summary = await runJson<DependencyImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(dependencies)} --with-dependencies --force --no-backup`,
    )

    expect(summary.counts).toMatchObject({created: 1, failed: 0})
    expect(summary.dependencies.audience).toMatchObject({created: 1, failed: 0})
    expectDependencyBeforeFlow()
    expect(environment.requests({operation: 'CreateContentGenerationAudience'})).toMatchObject([
      {variables: {input: {cmsHubId: 'hub-1', label: 'Readers'}}},
    ])
    expect(createdFlowDefinition()).toEqual({audience: targetAudienceId})
  })

  it('resolves an existing dependency without mutating it', async () => {
    const file = await writeInput('flows.jsonl', [dependencyFlow])
    await writeDependencies()
    environment.use(listAudiences([targetAudience]), listFlows([]), createFlow())

    const summary = await runJson<ImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(dependencies)} --force --no-backup`,
    )

    expect(summary.counts).toMatchObject({created: 1, failed: 0})
    expect(mutations().map((request) => request.operation)).toEqual(['CreateContentFlow'])
    expect(createdFlowDefinition()).toEqual({audience: targetAudienceId})
  })

  it('imports referenced and unrelated entities from a whole hub directory', async () => {
    await writeFile(path.join(dependencies, 'flows.jsonl'), jsonl([dependencyFlow]))
    await writeFile(path.join(dependencies, 'audiences.jsonl'), jsonl([audiences[0]]))
    await writeFile(path.join(dependencies, 'tones.jsonl'), jsonl([tone]))
    environment.use(listTones([]), createTone(), listAudiences([]), createAudience(), listFlows([]), createFlow())

    const summary = await runJson<HubResult>(`hubs import --dir ${quote(dependencies)} --force --no-backup`)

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
})

describe('import safety', () => {
  it('previews changes without mutations', async () => {
    const file = await writeInput('flows.jsonl', flowInputs)
    environment.use(listFlows([existingFlow]))

    const summary = await runJson<ImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(dependencies)} --dry-run`,
    )

    expect(summary.dryRun).toBe(true)
    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 1})
    expect(mutations()).toEqual([])
  })

  it('skips a flow when its dependency is missing', async () => {
    const file = await writeInput('flows.jsonl', [dependencyFlow])
    const log = path.join(workdir, 'import.log')
    environment.use(listFlows([]))

    const summary = await runJson<ImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(dependencies)} --with-dependencies --force --no-backup --log-file ${quote(log)}`,
    )

    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 1, updated: 0})
    expect(mutations()).toEqual([])
    expect(await readFile(log, 'utf8')).toContain(`audience "${sourceAudienceId}" (not found in the dependency files)`)
  })

  it('does not mutate when confirmation is declined', async () => {
    const file = await writeInput('flows.jsonl', flowInputs)

    await inTerminal(async (terminal) => {
      await terminal.submit(
        `node bin/run.js flows import --file ${quote(file)} --dependencies-dir ${quote(dependencies)} --no-backup`,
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
    const backup = path.join(workdir, 'backup')
    environment.use(listFlows([existingFlow]), getExistingFlow(), updateFlow())

    const summary = await runJson<ImportResult>(
      `flows import --file ${quote(file)} --dependencies-dir ${quote(dependencies)} --force --backup-dir ${quote(backup)}`,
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
    expect(environment.requests().map((request) => request.operation)).toEqual([
      'ListContentFlows',
      'GetContentFlow',
      'UpdateContentFlow',
    ])
  })
})
