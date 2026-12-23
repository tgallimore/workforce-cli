/** End-to-end tests for brands import. */
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {describe, expect, it} from 'vitest'

import {mockMutation} from '../../mocks/api.js'
import {brands, sourceTone, targetTone, targetToneId} from './entity-import.fixtures.js'
import {type DependencyImportResult, normalizeLog, quote, testEmptyImport, testUnresolvedDependencies, useImportHarness} from './import.harness.js'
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
              "tone": {
                "created": 1,
                "deleted": 0,
                "failed": 0,
                "skipped": 0,
                "updated": 0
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
              "tone": {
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
    expect(await harness.outputText()).toMatchInlineSnapshot(`
      "{
        "counts": {
          "created": 0,
          "deleted": 0,
          "failed": 0,
          "skipped": 2,
          "updated": 0
        },
        "dependencies": {
          "tone": {
            "created": 0,
            "deleted": 0,
            "failed": 1,
            "skipped": 0,
            "updated": 0
          }
        },
        "dryRun": false,
        "total": 2
      }
      "
    `)

    expect(summary.dependencies.tone).toMatchObject({created: 0, failed: 1})
    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 2, updated: 0})
    expect(mutations().map((request) => request.operation)).toEqual(['CreateContentGenerationTone'])
    expect(normalizeLog(await readFile(log, 'utf8'), harness.workdir)).toMatchInlineSnapshot(`
      "# <timestamp> — import 2 brand(s) and their dependencies from "<workdir>/brands.jsonl"
      <timestamp> [INFO]  Importing 2 brand(s) and their dependencies from "<workdir>/brands.jsonl"...
      <timestamp> [INFO]  Importing 1 tone(s)...
      <timestamp> [ERROR] Failed to import tone "Shared tone": Failed to create tone: Tone creation rejected
      <timestamp> [INFO]  Imported 1 tone(s): 0 created, 0 updated, 0 deleted, 0 skipped, 1 failed
      <timestamp> [INFO]  Importing 2 brand(s)...
      <timestamp> [INFO]  Skipped brand "Existing brand" (has unresolved dependencies - tone "Q29udGVudEdlbmVyYXRpb25Ub25lOnNvdXJjZQ==" (import failed - Failed to create tone: Tone creation rejected))
      <timestamp> [INFO]  Skipped brand "New brand" (has unresolved dependencies - tone "Q29udGVudEdlbmVyYXRpb25Ub25lOnNvdXJjZQ==" (import failed - Failed to create tone: Tone creation rejected))
      <timestamp> [INFO]  Imported 2 brand(s): 0 created, 0 updated, 0 deleted, 2 skipped, 0 failed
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
          "# <timestamp> — import 1 brand(s) and their dependencies from "<workdir>/input.jsonl"
          <timestamp> [INFO]  Importing 1 brand(s) and their dependencies from "<workdir>/input.jsonl"...
          <timestamp> [INFO]  Importing 1 brand(s)...
          <timestamp> [INFO]  Skipped brand "Existing brand" (has unresolved dependencies - tone "Q29udGVudEdlbmVyYXRpb25Ub25lOnNvdXJjZQ==" (not found in the dependency files))
          <timestamp> [INFO]  Imported 1 brand(s): 0 created, 0 updated, 0 deleted, 1 skipped, 0 failed
          "
        `)
      } else {
        expect(log).toMatchInlineSnapshot(`
          "# <timestamp> — import 1 brand(s) from "<workdir>/input.jsonl"
          <timestamp> [INFO]  Importing 1 brand(s) from "<workdir>/input.jsonl"...
          <timestamp> [INFO]  Importing 1 brand(s)...
          <timestamp> [INFO]  Skipped brand "Existing brand" (has unresolved dependencies - tone "Q29udGVudEdlbmVyYXRpb25Ub25lOnNvdXJjZQ==" (not found in the dependency files))
          <timestamp> [INFO]  Imported 1 brand(s): 0 created, 0 updated, 0 deleted, 1 skipped, 0 failed
          "
        `)
      }
    },
    command: 'brands',
    item: brands[0],
    list: () => listBrands([]),
  })

  testEmptyImport(harness, 'brands', true, (error) => {
    expect(error).toMatchInlineSnapshot(`
      " ›   Warning: ⚠️ Brands commands are deprecated and will be removed in a future release.
       ›   Error: No brands found in "<workdir>/empty.json"
      "
    `)
  })
})
