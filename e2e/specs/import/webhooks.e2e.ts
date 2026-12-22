/** End-to-end tests for webhooks import. */
import {readFile, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {describe, expect, it} from 'vitest'

import {mockMutation} from '../../mocks/api.js'
import {type ImportResult, quote, testEmptyImport, useImportHarness} from './import.harness.js'
import {listWebhooks} from './import.mocks.js'

const harness = useImportHarness()
const {mutations, runJson, writeInput} = harness

describe('webhooks import', () => {
  it('creates and updates webhooks but skips an unresolved HMAC secret', async () => {
    const none = {type: 'none'}
    const rawNone = {__typename: 'WebhookListenerSecurityNone'}
    const file = await writeInput('webhooks.jsonl', [
      {id: 'source-existing', label: 'Existing webhook', schema: '{}', security: none},
      {id: 'source-new', label: 'New webhook', schema: '{}', security: none},
      {
        id: 'source-secret',
        label: 'Secured webhook',
        schema: '{}',
        security: {
          algorithm: 'SHA256',
          encoding: 'HEX',
          header: 'X-Signature',
          secret: '{{WORKFORCE_CLI:WEBHOOKS:Secured webhook:SECRET}}',
          type: 'hmac',
        },
      },
    ])
    const log = path.join(harness.workdir, 'webhooks.log')
    harness.environment.use(
      listWebhooks([{id: 'target-existing', label: 'Existing webhook', schema: '{}', security: rawNone}]),
      mockMutation('UpdateWebhookListener', {data: {updateWebhookListener: {id: 'target-existing', security: rawNone}}}),
      mockMutation('CreateWebhookListener', {data: {createWebhookListener: {id: 'target-new', security: rawNone}}}),
    )

    const summary = await runJson<ImportResult>(
      `webhooks import --file ${quote(file)} --force --no-backup --log-file ${quote(log)}`,
    )

    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 1, updated: 1})
    expect(mutations().map((request) => request.operation)).toEqual(['UpdateWebhookListener', 'CreateWebhookListener'])
    expect(harness.environment.requests({operation: 'UpdateWebhookListener'})).toMatchObject([
      {variables: {id: 'target-existing', label: 'Existing webhook', security: {none: {dangerouslyAllowUnauthenticated: true}}}},
    ])
    expect(harness.environment.requests({operation: 'CreateWebhookListener'})).toMatchObject([
      {variables: {cmsHubId: 'hub-1', label: 'New webhook', security: {none: {dangerouslyAllowUnauthenticated: true}}}},
    ])
    expect(await readFile(log, 'utf8')).toContain('Missing or placeholder HMAC secret')
  })

  it('substitutes a webhook secret before sending the create mutation', async () => {
    const placeholder = '{{WORKFORCE_CLI:WEBHOOKS:Secured:SECRET}}'
    const file = await writeInput('webhooks.jsonl', [{
      label: 'Secured',
      schema: '{}',
      security: {algorithm: 'SHA256', encoding: 'HEX', header: 'X-Signature', secret: placeholder, type: 'hmac'},
    }])
    const secrets = path.join(harness.workdir, 'secrets.json')
    await writeFile(secrets, JSON.stringify({secrets: [{from: placeholder, to: 'synthetic-test-secret'}]}))
    harness.environment.use(
      listWebhooks([]),
      mockMutation('CreateWebhookListener', {
        data: {createWebhookListener: {id: 'target-webhook', security: {__typename: 'WebhookListenerSecurityNone'}}},
      }),
    )

    const summary = await runJson<ImportResult>(
      `webhooks import --file ${quote(file)} --force --no-backup --secrets-file ${quote(secrets)}`,
    )

    expect(summary.counts).toMatchObject({created: 1, failed: 0, skipped: 0, updated: 0})
    expect(mutations().map((request) => request.operation)).toEqual(['CreateWebhookListener'])
    expect(harness.environment.requests({operation: 'CreateWebhookListener'})).toMatchObject([
      {variables: {label: 'Secured', security: {hmac: {secret: 'synthetic-test-secret'}}}},
    ])
  })

  testEmptyImport(harness, 'webhooks', false)
})
