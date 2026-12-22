/** Import-specific GraphQL responses and a small stateful flow fake. */
import {HttpResponse} from 'msw'

import {api, mockMutation, mockQuery} from '../../mocks/api.js'
import {existingFlow, existingFlowId, newFlowId, targetAudience} from './import.fixtures.js'

const pageInfo = {endCursor: null, hasNextPage: false, hasPreviousPage: false, startCursor: null}
const connection = (nodes: object[]) => ({edges: nodes.map((node) => ({node})), pageInfo})

export const listFlows = (nodes: object[]) =>
  mockQuery('ListContentFlows', {data: {node: {contentFlows: connection(nodes)}}})
export const listAudiences = (nodes: object[]) =>
  mockQuery('ListContentGenerationAudiences', {data: {node: {contentGenerationAudiences: connection(nodes)}}})
export const listTones = (nodes: object[]) =>
  mockQuery('GetContentGenerationTones', {data: {node: {contentGenerationTones: connection(nodes)}}})
export const listExtensions = (nodes: object[]) =>
  mockQuery('ListExtensions', {data: {node: {extensions: connection(nodes)}}})
export const listReleases = (nodes: object[]) =>
  mockQuery('ListExtensionReleases', {data: {node: {releases: connection(nodes)}}})
export const listInstances = (nodes: object[]) =>
  mockQuery('ListExtensionInstances', {data: {node: {extensionInstances: nodes}}})
export const listBrands = (nodes: object[]) =>
  mockQuery('ListContentGenerationBrandVoices', {data: {node: {contentGenerationBrandVoices: connection(nodes)}}})
export const listTemplates = (nodes: object[]) =>
  mockQuery('ListContentGenerationBriefTemplates', {data: {node: {contentGenerationBriefTemplates: nodes}}})
export const listModels = (entries: object[]) =>
  mockQuery('GetContentGenerationModels', {data: {node: {contentGenerationModels: entries}}})
export const listWebhooks = (nodes: object[]) =>
  mockQuery('ListWebhookListeners', {data: {node: {webhookListeners: connection(nodes)}}})

/** Successful named mutation response with the target entity ID. */
export const mutation = (operation: string, field: string, id: string) =>
  mockMutation(operation, {data: {[field]: {id}}})

export const createFlow = () => mockMutation('CreateContentFlow', {data: {createContentFlow: {id: newFlowId}}})
export const updateFlow = () => mockMutation('UpdateContentFlow', {data: {updateContentFlow: {id: existingFlowId}}})
export const getExistingFlow = () => mockQuery('GetContentFlow', {data: {node: existingFlow}})
export const createAudience = () =>
  mockMutation('CreateContentGenerationAudience', {data: {createContentGenerationAudience: targetAudience}})
export const createTone = () =>
  mockMutation('CreateContentGenerationTone', {data: {createContentGenerationTone: {id: 'target-tone'}}})
export const updateTone = () =>
  mockMutation('UpdateContentGenerationTone', {data: {updateContentGenerationTone: {id: 'existing-tone'}}})

type MockFlow = typeof existingFlow

function stringVariable(variables: Record<string, unknown>, key: string): string {
  const value = variables[key]
  if (typeof value !== 'string') throw new TypeError(`Expected string GraphQL variable "${key}"`)
  return value
}

/** State is scoped to one test and changes only in response to CLI mutations. */
export function statefulFlows() {
  const flows = new Map<string, MockFlow>([[existingFlowId, structuredClone(existingFlow)]])
  return [
    api.query('ListContentFlows', () =>
      HttpResponse.json({data: {node: {contentFlows: connection([...flows.values()])}}}),
    ),
    api.query('GetContentFlow', ({variables}) =>
      HttpResponse.json({data: {node: flows.get(stringVariable(variables, 'id')) ?? null}}),
    ),
    api.mutation('CreateContentFlow', ({variables}) => {
      const flow: MockFlow = {
        ...existingFlow,
        description: stringVariable(variables, 'description'),
        flow: stringVariable(variables, 'flow'),
        id: newFlowId,
        label: stringVariable(variables, 'label'),
      }
      flows.set(flow.id, flow)
      return HttpResponse.json({data: {createContentFlow: flow}})
    }),
    api.mutation('UpdateContentFlow', ({variables}) => {
      const id = stringVariable(variables, 'id')
      const current = flows.get(id)
      if (current === undefined) return HttpResponse.json({errors: [{message: `Unknown flow ${id}`}]})
      const flow: MockFlow = {
        ...current,
        description: stringVariable(variables, 'description'),
        flow: stringVariable(variables, 'flow'),
        label: stringVariable(variables, 'label'),
      }
      flows.set(id, flow)
      return HttpResponse.json({data: {updateContentFlow: flow}})
    }),
  ]
}
