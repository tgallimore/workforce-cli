/** End-to-end tests for custom-templates import. */
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {describe, expect, it} from 'vitest'

import {mockMutation} from '../../mocks/api.js'
import {disabledModel, modelId, sourceModel, templates} from './entity-import.fixtures.js'
import {type DependencyImportResult, normalizeLog, quote, testEmptyImport, testUnresolvedDependencies, useImportHarness} from './import.harness.js'
import {listModels, listTemplates, mutation} from './import.mocks.js'

const harness = useImportHarness()
const {mutations, runJson, writeDependency, writeInput} = harness

describe('custom-templates import', () => {
  describe.each([
    {label: 'resolving existing dependencies', withDependencies: false},
    {label: 'importing dependencies', withDependencies: true},
  ])('$label', ({withDependencies}) => {
    const flag = withDependencies ? ' --with-dependencies' : ''

    it('creates and updates custom templates with the global model ID', async () => {
      const file = await writeInput('templates.jsonl', templates)
      await writeDependency('ai-models', [sourceModel])
      harness.environment.use(
        listModels([disabledModel]),
        mockMutation('EnableContentGenerationModel', {data: {enableContentGenerationModel: true}}),
        listTemplates([{cmsHub: {id: 'hub-1'}, id: 'existing-template', label: 'Existing template'}]),
        mutation('UpdateContentGenerationBriefTemplate', 'updateContentGenerationBriefTemplate', 'existing-template'),
        mutation('CreateContentGenerationBriefTemplate', 'createContentGenerationBriefTemplate', 'new-template'),
      )

      const summary = await runJson<DependencyImportResult>(
        `custom-templates import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)}${flag} --force --no-backup`,
      )
      if (withDependencies) {
        expect(await harness.outputText()).toMatchInlineSnapshot(`
          "{
            "counts": {
              "created": 1,
              "deleted": 0,
              "failed": 0,
              "skipped": 0,
              "updated": 1
            },
            "dependencies": {
              "ai-model": {
                "created": 0,
                "deleted": 0,
                "failed": 0,
                "skipped": 0,
                "updated": 1
              }
            },
            "dryRun": false,
            "total": 2
          }
          "
        `)
      } else {
        expect(await harness.outputText()).toMatchInlineSnapshot(`
          "{
            "counts": {
              "created": 1,
              "deleted": 0,
              "failed": 0,
              "skipped": 0,
              "updated": 1
            },
            "dependencies": {
              "ai-model": {
                "created": 0,
                "deleted": 0,
                "failed": 0,
                "skipped": 1,
                "updated": 0
              }
            },
            "dryRun": false,
            "total": 2
          }
          "
        `)
      }

      expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 1})
      expect(mutations().map((request) => request.operation)).toEqual([
        ...(withDependencies ? ['EnableContentGenerationModel'] : []),
        'UpdateContentGenerationBriefTemplate',
        'CreateContentGenerationBriefTemplate',
      ])
      expect(harness.environment.requests({operation: 'UpdateContentGenerationBriefTemplate'})).toMatchObject([
        {variables: {input: {defaultModelId: modelId, id: 'existing-template', instructions: 'Write copy'}}},
      ])
      expect(harness.environment.requests({operation: 'CreateContentGenerationBriefTemplate'})).toMatchObject([
        {variables: {input: {cmsHubId: 'hub-1', defaultModelId: modelId, label: 'New template'}}},
      ])
    })
  })

  it('reuses a public template instead of mutating it', async () => {
    const file = await writeInput('templates.jsonl', [
      {cmsHub: null, id: 'public-template', label: 'Public template'},
    ])
    harness.environment.use(listTemplates([]))

    const summary = await runJson<DependencyImportResult>(
      `custom-templates import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --force --no-backup`,
    )
    expect(await harness.outputText()).toMatchInlineSnapshot(`
      "{
        "counts": {
          "created": 0,
          "deleted": 0,
          "failed": 0,
          "skipped": 1,
          "updated": 0
        },
        "dependencies": {},
        "dryRun": false,
        "total": 1
      }
      "
    `)

    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 1, updated: 0})
    expect(mutations()).toEqual([])
  })

  it('reports an unsupported custom-template input field as failed', async () => {
    const file = await writeInput('templates.jsonl', [{
      configuration: {inputFields: [{__typename: 'UnsupportedField', label: 'Field', name: 'field'}]},
      label: 'Invalid template',
    }])
    const log = path.join(harness.workdir, 'invalid-template.log')
    harness.environment.use(listTemplates([]))

    const summary = await runJson<DependencyImportResult>(
      `custom-templates import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --force --no-backup --log-file ${quote(log)}`,
    )
    expect(await harness.outputText()).toMatchInlineSnapshot(`
      "{
        "counts": {
          "created": 0,
          "deleted": 0,
          "failed": 1,
          "skipped": 0,
          "updated": 0
        },
        "dependencies": {},
        "dryRun": false,
        "total": 1
      }
      "
    `)

    expect(summary.counts).toMatchObject({created: 0, failed: 1, skipped: 0, updated: 0})
    expect(mutations()).toEqual([])
    expect(normalizeLog(await readFile(log, 'utf8'), harness.workdir)).toMatchInlineSnapshot(`
      "# <timestamp> — import 1 custom template(s) from "<workdir>/templates.jsonl"
      <timestamp> [INFO]  Importing 1 custom template(s) from "<workdir>/templates.jsonl"...
      <timestamp> [INFO]  Importing 1 custom template(s)...
      <timestamp> [ERROR] Failed to import custom template "Invalid template": Unsupported input field type "UnsupportedField" for field "field"
      <timestamp> [INFO]  Imported 1 custom template(s): 0 created, 0 updated, 0 deleted, 0 skipped, 1 failed
      "
    `)
  })

  testUnresolvedDependencies(harness, {
    assertOutput(output, log, withDependencies) {
      expect(output).toMatchInlineSnapshot(`
        "{
          "counts": {
            "created": 0,
            "deleted": 0,
            "failed": 0,
            "skipped": 1,
            "updated": 0
          },
          "dependencies": {},
          "dryRun": false,
          "total": 1
        }
        "
      `)
      if (withDependencies) {
        expect(log).toMatchInlineSnapshot(`
          "# <timestamp> — import 1 custom template(s) and their dependencies from "<workdir>/input.jsonl"
          <timestamp> [INFO]  Importing 1 custom template(s) and their dependencies from "<workdir>/input.jsonl"...
          <timestamp> [INFO]  Importing 1 custom template(s)...
          <timestamp> [INFO]  Skipped custom template "Existing template" (has unresolved dependencies - ai-model "Q29udGVudEdlbmVyYXRpb25Nb2RlbDpzaGFyZWQ=" (not found in the dependency files))
          <timestamp> [INFO]  Imported 1 custom template(s): 0 created, 0 updated, 0 deleted, 1 skipped, 0 failed
          "
        `)
      } else {
        expect(log).toMatchInlineSnapshot(`
          "# <timestamp> — import 1 custom template(s) from "<workdir>/input.jsonl"
          <timestamp> [INFO]  Importing 1 custom template(s) from "<workdir>/input.jsonl"...
          <timestamp> [INFO]  Importing 1 custom template(s)...
          <timestamp> [INFO]  Skipped custom template "Existing template" (has unresolved dependencies - ai-model "Q29udGVudEdlbmVyYXRpb25Nb2RlbDpzaGFyZWQ=" (not found in the dependency files))
          <timestamp> [INFO]  Imported 1 custom template(s): 0 created, 0 updated, 0 deleted, 1 skipped, 0 failed
          "
        `)
      }
    },
    command: 'custom-templates',
    item: templates[0],
    list: () => listTemplates([]),
  })

  testEmptyImport(harness, 'custom-templates', true, (error) => {
    expect(error).toMatchInlineSnapshot(`
      " ›   Error: No custom templates found in "<workdir>/empty.json"
      "
    `)
  })
})
