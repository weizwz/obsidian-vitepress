import type { LanguageSetting } from '../i18n'

export interface VitePressSettings {
  language: LanguageSetting

  enableCodeBlocks: boolean
  enableContainers: boolean
  enableTypography: boolean
  enableTables: boolean
  enableKbd: boolean
  codeBlockRadius: number

  enableLivePreview: boolean

  showCodeLineNumbers: boolean
  enableCodeLineAnnotations: boolean
  enableTerminalColors: boolean
  starshipConfig: string

  enableContainerParser: boolean
  enableLinkProcessing: boolean
  enableExternalLinkFavicon: boolean
  enableRelativeLinkResolution: boolean
  enableBadgeProcessor: boolean
  enableEmojiProcessor: boolean

  followObsidianTheme: boolean
  customPrimaryColor: string

  debugMode: boolean
}

export const DEFAULT_SETTINGS: VitePressSettings = {
  language: 'auto',

  enableCodeBlocks: true,
  enableContainers: true,
  enableTypography: true,
  enableTables: true,
  enableKbd: true,
  codeBlockRadius: 8,

  enableLivePreview: true,

  showCodeLineNumbers: true,
  enableCodeLineAnnotations: true,
  enableTerminalColors: true,
  starshipConfig: '',

  enableContainerParser: true,
  enableLinkProcessing: true,
  enableExternalLinkFavicon: true,
  enableRelativeLinkResolution: true,
  enableBadgeProcessor: true,
  enableEmojiProcessor: true,

  followObsidianTheme: true,
  customPrimaryColor: '#409eff',

  debugMode: false
}
