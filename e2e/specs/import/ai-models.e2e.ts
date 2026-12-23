/** End-to-end tests for ai-models import. */
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {describe, expect, it} from 'vitest'

import {mockMutation} from '../../mocks/api.js'
import {type ImportResult, normalizeLog, quote, testEmptyImport, useImportHarness} from './import.harness.js'
import {listModels} from './import.mocks.js'

const harness = useImportHarness()
const {mutations, runJson, writeInput} = harness

describe('ai-models import', () => {
  it('enables and disables models, while skipping unchanged, missing and retired models', async () => {
    const file = await writeInput('models.jsonl', [
      {enabled: true, id: 'disabled'},
      {enabled: false, id: 'enabled'},
      {enabled: true, id: 'unchanged'},
      {enabled: true, id: 'missing'},
      {enabled: true, id: 'retired'},
    ])
    const log = path.join(harness.workdir, 'models.log')
    harness.environment.use(
      listModels([
        {enabled: false, model: {id: 'disabled', label: 'Disabled'}},
        {enabled: true, model: {id: 'enabled', label: 'Enabled'}},
        {enabled: true, model: {id: 'unchanged', label: 'Unchanged'}},
        {enabled: false, model: {id: 'retired', label: 'Retired', lifecycle: {stage: 'RETIRED'}}},
      ]),
      mockMutation('EnableContentGenerationModel', {data: {enableContentGenerationModel: true}}),
      mockMutation('DisableContentGenerationModel', {data: {disableContentGenerationModel: true}}),
    )

    const summary = await runJson<ImportResult>(
      `ai-models import --file ${quote(file)} --force --no-backup --log-file ${quote(log)}`,
    )
    expect(await harness.outputText()).toMatchInlineSnapshot(`
      "{
        "counts": {
          "created": 0,
          "deleted": 0,
          "failed": 0,
          "skipped": 3,
          "updated": 2
        },
        "dryRun": false,
        "outcomes": [
          {
            "action": "updated",
            "targetId": "disabled",
            "label": "disabled",
            "sourceId": "disabled"
          },
          {
            "action": "updated",
            "targetId": "enabled",
            "label": "enabled",
            "sourceId": "enabled"
          },
          {
            "action": "skipped",
            "reason": "already enabled on this hub",
            "targetId": "unchanged",
            "label": "unchanged",
            "sourceId": "unchanged"
          },
          {
            "action": "skipped",
            "reason": "model \\"missing\\" is not available on this hub",
            "label": "missing",
            "sourceId": "missing"
          },
          {
            "action": "skipped",
            "reason": "model has been deprecated",
            "label": "retired",
            "sourceId": "retired"
          }
        ],
        "total": 5
      }
      "
    `)

    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 3, updated: 2})
    expect(mutations().map((request) => request.operation)).toEqual([
      'EnableContentGenerationModel',
      'DisableContentGenerationModel',
    ])
    expect(harness.environment.requests({operation: 'EnableContentGenerationModel'})).toMatchObject([
      {variables: {input: {cmsHubId: 'hub-1', id: 'disabled'}}},
    ])
    expect(harness.environment.requests({operation: 'DisableContentGenerationModel'})).toMatchObject([
      {variables: {input: {cmsHubId: 'hub-1', id: 'enabled'}}},
    ])
    expect(normalizeLog(await readFile(log, 'utf8'), harness.workdir)).toMatchInlineSnapshot(`
      "# <timestamp> — import 5 AI model configuration(s)
      <timestamp> [INFO]  Updated AI model configuration "disabled"
      <timestamp> [INFO]  Updated AI model configuration "enabled"
      <timestamp> [INFO]  Skipped AI model configuration "unchanged" (already enabled on this hub)
      <timestamp> [INFO]  Skipped AI model configuration "missing" (model "missing" is not available on this hub)
      <timestamp> [INFO]  Skipped AI model configuration "retired" (model has been deprecated)
      "
    `)
  })

  testEmptyImport(harness, 'ai-models', false, (error) => {
    expect(error).toMatchInlineSnapshot(`
      " ›   Error: No AI model configurations found in "<workdir>/empty.json"
      "
    `)
  })
})
