import type {PageId, ToolKey} from './types';

export const HERO_IMAGE = '/src/assets/images/hero_accessible_workspace_1797656677633.jpg';

export const SAMPLE_IMAGES = [
  {
    id: 'transit-sign',
    label: 'Train station sign',
    fileName: 'platform-4-signage.jpg',
    url: '/src/assets/images/sample_transit_sign_1797656679005.jpg',
    alt: 'Modern sunlit train station concourse with a navy overhead directional sign reading Platform 4, Express East, Elevator Ahead, Departure 10:42 AM next to a digital timetable board.',
    hint: 'Tests directional reading, departure schedule OCR, and spatial orientation cues.',
  },
  {
    id: 'vitamin-label',
    label: 'Vitamin bottle label',
    fileName: 'vitamin-d3-label.jpg',
    url: '/src/assets/images/sample_nutrition_label_1797656680220.jpg',
    alt: 'Amber glass bottle labeled Daily Vitamin D3 1000 IU, 60 Tablets, Take 1 tablet daily with food, beside a glass of water and reading glasses on a stone countertop.',
    hint: 'Tests small-print label reading, dosage instructions, and domestic scene context.',
  },
];

export const TOOL_META: Record<
  ToolKey,
  {title: string; shortLabel: string; page: PageId; description: string; shortcut: string}
> = {
  image: {
    title: 'Image Understanding Studio',
    shortLabel: 'Image Studio',
    page: 'image',
    description:
      'Use Photo Understanding and the voice-guided Live Scene Guide to describe photos, signs, labels, and surroundings in plain language with extracted text and instant audio playback.',
    shortcut: 'Alt + 2',
  },
  reader: {
    title: 'Smart Text Reader',
    shortLabel: 'Text Reader',
    page: 'reader',
    description:
      'Paste text or upload TXT, MD, or PDF documents to listen with speed control and active word highlighting.',
    shortcut: 'Alt + 3',
  },
  captions: {
    title: 'Live Caption Studio',
    shortLabel: 'Live Captions',
    page: 'captions',
    description:
      'Transcribe microphone speech into large, readable live captions with language options and transcript export.',
    shortcut: 'Alt + 4',
  },
  assistant: {
    title: 'Accessibility Assistant',
    shortLabel: 'AI Assistant',
    page: 'assistant',
    description:
      'Ask follow-up questions about any uploaded image or document and simplify complex passages clearly.',
    shortcut: 'Alt + 5',
  },
};

export const CAPTION_LANGUAGES = [
  {code: 'en-US', label: 'English (United States)'},
  {code: 'en-GB', label: 'English (United Kingdom)'},
  {code: 'hi-IN', label: 'Hindi (India)'},
  {code: 'es-ES', label: 'Spanish (Spain)'},
  {code: 'fr-FR', label: 'French (France)'},
  {code: 'de-DE', label: 'German (Germany)'},
  {code: 'ja-JP', label: 'Japanese (Japan)'},
  {code: 'pt-BR', label: 'Portuguese (Brazil)'},
  {code: 'zh-CN', label: 'Chinese (Simplified)'},
];

export const KEYBOARD_SHORTCUTS = [
  {keys: 'Alt + 1', action: 'Open Accessibility Dashboard'},
  {keys: 'Alt + 2', action: 'Open Image Understanding Studio'},
  {keys: 'Alt + 3', action: 'Open Smart Text Reader'},
  {keys: 'Alt + 4', action: 'Open Live Caption Studio'},
  {keys: 'Alt + 5', action: 'Open Accessibility Assistant'},
  {keys: 'Alt + 6', action: 'Open Accessibility Settings'},
  {keys: 'Alt + H', action: 'Toggle High Contrast mode'},
  {keys: 'Alt + D', action: 'Toggle Light / Dark theme'},
  {keys: 'Tab / Shift + Tab', action: 'Move between interactive controls'},
];

export const SAMPLE_READING_TEXT = `Accessible digital content removes unnecessary friction for everyone. When websites combine clear headings, sufficient color contrast, descriptive alternative text, and full keyboard navigation, readers can move through information independently without needing to guess where controls lead.

Plain language matters just as much as technical markup. Short paragraphs, concrete verbs, and predictable page structure lower cognitive load for people using screen readers, voice dictation, magnification tools, or captions in noisy environments.

Use Smart Text Reader to adjust speaking speed, switch between installed system voices, or send this passage directly to the Accessibility Assistant for a concise summary.`;

export const VISION_SAFETY_DISCLAIMER =
  'ACCESSIFY Vision Assistant is an assistive visual observation tool and is NOT a replacement for a white cane, guide dog, or trained human assistance. It never guarantees obstacle detection and never gives road-crossing or route-safety instructions.';

export const VISION_PRIVACY_NOTE =
  'Images and live camera frames are sent to the server only after your explicit action and consent, processed transiently (store: false), and never saved to localStorage or activity history.';
