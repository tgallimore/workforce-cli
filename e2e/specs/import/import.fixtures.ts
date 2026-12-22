/** Synthetic export inputs and distinct target IDs for import scenarios. */
const id = (kind: string, value: string) => Buffer.from(`${kind}:${value}`).toString('base64')

export const sourceAudienceId = id('ContentGenerationAudience', 'source')
export const targetAudienceId = id('ContentGenerationAudience', 'target')
export const sourceUnreferencedAudienceId = id('ContentGenerationAudience', 'unreferenced')
export const existingFlowId = id('ContentFlow', 'target-existing')
export const newFlowId = id('ContentFlow', 'target-new')

export const existingFlow = {
  cmsHub: {id: 'hub-1'},
  createdDate: '2026-01-01T00:00:00.000Z',
  description: 'Old description',
  flow: '{"nodes":[]}',
  id: existingFlowId,
  label: 'Existing flow',
  lastRunDate: null,
  status: 'DISABLED',
  updatedDate: '2026-01-01T00:00:00.000Z',
}

export const flowInputs = [
  {description: 'Updated description', flow: '{"nodes":[]}', id: id('ContentFlow', 'source-existing'), label: 'Existing flow'},
  {description: 'New description', flow: '{"nodes":[]}', id: id('ContentFlow', 'source-new'), label: 'New flow'},
]

export const dependencyFlow = {
  description: 'References an audience',
  flow: JSON.stringify({audience: sourceAudienceId}),
  id: id('ContentFlow', 'source-dependency-flow'),
  label: 'Audience flow',
}

export const audiences = [
  {ageRangeMax: 34, ageRangeMin: 18, gender: 'all', id: sourceAudienceId, label: 'Readers'},
  {ageRangeMax: 50, ageRangeMin: 35, gender: 'all', id: sourceUnreferencedAudienceId, label: 'Unreferenced'},
]

export const targetAudience = {...audiences[0], id: targetAudienceId}
export const tone = {description: 'Friendly', id: id('ContentGenerationTone', 'source'), label: 'Warm'}
