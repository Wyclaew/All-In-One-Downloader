export type SourceStatus = 'queued' | 'probing' | 'ready' | 'empty' | 'error' | 'canceled'

export interface Source {
  id: string
  url: string
  /** Chosen when the link was added; resolving and downloading follow it. */
  useProxy?: boolean
  host: string
  site: string
  title: string | null
  uploader: string | null
  kind: 'video' | 'playlist' | 'unknown'
  status: SourceStatus
  error: string | null
  collapsed: boolean
  addedAt: number
  probedAt?: number
  count: number
  enriching: number
  /** What the source is doing right now, and a human line about it. */
  stage?: 'network' | 'ytdlp' | 'resolver' | null
  note?: string | null
  /** 'yt-dlp' | 'sayfa taraması' | 'tarayıcı motoru' | 'streamlink' | 'gallery-dl' */
  resolvedBy?: string | null
  actionHint?: 'capture' | 'login' | 'retry' | null
  networkBlocked?: boolean
  attempts?: number
  elapsedMs?: number
  network?: { kind: 'direct' | 'tor' | 'proxy'; isolated?: boolean; label?: string }
  events?: { at: number; stage: string; message: string; level: string }[]
}

/** A stream our own resolver found, plus what yt-dlp needs to fetch it. */
export interface SiteAccountPolicy { origin: string; login: boolean; registration: boolean }
export interface SiteAccountsStatus { available: boolean; reason: string | null; email: string; hasPassword: boolean; sites: SiteAccountPolicy[] }

export interface Resolved {
  pageUrl: string
  referer: string
  origin: string
  userAgent: string
  cookieFile: string | null
  kind: 'hls' | 'dash' | 'file'
  engine?: string
  selectedVariantUrl?: string | null
  rejectedVariantUrls?: string[]
  selectedVariantChain?: string[]
  preparedVariants?: Array<{ url: string; mediaUrl: string; height?: number; width?: number; bandwidth?: number; audioGroup?: string; audioTracks?: Array<{ url: string; lang?: string; name?: string; group?: string; default?: boolean }> }>
  useProxy?: boolean
}

export interface MediaItem {
  id: string
  sourceId: string
  index: number
  url: string
  title: string
  duration: number | null
  thumbnail: string | null
  uploader: string | null
  ext: string | null
  height: number | null
  filesize: number | null
  /** The size came from bitrate × duration, not from a real byte length. */
  filesizeEstimated?: boolean
  /** height -> bytes, plus an optional `audio` key. Answers per quality. */
  sizes?: Record<string, number>
  isLive: boolean | null
  durationSource?: string | null
  filesizeSource?: string | null
  metadataStatus?: 'loading' | 'complete' | 'partial' | 'unavailable'
  metadataCheckedAt?: number
  site: string
  addedAt: number
  enriched: boolean
  downloadId?: string | null
  language?: string | null
  audioTracks?: { lang: string; name?: string }[]
  series?: string | null
  season?: number | null
  episode?: number | null
  resolved?: Resolved | null
  /** Heights offered by a resolved HLS master playlist. */
  variants?: number[]
  /** Stream is protected by a key system we won't touch. */
  drm?: boolean
  ytdlpArgs?: string[]
  noCookies?: boolean
}

export type DownloadStatus = 'queued' | 'running' | 'paused' | 'done' | 'error' | 'canceled'
export type DownloadStage = 'starting' | 'downloading' | 'merging' | 'processing' | null

export interface Download {
  id: string
  itemId: string | null
  sourceId: string | null
  url: string
  title: string
  site: string
  thumbnail: string | null
  duration: number | null
  quality: number
  audioOnly: boolean
  categoryId: string | null
  /** Inherited from the source; the address itself is read at spawn time. */
  useProxy?: boolean
  /** Set after a cookie-related failure so the retry runs without cookies. */
  noCookies?: boolean
  ytdlpArgs?: string[]
  resolved?: Resolved | null
  subtitlePath?: string | null
  subtitleLanguage?: string | null
  /** Declared by the extractor; used to skip same-language subtitles. */
  language?: string | null
  /** Detected from the finished file's audio tracks. */
  audioLanguage?: string | null
  status: DownloadStatus
  stage: DownloadStage
  /** A line about what the engine is doing right now, when it isn't obvious. */
  note?: string | null
  percent: number | null
  downloaded: number
  total: number | null
  /** Known before the first byte, from the item's own size. */
  expectedSize?: number | null
  /** Live per-connection progress while a multi-part transfer runs. */
  parts?: DownloadPart[] | null
  speed: number | null
  eta: number | null
  phase: number
  phases: number
  attempts: number
  queueOrder?: number
  recoveryCount?: number
  retryAt?: number | null
  audioWarning?: string | null
  audioAvailableLanguages?: string[]
  audioSelectionExplicit?: boolean
  originalUrl?: string
  sourceItemIndex?: number | null
  progressSequence?: number
  preferredAudioLanguage?: string
  series?: string | null
  season?: number | null
  episode?: number | null
  filePath: string | null
  fileSize: number | null
  /** Finished, but the file is no longer on disk. */
  missing?: boolean
  error: string | null
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
}

export interface Category {
  id: string
  name: string
  color: string
  createdAt: number
}

export interface Settings {
  downloadDir: string
  concurrency: number
  connections: number
  defaultQuality: number
  container: string
  audioFormat: string
  preferredAudioLanguage: 'en' | 'tr' | 'auto'
  autoRecover: boolean
  recoveryAttempts: number
  groupEpisodes: boolean
  filenameTemplate: string
  cookiesBrowser: string
  writeSubs: boolean
  subLangs: string
  embedThumbnail: boolean
  embedMetadata: boolean
  rateLimit: string
  theme: 'dark' | 'light' | 'system'
  autoDetectClipboard: boolean
  autoStartDownloads: boolean
  enrichLimit: number
  notifyOnFinish: boolean

  proxyUrl: string
  proxyByDefault: boolean
  autoStartTor: boolean
  isolateTorSources: boolean

  useYtdlp: boolean
  useResolver: boolean
  resolverFirst: boolean
  nativeHls: boolean
  nativeDash: boolean
  protectDiskSpace: boolean
  diskReserveMB: number
  useUserScripts: boolean
  resolverTimeout: number
  minStreamSeconds: number
  blockTrackers: boolean
  extraBlockedHosts: string
  resolverConcurrency: number

  deleteFileWithRecord: 'ask' | 'always' | 'never'
  vaultAutoLockMinutes: number

  subtitleLangs: string
  subtitleApiKey: string
  autoFetchSubtitles: boolean
  syncSubtitles: boolean
  embedSubtitleFile: boolean
  skipSameLanguageSubtitles: boolean

  /** The app runs its own tor when this is on; empty path means "go and find it". */
  torAutoStart: boolean
  autoCheckUpdates: boolean
  vaultEnabled: boolean
  trackShows: boolean
  showTrackerSync: boolean
  torPath: string
  playerSubtitleSize: 'small' | 'normal' | 'large' | 'huge'
  playerVolume?: number
  playerRate?: number
  playerBoost?: number
  playerFit?: 'contain' | 'cover' | 'fill'
  playerAutoNext?: boolean
  playerSubtitleStyle?: 'box' | 'outline'
  updateTokenSealed?: string
  settingsRev?: number
}

export interface ShowEpisode {
  episode: number
  name: string
  airdate: string | null
  /** Marked watched in Show Tracker, or finished here. */
  watched?: boolean
}

export interface ShowSummary {
  key: string
  name: string
  query: string
  owned: number
  unnumbered: number
  matched: boolean
  checked: boolean
  /** Episodes watched, here or in Show Tracker. */
  watched: number
  /** Episodes that have aired or are on disk; 0 when TVmaze does not know the show. */
  total: number
  show?: { id: number; name: string; status: string }
  seasons: { season: number; total: number; have: number; watched: number; missing: ShowEpisode[] }[]
  next: (ShowEpisode & { season: number }) | null
}

export interface TorStatus {
  state: 'off' | 'starting' | 'on' | 'error'
  percent: number
  message: string
  port: number | null
  binary: string | null
  /** Whether a tor binary exists on this machine at all. */
  available?: boolean
  hint?: string
  activeSources?: number
}

/**
 * When everything outstanding finishes, and when each transfer does — worked out
 * against the whole queue rather than one connection at a time.
 */
export interface Outlook {
  etas: Record<string, number>
  total: number | null
  lineSpeed: number
}

export interface SubtitleHit {
  fileId: number
  fileName: string
  language: string
  release: string
  downloads: number
  hearingImpaired: boolean
  fps: number | null
  /** Timed against this exact file — already in sync. */
  hashMatch: boolean
  trusted?: boolean
  machine?: boolean
  uploader: string
  /** How the list was ordered, and the reason in words. */
  score?: number
  why?: string
  recommended?: boolean
}

export interface SubtitleSearch {
  results: SubtitleHit[]
  parsed: { title: string; season: number | null; episode: number | null }
  hashed: boolean
}

export interface SubtitleOutcome {
  path: string
  synced: boolean
  embedded: boolean
  notes: string[]
}

/** A site recipe: a script that runs inside the page while resolving. */
export interface UserScript {
  file: string
  name: string
  description: string
  matches: string[]
  runAt: string
  enabled: boolean
  bytes: number
}

/** One encrypted file in the vault. Only ever populated while unlocked. */
export interface VaultEntry {
  id: string
  name: string
  title: string
  site: string
  duration: number | null
  sourceUrl: string
  size: number
  addedAt: number
  /** A frame taken from the video itself, decrypted only while unlocked. */
  thumb?: string | null
}

export interface VaultState {
  exists: boolean
  unlocked: boolean
  count: number | null
  autoLockMinutes: number
  /** Where the encrypted blobs live on disk. */
  dir: string
  /** Old-format files still being converted after an upgrade. */
  upgrading?: number
  /** Seconds before another unlock attempt is accepted. */
  retryAfter?: number
  strong?: boolean
  biometricAvailable?: boolean
  biometricEnabled?: boolean
  biometricReady?: boolean
  biometricStatus?: 'checking' | 'available' | 'unsupported-platform' | 'helper-missing' | 'helper-error' | 'not-enrolled' | 'locked-out' | 'unavailable'
  biometricReason?: string
  biometricAction?: 'system-settings' | 'password' | 'retry' | null
  entries: VaultEntry[]
}

/** A browser whose cookie store we found on this machine. */
export interface BrowserOption {
  id: string
  label: string
  profile: string
  arg: string
  available: boolean
}

/** Where a video was left off. Keyed `file:<path>` or `vault:<id>`. */
export interface PlaybackPosition {
  at: number
  duration: number
  seen: number
}

export interface AppState {
  version: number
  sources: Source[]
  items: MediaItem[]
  downloads: Download[]
  categories: Category[]
  positions?: Record<string, PlaybackPosition>
  /** key -> when it was watched to the end. */
  watched?: Record<string, number>
  settings: Settings
}

/** One connection's share of a multi-part transfer. */
export interface DownloadPart {
  done: number
  size: number
}

export interface ProgressEvent {
  attempt?: number
  sequence?: number
  id: string
  status: DownloadStatus
  stage: DownloadStage
  percent: number | null
  speed: number | null
  eta: number | null
  downloaded: number
  total: number | null
  phase: number
  phases: number
  parts?: DownloadPart[] | null
}

export interface Tools {
  ffprobe?: { path: string; version?: string | null; runnable?: boolean; error?: string | null } | null
  ytdlp: {
    path: string
    version: string | null
    runnable?: boolean
    error?: string | null
    installMethod?: string
    installLabel?: string
  } | null
  ffmpeg: { path: string; version: string | null; runnable?: boolean; error?: string | null } | null
  platform: string
  installHint: string
}

export interface ExtraTools {
  jsRuntime: { name: string; path: string; version: string; arg: string } | null
  impersonate: { supported: boolean; targets: string[] }
  ytdlpFlags: { jsRuntimes: boolean; remoteComponents: boolean; impersonate: boolean }
  streamlink: { path: string; version: string | null; runnable: boolean } | null
  galleryDl: { path: string; version: string | null; runnable: boolean } | null
  nM3u8dlRe?: { path: string; version: string | null; runnable: boolean } | null
  poTokenProvider?: { available: boolean; endpoint: string; version: string | null }
  installHint: string
}

export interface Toast {
  id: string
  message: string
  kind: 'info' | 'warn' | 'error' | 'ok'
}

export interface DownloadRequest {
  preferredAudioLanguage?: 'en' | 'tr' | 'auto' | 'original'
  itemIds?: string[]
  url?: string
  quality?: number
  audioOnly?: boolean
  categoryId?: string | null
}

export interface CollectionEditRequest {
  ids: string[]
  series?: string | null
  season?: number | null
  episodeStart?: number | null
  order?: 'existing' | 'title' | 'created'
  revision?: string
}
export interface CollectionMetadata { series: string | null; season: number | null; episode: number | null }
export interface CollectionEditPreview {
  count: number
  rows: Array<{ id: string; title: string; before: CollectionMetadata; after: CollectionMetadata }>
  revision: string
}
export interface CollectionEditResult extends CollectionEditPreview { undoToken: string | null }

export interface MediaInspection {
  checkedAt: number
  fileSize: number
  fileModifiedAt: number
  packetCount: number
  videoLongFrames: number
  audioLongPackets: number
  correlatedGaps: number
  longestVideoHold: number
  kind: 'regular' | 'timing-variation' | 'matching-audio-video-gaps'
  firstCorrelatedGaps: Array<{ at: number; duration: number }>
  firstVideoHolds: Array<{ at: number; duration: number }>
  video: { codec: string; width: number | null; height: number | null; frameRate: number | null } | null
  audio: Array<{ language: string; codec: string; sampleRate: number | null }>
}

/** Where the app stands against its latest GitHub release. */
export interface UpdateState {
  phase: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'installing' | 'error'
  current: string | null
  latest: string | null
  notes: string
  percent: number
  message: string
  url: string
  /** False when this platform or build can only be updated from the release page. */
  automatic?: boolean
  /** The repository is private and no token has been given. */
  private?: boolean
  hasToken?: boolean
}
