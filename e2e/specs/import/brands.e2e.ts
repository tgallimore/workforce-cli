/** End-to-end tests for brands import. */
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {describe, expect, it} from 'vitest'

import {mockMutation} from '../../mocks/api.js'
import {brands, sourceTone, targetTone, targetToneId} from './entity-import.fixtures.js'
import {type DependencyImportResult, quote, testEmptyImport, testUnresolvedDependencies, useImportHarness} from './import.harness.js'
import {listBrands, listTones, mutation} from './import.mocks.js'

const harness = useImportHarness()
const {mutations, runJson, writeDependency, writeInput} = harness

describe('brands import', () => {
  describe.each([
    {label: 'resolving existing dependencies', withDependencies: false},
    {label: 'importing dependencies', withDependencies: true},
  ])('$label', ({withDependencies}) => {
    const flag = withDependencies ? ' --with-dependencies' : ''

    it('creates and updates brands with the target tone ID', async () => {
      const file = await writeInput('brands.jsonl', brands)
      await writeDependency('tones', [sourceTone])
      harness.environment.use(
        listTones(withDependencies ? [] : [targetTone]),
        mutation('CreateContentGenerationTone', 'createContentGenerationTone', targetToneId),
        listBrands([{id: 'existing-brand', label: 'Existing brand'}]),
        mutation('UpdateContentGenerationBrandVoice', 'updateContentGenerationBrandVoice', 'existing-brand'),
        mutation('CreateContentGenerationBrandVoice', 'createContentGenerationBrandVoice', 'new-brand'),
      )

      const summary = await runJson<DependencyImportResult>(
        `brands import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)}${flag} --force --no-backup`,
      )

      expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 1})
      expect(mutations().map((request) => request.operation)).toEqual([
        ...(withDependencies ? ['CreateContentGenerationTone'] : []),
        'UpdateContentGenerationBrandVoice',
        'CreateContentGenerationBrandVoice',
      ])
      expect(harness.environment.requests({operation: 'UpdateContentGenerationBrandVoice'})).toMatchObject([
        {variables: {input: {id: 'existing-brand', label: 'Existing brand', tone: targetToneId}}},
      ])
      expect(harness.environment.requests({operation: 'CreateContentGenerationBrandVoice'})).toMatchObject([
        {variables: {input: {cmsHubId: 'hub-1', label: 'New brand', tone: targetToneId}}},
      ])
    })
  })

  it('skips dependent brands when creating their tone fails', async () => {
    const file = await writeInput('brands.jsonl', brands)
    const log = path.join(harness.workdir, 'failed-dependency.log')
    await writeDependency('tones', [sourceTone])
    harness.environment.use(
      listTones([]),
      listBrands([]),
      mockMutation('CreateContentGenerationTone', {errors: [{message: 'Tone creation rejected'}]}),
    )

    const summary = await runJson<DependencyImportResult>(
      `brands import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --with-dependencies --force --no-backup --log-file ${quote(log)}`,
    )

    expect(summary.dependencies.tone).toMatchObject({created: 0, failed: 1})
    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 2, updated: 0})
    expect(mutations().map((request) => request.operation)).toEqual(['CreateContentGenerationTone'])
    expect(await readFile(log, 'utf8')).toContain('Tone creation rejected')
  })

  testUnresolvedDependencies(harness, {command: 'brands', item: brands[0], list: () => listBrands([]), missing: sourceTone.id})

  testEmptyImport(harness, 'brands', true)
})
