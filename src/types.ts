export type PageId =
  | 'landing'
  | 'dashboard'
  | 'profiles'
  | 'blind'
  | 'deaf'
  | 'image'
  | 'reader'
  | 'captions'
  | 'assistant'
  | 'settings'
  | 'find-object'
  | 'saved-objects'
  | 'whats-changed'
  | 'conversation-memory'
  | 'document-explainer'
  | 'alerts';

export type ThemeMode = 'light' | 'dark' | 'high-contrast';
export type FontScale = 'normal' | 'large' | 'xl';
export type AccessibilityProfile = 'general' | 'blind' | 'deaf';
export type AppLanguage = 'en' | 'hi';
export type HapticIntensity = 'light' | 'medium' | 'strong';
export type AlertSensitivity = 'low' | 'medium' | 'high';

export interface AlertPreferences {
  loudSound: boolean;
  suddenImpulse: boolean;
  screenFlash: boolean;
  hapticAlert: boolean;
  spokenAlert: boolean;
  sensitivity: AlertSensitivity;
}

export interface AccessibilityPreferences {
  theme: ThemeMode;
  fontScale: FontScale;
  dyslexiaFont: boolean;
  reducedMotion: boolean;
  enhancedFocus: boolean;
  defaultSpeechRate: number;
  profile?: AccessibilityProfile;
  language?: AppLanguage;
  hapticEnabled?: boolean;
  hapticIntensity?: HapticIntensity;
  hapticAudioFallback?: boolean;
  voiceFeedbackEnabled?: boolean;
  alertPreferences?: AlertPreferences;
}

export type ToolKey = 'image' | 'reader' | 'captions' | 'assistant';

export interface ActivityEntry {
  id: string;
  tool: ToolKey;
  title: string;
  timestamp: string;
}

export interface UsageCounts {
  image: number;
  reader: number;
  captions: number;
  assistant: number;
}

export interface ImageAnalysisResult {
  shortDescription: string;
  detailedDescription: string;
  objects: string[];
  surroundings: string;
  extractedText: string;
  visualContext: string;
  accessibilityObservations?: string;
  relativePositions?: string;
  uncertainty?: string;
  altText: string;
}

export type VisionMode = 'photo' | 'live';

export type LiveSceneConfidence = 'high' | 'medium' | 'low';

export interface LiveSceneObject {
  name: string;
  position: string;
  confidence: LiveSceneConfidence;
}

export interface LiveSceneResult {
  summary: string;
  hasMeaningfulChange: boolean;
  confidence: LiveSceneConfidence;
  objects: LiveSceneObject[];
  newObservations: string[];
  textDetected: string;
  visibilityNote: string;
  shouldSpeak: boolean;
}

export interface LiveSceneHistoryItem {
  id: string;
  timestamp: string;
  summary: string;
  confidence: LiveSceneConfidence;
  newObservations?: string[];
  visibilityNote?: string;
}

export interface ActiveImageContext {
  fileName: string;
  mimeType: string;
  base64: string;
  previewUrl: string;
  analysis?: ImageAnalysisResult | null;
}

export interface ActiveDocumentContext {
  title: string;
  text: string;
  sourceType: 'paste' | 'txt' | 'md' | 'pdf';
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface ToastNotice {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
}

/* ==================== ACCESSIFY 2.0 DOMAIN TYPES ==================== */

export type SavedObjectCategory =
  | 'Personal Belongings'
  | 'Bags & Carry'
  | 'Keys & Wallet'
  | 'Eyewear & Medical'
  | 'Electronics'
  | 'Study & Office'
  | 'Custom';

export interface SavedObjectMetadata {
  id: string;
  name: string;
  aliases: string[];
  category: SavedObjectCategory;
  description: string;
  imageId: string;
  imageMimeType: string;
  imageWidth: number;
  imageHeight: number;
  createdAt: string;
  updatedAt: string;
}

export interface StoredObjectImageRecord {
  imageId: string;
  blob?: Blob;
  dataUrl?: string;
  mimeType: string;
  width: number;
  height: number;
  byteSize: number;
  updatedAt: string;
}

export interface FindObjectResult {
  found: 'yes' | 'no' | 'uncertain';
  matchedObjectName: string;
  approximatePosition: string;
  visualEvidence: string;
  confidenceExplanation: string;
  suggestedNextAction: string;
  spokenSummary: string;
}

export interface SceneChangeItem {
  kind: 'appeared' | 'missing' | 'moved' | 'lighting' | 'environment';
  description: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface SceneComparisonResult {
  summary: string;
  overallChangeLevel: 'none' | 'minor' | 'moderate' | 'major';
  changes: SceneChangeItem[];
  lightingChange: string;
  uncertainty: string;
}

export interface ConversationTranscriptTurn {
  id: string;
  speaker?: string;
  text: string;
  timestamp: string;
}

export interface ConversationSummaryResult {
  summary: string;
  keyPoints: string[];
  actionItems: string[];
  topics: string[];
}

export interface ConversationSessionRecord {
  id: string;
  title: string;
  createdAt: string;
  turns: ConversationTranscriptTurn[];
  summary: ConversationSummaryResult | null;
}

export interface DocumentExplanationResult {
  extractedText: string;
  summary: string;
  simpleEnglishExplanation: string;
  simpleHindiExplanation: string;
  keyInformation: string[];
  warningsOrDeadlines: string[];
}
