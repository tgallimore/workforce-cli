/** End-to-end tests for extensions import. */
import {describe, expect, it} from 'vitest'

import {mockMutation} from '../../mocks/api.js'
import {sourceExtension, targetExtension, targetExtensionId} from './entity-import.fixtures.js'
import {type ImportResult, quote, testEmptyImport, useImportHarness} from './import.harness.js'
import {listExtensions, mutation} from './import.mocks.js'

const harness = useImportHarness()
const {mutations, runJson, writeInput} = harness

describe('extensions import', () => {
  it('creates and updates owned extensions but reuses a public extension', async () => {
    const file = await writeInput('extensions.jsonl', [
      {...sourceExtension, id: 'source-existing', label: 'Existing extension'},
      {...sourceExtension, id: 'source-new', label: 'New extension'},
      {...sourceExtension, id: 'public-extension', label: 'Public extension', visibility: 'PUBLIC'},
    ])
    harness.environment.use(
      listExtensions([{...targetExtension, id: 'target-existing', label: 'Existing extension'}]),
      mockMutation('CreateExtension', {data: {createExtension: {...targetExtension, id: 'target-new'}}}),
      mutation('UpdateExtension', 'updateExtension', 'target-existing'),
    )

    const summary = await runJson<ImportResult>(`extensions import --file ${quote(file)} --force --no-backup`)
    expect(await harness.outputText()).toMatchInlineSnapshot(`
      "{
        "counts": {
          "created": 1,
          "deleted": 0,
          "failed": 0,
          "skipped": 1,
          "updated": 1
        },
        "dryRun": false,
        "outcomes": [
          {
            "action": "updated",
            "targetId": "target-existing",
            "label": "Existing extension",
            "sourceId": "source-existing"
          },
          {
            "action": "created",
            "targetId": "target-new",
            "label": "New extension",
            "sourceId": "source-new"
          },
          {
            "action": "skipped",
            "reason": "managed externally - globally installed and available on every hub",
            "targetId": "public-extension",
            "label": "Public extension",
            "sourceId": "public-extension"
          }
        ],
        "total": 3
      }
      "
    `)

    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 1, updated: 1})
    expect(mutations().map((request) => request.operation)).toEqual(['UpdateExtension', 'CreateExtension'])
    expect(harness.environment.requests({operation: 'UpdateExtension'})).toMatchObject([
      {variables: {id: 'target-existing', label: 'Existing extension'}},
    ])
    expect(harness.environment.requests({operation: 'CreateExtension'})).toMatchObject([
      {variables: {cmsHubId: 'hub-1', label: 'New extension', url: sourceExtension.url}},
    ])
  })

  it('applies non-default extension visibility after creation', async () => {
    const file = await writeInput('extensions.jsonl', [{...sourceExtension, visibility: 'UNLISTED'}])
    harness.environment.use(
      listExtensions([]),
      mockMutation('CreateExtension', {data: {createExtension: targetExtension}}),
      mutation('UpdateExtension', 'updateExtension', targetExtensionId),
    )

    const summary = await runJson<ImportResult>(`extensions import --file ${quote(file)} --force --no-backup`)
    expect(await harness.outputText()).toMatchInlineSnapshot(`
      "{
        "counts": {
          "created": 1,
          "deleted": 0,
          "failed": 0,
          "skipped": 0,
          "updated": 0
        },
        "dryRun": false,
        "outcomes": [
          {
            "action": "created",
            "targetId": "RXh0ZW5zaW9uOnRhcmdldA==",
            "label": "Shared extension",
            "sourceId": "RXh0ZW5zaW9uOnNvdXJjZQ=="
          }
        ],
        "total": 1
      }
      "
    `)

    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 0})
    expect(mutations().map((request) => request.operation)).toEqual(['CreateExtension', 'UpdateExtension'])
    expect(harness.environment.requests({operation: 'UpdateExtension'})).toMatchObject([
      {variables: {id: targetExtensionId, visibility: 'UNLISTED'}},
    ])
  })

  testEmptyImport(harness, 'extensions', false, (error) => {
    expect(error).toMatchInlineSnapshot(`
      " ›   Error: No extensions found in "<workdir>/empty.json"
      "
    `)
  })
})
