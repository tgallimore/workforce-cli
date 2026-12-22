/** End-to-end tests for extensions releases import. */
import {describe, expect, it} from 'vitest'

import {mockMutation} from '../../mocks/api.js'
import {releases, sourceExtension, sourceExtensionId, sourceRelease, targetExtension, targetExtensionId, targetReleaseId} from './entity-import.fixtures.js'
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

    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 0})
    expect(mutations().map((request) => request.operation)).toEqual([
      'CreateExtensionRelease',
      'UpdateExtensionRelease',
    ])
    expect(harness.environment.requests({operation: 'UpdateExtensionRelease'})).toMatchObject([
      {variables: {deprecated: true, id: targetReleaseId}},
    ])
  })

  testUnresolvedDependencies(harness, {command: 'extensions releases', item: releases[0], list: () => listReleases([]), missing: sourceExtensionId})

  testEmptyImport(harness, 'extensions releases', true)
})
