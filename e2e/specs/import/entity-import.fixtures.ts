/** Synthetic import records and corresponding target-hub identities. */
const id = (kind: string, value: string) => Buffer.from(`${kind}:${value}`).toString('base64')

export const sourceExtensionId = id('Extension', 'source')
export const targetExtensionId = id('Extension', 'target')
export const sourceReleaseId = id('ExtensionRelease', 'source')
export const targetReleaseId = id('ExtensionRelease', 'target')
export const sourceToneId = id('ContentGenerationTone', 'source')
export const targetToneId = id('ContentGenerationTone', 'target')
export const modelId = id('ContentGenerationModel', 'shared')

export const sourceExtension = {
  cmsHub: {id: 'source-hub', userPermissions: ['READ']},
  description: 'Extension description',
  icon: '',
  id: sourceExtensionId,
  label: 'Shared extension',
  url: 'https://example.test/extension',
  visibility: 'PRIVATE',
}
export const targetExtension = {...sourceExtension, cmsHub: {id: 'hub-1'}, id: targetExtensionId}
export const sourceRelease = {
  draft: true,
  extension: {id: sourceExtensionId},
  id: sourceReleaseId,
  label: 'Shared release',
  sourceFiles: [{content: 'export default {}', path: 'index.js'}],
}
export const targetRelease = {...sourceRelease, extension: {id: targetExtensionId}, id: targetReleaseId}
export const sourceTone = {description: 'Friendly', id: sourceToneId, label: 'Shared tone'}
export const targetTone = {...sourceTone, id: targetToneId}
export const sourceModel = {enabled: true, id: modelId, label: 'Shared model'}
export const disabledModel = {enabled: false, model: {id: modelId, label: 'Shared model', lifecycle: {stage: 'ACTIVE'}}}

export const brands = [
  {id: id('ContentGenerationBrandVoice', 'old'), label: 'Existing brand', locale: 'en_GB', tone: {id: sourceToneId}},
  {id: id('ContentGenerationBrandVoice', 'new'), label: 'New brand', locale: 'en_GB', tone: {id: sourceToneId}},
]
export const templates = [
  {
    configuration: {inputFields: [], instructions: 'Write copy'},
    defaultModel: {id: modelId},
    id: id('ContentGenerationBriefTemplate', 'old'),
    label: 'Existing template',
  },
  {
    configuration: {inputFields: [], instructions: 'Write copy'},
    defaultModel: {id: modelId},
    id: id('ContentGenerationBriefTemplate', 'new'),
    label: 'New template',
  },
]
export const releases = [
  {...sourceRelease, id: id('ExtensionRelease', 'old'), label: 'Existing release'},
  {...sourceRelease, id: id('ExtensionRelease', 'new'), label: 'New release'},
]
export const instances = [
  {
    env: {key: 'value'},
    extension: {cmsHub: {userPermissions: ['READ']}, id: sourceExtensionId},
    extensionRelease: {id: sourceReleaseId},
    id: id('ExtensionInstance', 'old'),
    label: 'Existing instance',
  },
  {
    env: {key: 'value'},
    extension: {cmsHub: {userPermissions: ['READ']}, id: sourceExtensionId},
    extensionRelease: {id: sourceReleaseId},
    id: id('ExtensionInstance', 'new'),
    label: 'New instance',
  },
]
