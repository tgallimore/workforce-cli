/** End-to-end tests for extensions instances import. */
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {describe, expect, it} from 'vitest'

import {mockMutation} from '../../mocks/api.js'
import {instances, sourceExtension, sourceRelease, sourceReleaseId, targetExtension, targetExtensionId, targetRelease, targetReleaseId} from './entity-import.fixtures.js'
import {type DependencyImportResult, quote, testEmptyImport, testUnresolvedDependencies, useImportHarness} from './import.harness.js'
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

    expect(summary.counts).toMatchObject({created: 0, failed: 0, skipped: 1, updated: 0})
    expect(mutations()).toEqual([])
    expect(await readFile(log, 'utf8')).toContain('Placeholder secret in env')
  })

  testUnresolvedDependencies(harness, {command: 'extensions instances', item: instances[0], list: () => listInstances([]), missing: sourceReleaseId})

  testEmptyImport(harness, 'extensions instances', true)
})
