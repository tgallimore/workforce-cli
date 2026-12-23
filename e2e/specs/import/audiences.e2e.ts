/** End-to-end tests for audiences import. */
import {describe, expect, it} from 'vitest'

import {audiences, targetAudience} from './import.fixtures.js'
import {type ImportResult, quote, testEmptyImport, useImportHarness} from './import.harness.js'
import {listAudiences, mutation} from './import.mocks.js'

const harness = useImportHarness()
const {mutations, runJson, writeInput} = harness

describe('audiences import', () => {
  it('creates and updates audiences by label', async () => {
    const file = await writeInput('audiences.jsonl', [
      {ageRangeMax: 40, ageRangeMin: 20, gender: 'all', id: 'source-old', label: 'Existing audience'},
      {ageRangeMax: 30, ageRangeMin: 18, gender: 'all', id: 'source-new', label: 'New audience'},
    ])
    harness.environment.use(
      listAudiences([{ageRangeMax: 60, ageRangeMin: 50, gender: 'all', id: 'target-old', label: 'Existing audience'}]),
      mutation('UpdateContentGenerationAudience', 'updateContentGenerationAudience', 'target-old'),
      mutation('CreateContentGenerationAudience', 'createContentGenerationAudience', 'target-new'),
    )

    const summary = await runJson<ImportResult>(`audiences import --file ${quote(file)} --force --no-backup`)
    expect(await harness.outputText()).toMatchInlineSnapshot(`
      "{
        "counts": {
          "created": 1,
          "deleted": 0,
          "failed": 0,
          "skipped": 0,
          "updated": 1
        },
        "dryRun": false,
        "outcomes": [
          {
            "action": "updated",
            "targetId": "target-old",
            "label": "Existing audience",
            "sourceId": "source-old"
          },
          {
            "action": "created",
            "targetId": "target-new",
            "label": "New audience",
            "sourceId": "source-new"
          }
        ],
        "total": 2
      }
      "
    `)

    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 1})
    expect(mutations().map((request) => request.operation)).toEqual([
      'UpdateContentGenerationAudience',
      'CreateContentGenerationAudience',
    ])
    expect(harness.environment.requests({operation: 'UpdateContentGenerationAudience'})).toMatchObject([
      {variables: {input: {ageRangeMax: 40, ageRangeMin: 20, id: 'target-old', label: 'Existing audience'}}},
    ])
    expect(harness.environment.requests({operation: 'CreateContentGenerationAudience'})).toMatchObject([
      {variables: {input: {ageRangeMax: 30, ageRangeMin: 18, cmsHubId: 'hub-1', label: 'New audience'}}},
    ])
  })

  it('does not mutate audiences with ambiguous target labels', async () => {
    const file = await writeInput('audiences.jsonl', [audiences[0]])
    harness.environment.use(listAudiences([{...targetAudience, id: 'first'}, {...targetAudience, id: 'second'}]))

    const summary = await runJson<ImportResult>(`audiences import --file ${quote(file)} --force --no-backup`)
    expect(await harness.outputText()).toMatchInlineSnapshot(`
      "{
        "counts": {
          "created": 0,
          "deleted": 0,
          "failed": 0,
          "skipped": 1,
          "updated": 0
        },
        "dryRun": false,
        "outcomes": [
          {
            "action": "skipped",
            "reason": "\\"Readers\\" matches more than one existing audience on the hub",
            "label": "Readers",
            "sourceId": "Q29udGVudEdlbmVyYXRpb25BdWRpZW5jZTpzb3VyY2U="
          }
        ],
        "total": 1
      }
      "
    `)

    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 1, updated: 0})
    expect(mutations()).toEqual([])
  })

  testEmptyImport(harness, 'audiences', false, (error) => {
    expect(error).toMatchInlineSnapshot(`
      " ›   Warning: ⚠️ Audiences commands are deprecated and will be removed in a future release.
       ›   Error: No audiences found in "<workdir>/empty.json"
      "
    `)
  })
})
