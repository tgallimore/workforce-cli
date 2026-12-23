/** End-to-end tests for extensions instances import. */
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {describe, expect, it} from 'vitest'

import {mockMutation} from '../../mocks/api.js'
import {instances, sourceExtension, sourceRelease, targetExtension, targetExtensionId, targetRelease, targetReleaseId} from './entity-import.fixtures.js'
import {type DependencyImportResult, normalizeLog, quote, testEmptyImport, testUnresolvedDependencies, useImportHarness} from './import.harness.js'
import {listExtensions, listInstances, listReleases, mutation} from './import.mocks.js'

const harness = useImportHarness()
const {mutations, runJson, writeDependency, writeInput} = harness

describe('extensions instances import', () => {
  describe.each([
    {label: 'resolving existing dependencies', withDependencies: false},
    {label: 'importing dependencies', withDependencies: true},
  ])('$label', ({withDependencies}) => {
    const flag = withDependencies ? ' --with-dependencies' : ''

    it('matches instances within the remapped extension and release', async () => {
      const file = await writeInput('instances.jsonl', instances)
      await writeDependency('extensions', [sourceExtension])
      await writeDependency('extension-releases', [sourceRelease])
      harness.environment.use(
        listExtensions(withDependencies ? [] : [targetExtension]),
        mockMutation('CreateExtension', {data: {createExtension: targetExtension}}),
        listReleases(withDependencies ? [] : [targetRelease]),
        mutation('CreateExtensionRelease', 'createExtensionRelease', targetReleaseId),
        listInstances([{extension: {id: targetExtensionId}, id: 'existing-instance', label: 'Existing instance'}]),
        mutation('UpdateExtensionInstance', 'updateExtensionInstance', 'existing-instance'),
        mutation('CreateExtensionInstance', 'createExtensionInstance', 'new-instance'),
      )

      const summary = await runJson<DependencyImportResult>(
        `extensions instances import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)}${flag} --force --no-backup`,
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
              },
              "extension-release": {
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
              },
              "extension-release": {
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
        ...(withDependencies ? ['CreateExtension', 'CreateExtensionRelease'] : []),
        'UpdateExtensionInstance',
        'CreateExtensionInstance',
      ])
      expect(harness.environment.requests({operation: 'ListExtensionReleases'})).toMatchObject([
        {variables: {extensionId: targetExtensionId}},
      ])
      expect(harness.environment.requests({operation: 'UpdateExtensionInstance'})).toMatchObject([
        {variables: {extensionReleaseId: targetReleaseId, id: 'existing-instance', label: 'Existing instance'}},
      ])
      expect(harness.environment.requests({operation: 'CreateExtensionInstance'})).toMatchObject([
        {variables: {cmsHubId: 'hub-1', extensionId: targetExtensionId, extensionReleaseId: targetReleaseId, label: 'New instance'}},
      ])
    })
  })

  it('skips an instance whose environment contains an unresolved secret', async () => {
    const file = await writeInput('instances.jsonl', [
      {...instances[0], env: {apiKey: '{{WORKFORCE_CLI:EXTENSIONS:Example:SECRET}}'}},
    ])
    const log = path.join(harness.workdir, 'instance-secret.log')
    await writeDependency('extensions', [sourceExtension])
    await writeDependency('extension-releases', [sourceRelease])
    harness.environment.use(listExtensions([targetExtension]), listReleases([targetRelease]), listInstances([]))

    const summary = await runJson<DependencyImportResult>(
      `extensions instances import --file ${quote(file)} --dependencies-dir ${quote(harness.dependencies)} --force --no-backup --log-file ${quote(log)}`,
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
        "dependencies": {
          "extension": {
            "created": 0,
            "deleted": 0,
            "failed": 0,
            "skipped": 1,
            "updated": 0
          },
          "extension-release": {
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

    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 1, updated: 0})
    expect(mutations()).toEqual([])
    expect(normalizeLog(await readFile(log, 'utf8'), harness.workdir)).toMatchInlineSnapshot(`
      "# <timestamp> — import 1 extension instance(s) from "<workdir>/instances.jsonl"
      <timestamp> [INFO]  Importing 1 extension instance(s) from "<workdir>/instances.jsonl"...
      <timestamp> [INFO]  Secret {{WORKFORCE_CLI:EXTENSIONS:Example:SECRET}} in "<workdir>/instances.jsonl" was not replaced by --secrets-file
      <timestamp> [INFO]  Resolving 1 extension(s)...
      <timestamp> [INFO]  Skipped extension "Shared extension" (matched an existing entity on the target hub - not modified (re-run with --with-dependencies to update it))
      <timestamp> [INFO]  Resolved 1 extension(s): 0 created, 0 updated, 0 deleted, 1 skipped, 0 failed
      <timestamp> [INFO]  Resolving 1 extension-release(s)...
      <timestamp> [INFO]  Skipped extension-release "Shared release" (matched an existing entity on the target hub - not modified (re-run with --with-dependencies to update it))
      <timestamp> [INFO]  Resolved 1 extension-release(s): 0 created, 0 updated, 0 deleted, 1 skipped, 0 failed
      <timestamp> [INFO]  Importing 1 extension instance(s)...
      <timestamp> [INFO]  Skipped extension instance "Existing instance" (Placeholder secret in env in the import data)
      <timestamp> [INFO]  Imported 1 extension instance(s): 0 created, 0 updated, 0 deleted, 1 skipped, 0 failed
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
          "# <timestamp> — import 1 extension instance(s) and their dependencies from "<workdir>/input.jsonl"
          <timestamp> [INFO]  Importing 1 extension instance(s) and their dependencies from "<workdir>/input.jsonl"...
          <timestamp> [INFO]  Importing 1 extension instance(s)...
          <timestamp> [INFO]  Skipped extension instance "Existing instance" (has unresolved dependencies - extension "RXh0ZW5zaW9uOnNvdXJjZQ==" (not found in the dependency files), extension-release "RXh0ZW5zaW9uUmVsZWFzZTpzb3VyY2U=" (not found in the dependency files))
          <timestamp> [INFO]  Imported 1 extension instance(s): 0 created, 0 updated, 0 deleted, 1 skipped, 0 failed
          "
        `)
      } else {
        expect(log).toMatchInlineSnapshot(`
          "# <timestamp> — import 1 extension instance(s) from "<workdir>/input.jsonl"
          <timestamp> [INFO]  Importing 1 extension instance(s) from "<workdir>/input.jsonl"...
          <timestamp> [INFO]  Importing 1 extension instance(s)...
          <timestamp> [INFO]  Skipped extension instance "Existing instance" (has unresolved dependencies - extension "RXh0ZW5zaW9uOnNvdXJjZQ==" (not found in the dependency files), extension-release "RXh0ZW5zaW9uUmVsZWFzZTpzb3VyY2U=" (not found in the dependency files))
          <timestamp> [INFO]  Imported 1 extension instance(s): 0 created, 0 updated, 0 deleted, 1 skipped, 0 failed
          "
        `)
      }
    },
    command: 'extensions instances',
    item: instances[0],
    list: () => listInstances([]),
  })

  testEmptyImport(harness, 'extensions instances', true, (error) => {
    expect(error).toMatchInlineSnapshot(`
      " ›   Error: No extension instances found in "<workdir>/empty.json"
      "
    `)
  })
})
