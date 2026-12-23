/** Shared setup and assertions for the entity import end-to-end specs. */
import type {RequestHandler} from 'msw'

import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {afterAll, afterEach, beforeAll, beforeEach, expect, it} from 'vitest'

import {type FakeEnvironment, startFakeEnvironment} from '../../support/fake-environment.js'
import {inRecordedTerminal} from '../../support/terminal.js'

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url))
export const quote = (value: string) => `'${value.replaceAll("'", String.raw`'\''`)}'`
export const jsonl = (items: object[]) => items.map((item) => JSON.stringify(item)).join('\n')
export const normalizeLog = (text: string, workdir: string) =>
  text.replaceAll(workdir, '<workdir>').replaceAll(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, '<timestamp>')

type Counts = {created: number; failed: number; skipped: number; updated: number}
export type ImportResult = {counts: Counts; dryRun: boolean; total: number}
export type DependencyImportResult = ImportResult & {dependencies: Record<string, Counts>}
export type HubResult = {counts: Record<string, Counts>; dryRun: boolean; total: number}

export function useImportHarness() {
  let environment: FakeEnvironment
  let workdir: string
  let dependencies: string
  let output: string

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

  const inTerminal = (callback: Parameters<typeof inRecordedTerminal>[1], cols = 120) =>
    inRecordedTerminal({cols, cwd: repoRoot, env: {...environment.env, OCLIF_COLUMNS: '300'}, rows: 35}, callback)
  const mutations = () => environment.requests({type: 'mutation'})

  async function writeInput(name: string, items: object[]): Promise<string> {
    const file = path.join(workdir, name)
    await writeFile(file, jsonl(items))
    return file
  }

  async function writeDependency(name: string, items: object[]): Promise<void> {
    await writeFile(path.join(dependencies, `${name}.jsonl`), jsonl(items))
  }

  async function result<T>(): Promise<T> {
    return JSON.parse(await readFile(output, 'utf8')) as T
  }

  async function outputText(): Promise<string> {
    return (await readFile(output, 'utf8')).replaceAll(workdir, '<workdir>')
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

  return {
    createdFlowDefinition,
    get dependencies() {
      return dependencies
    },
    get environment() {
      return environment
    },
    inTerminal,
    mutations,
    get output() {
      return output
    },
    outputText,
    result,
    runJson,
    get workdir() {
      return workdir
    },
    writeDependency,
    writeInput,
  }
}

type ImportHarness = ReturnType<typeof useImportHarness>

/** Register the common empty-file check in the owning entity's spec. */
export function testEmptyImport(
  harness: ImportHarness,
  command: string,
  dependency: boolean,
  assertError: (error: string) => void,
): void {
  it(`${command} import rejects an empty file without API calls`, async () => {
    const file = path.join(harness.workdir, 'empty.json')
    const error = path.join(harness.workdir, 'error.txt')
    await writeFile(file, '[]')
    const dir = dependency ? ` --dependencies-dir ${quote(harness.dependencies)}` : ''

    await harness.inTerminal(async (terminal) => {
      await terminal.submit(
        `node bin/run.js ${command} import --file ${quote(file)}${dir} --force --no-backup 2> ${quote(error)}`,
      )
      await terminal.waitCommand()
      await terminal.expectExitCode(2)
    })
    assertError((await readFile(error, 'utf8')).replaceAll(harness.workdir, '<workdir>'))
    expect(harness.environment.requests()).toEqual([])
  })
}

/** Register missing-dependency checks for both import modes in the owning entity's spec. */
export function testUnresolvedDependencies(
  harness: ImportHarness,
  options: {
    assertOutput: (output: string, log: string, withDependencies: boolean) => void
    command: string
    item: object
    list: () => RequestHandler
  },
): void {
  it.each([
    {label: 'resolve-only', withDependencies: false},
    {label: 'with dependencies', withDependencies: true},
  ])('skips when dependency files are missing ($label)', async ({withDependencies}) => {
    const file = await harness.writeInput('input.jsonl', [options.item])
    const log = path.join(harness.workdir, 'unresolved.log')
    harness.environment.use(options.list())
    const flag = withDependencies ? ' --with-dependencies' : ''

    const summary = await harness.runJson<DependencyImportResult>(
      `${options.command} import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)}${flag} --force --no-backup --log-file ${quote(log)}`,
    )

    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 1, updated: 0})
    expect(harness.mutations()).toEqual([])
    options.assertOutput(await harness.outputText(), normalizeLog(await readFile(log, 'utf8'), harness.workdir), withDependencies)
  })
}
