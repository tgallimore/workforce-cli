/** End-to-end tests for custom-templates import. */
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {describe, expect, it} from 'vitest'

import {mockMutation} from '../../mocks/api.js'
import {disabledModel, modelId, sourceModel, templates} from './entity-import.fixtures.js'
import {type DependencyImportResult, quote, testEmptyImport, testUnresolvedDependencies, useImportHarness} from './import.harness.js'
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

    expect(summary.counts).toMatchObject({created: 0, failed: 1, skipped: 0, updated: 0})
    expect(mutations()).toEqual([])
    expect(await readFile(log, 'utf8')).toContain('Unsupported input field type')
  })

  testUnresolvedDependencies(harness, {command: 'custom-templates', item: templates[0], list: () => listTemplates([]), missing: modelId})

  testEmptyImport(harness, 'custom-templates', true)
})
