/** End-to-end tests for tones import. */
import {describe, expect, it} from 'vitest'

import {type ImportResult, quote, testEmptyImport, useImportHarness} from './import.harness.js'
import {createTone, listTones, updateTone} from './import.mocks.js'

const harness = useImportHarness()
const {mutations, runJson, writeInput} = harness

describe('tones import', () => {
  it('creates and updates a simple entity using its own mutation inputs', async () => {
    const file = await writeInput('tones.jsonl', [
      {description: 'Updated tone', id: 'source-existing', label: 'Existing tone'},
      {description: 'New tone', id: 'source-new', label: 'New tone'},
    ])
    harness.environment.use(listTones([{description: 'Old tone', id: 'existing-tone', label: 'Existing tone'}]), createTone(), updateTone())

    const summary = await runJson<ImportResult>(`tones import --file ${quote(file)} --force --no-backup`)

    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 1})
    expect(mutations().map((request) => request.operation)).toEqual([
      'UpdateContentGenerationTone',
      'CreateContentGenerationTone',
    ])
    expect(harness.environment.requests({operation: 'UpdateContentGenerationTone'})).toMatchObject([
      {variables: {input: {description: 'Updated tone', id: 'existing-tone', label: 'Existing tone'}}},
    ])
    expect(harness.environment.requests({operation: 'CreateContentGenerationTone'})).toMatchObject([
      {variables: {input: {cmsHubId: 'hub-1', description: 'New tone', label: 'New tone'}}},
    ])
  })

  it('does not mutate tones with ambiguous source labels', async () => {
    const file = await writeInput('tones.jsonl', [
      {description: 'First', id: 'source-first', label: 'Duplicate tone'},
      {description: 'Second', id: 'source-second', label: 'Duplicate tone'},
    ])
    harness.environment.use(listTones([]))

    const summary = await runJson<ImportResult>(`tones import --file ${quote(file)} --force --no-backup`)

    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 2, updated: 0})
    expect(mutations()).toEqual([])
  })

  testEmptyImport(harness, 'tones', false)
})
