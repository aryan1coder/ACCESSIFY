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
  | 'settings';

export type ThemeMode = 'light' | 'dark' | 'high-contrast';
export type FontScale = 'normal' | 'large' | 'xl';
export type AccessibilityProfile = 'general' | 'blind' | 'deaf';
export type AppLanguage = 'en' | 'hi';
export type HapticIntensity = 'light' | 'medium' | 'strong';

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
