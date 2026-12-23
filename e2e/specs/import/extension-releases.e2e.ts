/** End-to-end tests for extensions releases import. */
import {describe, expect, it} from 'vitest'

import {mockMutation} from '../../mocks/api.js'
import {releases, sourceExtension, sourceRelease, targetExtension, targetExtensionId, targetReleaseId} from './entity-import.fixtures.js'
import {type DependencyImportResult, quote, testEmptyImport, testUnresolvedDependencies, useImportHarness} from './import.harness.js'
import {listExtensions, listReleases, mutation} from './import.mocks.js'

const harness = useImportHarness()
const {mutations, runJson, writeDependency, writeInput} = harness

describe('extensions releases import', () => {
  describe.each([
    {label: 'resolving existing dependencies', withDependencies: false},
    {label: 'importing dependencies', withDependencies: true},
  ])('$label', ({withDependencies}) => {
    const flag = withDependencies ? ' --with-dependencies' : ''

    it('matches releases within the remapped extension and preserves published source files', async () => {
      const file = await writeInput('releases.jsonl', releases)
      await writeDependency('extensions', [sourceExtension])
      harness.environment.use(
        listExtensions(withDependencies ? [] : [targetExtension]),
        mockMutation('CreateExtension', {data: {createExtension: targetExtension}}),
        listReleases([{draft: false, extension: {id: targetExtensionId}, id: 'existing-release', label: 'Existing release'}]),
        mutation('UpdateExtensionRelease', 'updateExtensionRelease', 'existing-release'),
        mutation('CreateExtensionRelease', 'createExtensionRelease', 'new-release'),
      )

      const summary = await runJson<DependencyImportResult>(
        `extensions releases import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)}${flag} --force --no-backup`,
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
              "extension": {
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
              "extension": {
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
        ...(withDependencies ? ['CreateExtension'] : []),
        'UpdateExtensionRelease',
        'CreateExtensionRelease',
      ])
      expect(harness.environment.requests({operation: 'ListExtensionReleases'})).toMatchObject([
        {variables: {extensionId: targetExtensionId}},
      ])
      const updates = harness.environment.requests({operation: 'UpdateExtensionRelease'})
      expect(updates).toMatchObject([{variables: {id: 'existing-release', label: 'Existing release'}}])
      expect(updates[0].variables).not.toHaveProperty('sourceFiles')
      expect(harness.environment.requests({operation: 'CreateExtensionRelease'})).toMatchObject([
        {variables: {extensionId: targetExtensionId, label: 'New release', sourceFiles: sourceRelease.sourceFiles}},
      ])
    })
  })

  it('deprecates a newly created extension release in a follow-up mutation', async () => {
    const file = await writeInput('releases.jsonl', [{...sourceRelease, deprecated: true}])
    await writeDependency('extensions', [sourceExtension])
    harness.environment.use(
      listExtensions([targetExtension]),
      listReleases([]),
      mutation('CreateExtensionRelease', 'createExtensionRelease', targetReleaseId),
      mutation('UpdateExtensionRelease', 'updateExtensionRelease', targetReleaseId),
    )

    const summary = await runJson<DependencyImportResult>(
      `extensions releases import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --force --no-backup`,
    )
    expect(await harness.outputText()).toMatchInlineSnapshot(`
      "{
        "counts": {
          "created": 1,
          "deleted": 0,
          "failed": 0,
          "skipped": 0,
          "updated": 0
        },
        "dependencies": {
          "extension": {
            "created": 0,
            "deleted": 0,
            "failed": 0,
            "skipped": 1,
            "updated": 0
          }
        },
        "dryRun": false,
        "total": 1
      }
      "
    `)

    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 0})
    expect(mutations().map((request) => request.operation)).toEqual([
      'CreateExtensionRelease',
      'UpdateExtensionRelease',
    ])
    expect(harness.environment.requests({operation: 'UpdateExtensionRelease'})).toMatchObject([
      {variables: {deprecated: true, id: targetReleaseId}},
    ])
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
          "# <timestamp> — import 1 extension release(s) and their dependencies from "<workdir>/input.jsonl"
          <timestamp> [INFO]  Importing 1 extension release(s) and their dependencies from "<workdir>/input.jsonl"...
          <timestamp> [INFO]  Importing 1 extension release(s)...
          <timestamp> [INFO]  Skipped extension release "Existing release" (has unresolved dependencies - extension "RXh0ZW5zaW9uOnNvdXJjZQ==" (not found in the dependency files))
          <timestamp> [INFO]  Imported 1 extension release(s): 0 created, 0 updated, 0 deleted, 1 skipped, 0 failed
          "
        `)
      } else {
        expect(log).toMatchInlineSnapshot(`
          "# <timestamp> — import 1 extension release(s) from "<workdir>/input.jsonl"
          <timestamp> [INFO]  Importing 1 extension release(s) from "<workdir>/input.jsonl"...
          <timestamp> [INFO]  Importing 1 extension release(s)...
          <timestamp> [INFO]  Skipped extension release "Existing release" (has unresolved dependencies - extension "RXh0ZW5zaW9uOnNvdXJjZQ==" (not found in the dependency files))
          <timestamp> [INFO]  Imported 1 extension release(s): 0 created, 0 updated, 0 deleted, 1 skipped, 0 failed
          "
        `)
      }
    },
    command: 'extensions releases',
    item: releases[0],
    list: () => listReleases([]),
  })

  testEmptyImport(harness, 'extensions releases', true, (error) => {
    expect(error).toMatchInlineSnapshot(`
      " ›   Error: No extension releases found in "<workdir>/empty.json"
      "
    `)
  })
})
