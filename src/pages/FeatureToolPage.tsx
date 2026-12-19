import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {ConversationMemoryPanel} from '../components/features/ConversationMemoryPanel';
import {DocumentExplainerPanel} from '../components/features/DocumentExplainerPanel';
import {FindObjectPanel} from '../components/features/FindObjectPanel';
import {PersonalAlertsPanel} from '../components/features/PersonalAlertsPanel';
import {SavedObjectsPanel} from '../components/features/SavedObjectsPanel';
import {WhatsChangedPanel} from '../components/features/WhatsChangedPanel';
import {useAccessibility} from '../context/AccessibilityContext';
import type {PageId} from '../types';

export type FeatureToolPageId =
  | 'find-object'
  | 'saved-objects'
  | 'whats-changed'
  | 'conversation-memory'
  | 'document-explainer'
  | 'alerts';

interface FeatureToolPageProps {
  page: FeatureToolPageId;
  onNavigate: (page: PageId) => void;
  initialFindObjectId?: string | null;
  onSearchSavedObject?: (objectId: string) => void;
}

export function FeatureToolPage({
  page,
  onNavigate,
  initialFindObjectId,
  onSearchSavedObject,
}: FeatureToolPageProps) {
  const {preferences} = useAccessibility();
  const isHindi = (preferences.language ?? 'en') === 'hi';

  const meta: Record<
    FeatureToolPageId,
    {title: string; shortTitle: string; subtitle: string}
  > = {
    'find-object': {
      title: isHindi ? 'मेरी वस्तु खोजें' : 'Find My Object',
      shortTitle: isHindi ? 'खोजें' : 'Find Object',
      subtitle: isHindi
        ? 'अपनी सहेजी गई व्यक्तिगत वस्तुओं को नाम से खोजें और कैमरे के सामने ढूँढें।'
        : 'Search for one of your saved personal items and match it against the live camera view.',
    },
    'saved-objects': {
      title: isHindi ? 'मेरी सहेजी गई वस्तुएँ' : 'My Saved Objects',
      shortTitle: isHindi ? 'सहेजी वस्तुएँ' : 'Saved Objects',
      subtitle: isHindi
        ? 'अपनी ज़रूरी वस्तुओं की फोटो और पहचान केवल इसी ब्राउज़र में सुरक्षित रखें।'
        : 'Save personal items locally in your browser so Find My Object can recognize your exact belongings.',
    },
    'whats-changed': {
      title: isHindi ? 'क्या बदला है?' : "What's Changed?",
      shortTitle: isHindi ? 'बदलाव' : "What's Changed",
      subtitle: isHindi
        ? 'अस्थायी Before और Now फ़ोटो की तुलना करके नई, हटी या खिसकी हुई वस्तुएँ जानें।'
        : 'Compare temporary Before and Now snapshots to highlight appeared, missing, moved, or lighting changes.',
    },
    'conversation-memory': {
      title: isHindi ? 'संवाद स्मृति' : 'Conversation Memory',
      shortTitle: isHindi ? 'संवाद' : 'Conversation',
      subtitle: isHindi
        ? 'लाइव ट्रांसक्रिप्शन, तेज़ खोज और AI सारांश — बिना अनुमति कुछ भी सहेजा नहीं जाता।'
        : 'Live transcription, typed reply banner, search, and AI key points. Nothing is saved unless you save it.',
    },
    'document-explainer': {
      title: isHindi ? 'स्मार्ट दस्तावेज़ व्याख्या' : 'Smart Document Explainer',
      shortTitle: isHindi ? 'दस्तावेज़' : 'Documents',
      subtitle: isHindi
        ? 'दस्तावेज़ की फ़ोटो, PDF या टेक्स्ट को सरल अंग्रेज़ी और सरल हिन्दी में समझें।'
        : 'Capture or upload a page, PDF, or pasted text to get OCR text, key info, warnings, and plain English + Hindi summaries.',
    },
    alerts: {
      title: isHindi ? 'व्यक्तिगत ध्वनि अलर्ट' : 'Personal Alert Intelligence',
      shortTitle: isHindi ? 'अलर्ट' : 'Alerts',
      subtitle: isHindi
        ? 'माइक्रोफ़ोन ऊर्जा से तेज़ और अचानक आई ध्वनियों के लिए स्क्रीन फ़्लैश व हैप्टिक चेतावनी।'
        : 'Browser RMS and sudden-impulse monitoring with visual flash, haptic pulse, and optional spoken cues.',
    },
  };

  const info = meta[page];

  return (
    <WorkspaceLayout
      currentPage={page}
      onNavigate={onNavigate}
      title={info.title}
      shortTitle={info.shortTitle}
      subtitle={info.subtitle}
    >
      {page === 'find-object' && (
        <FindObjectPanel
          mode="general"
          initialObjectId={initialFindObjectId}
          onOpenSavedObjects={() => onNavigate('saved-objects')}
        />
      )}
      {page === 'saved-objects' && (
        <SavedObjectsPanel
          mode="general"
          onSearchObject={(id) => {
            if (onSearchSavedObject) {
              onSearchSavedObject(id);
            } else {
              onNavigate('find-object');
            }
          }}
        />
      )}
      {page === 'whats-changed' && <WhatsChangedPanel mode="general" />}
      {page === 'conversation-memory' && <ConversationMemoryPanel mode="general" />}
      {page === 'document-explainer' && <DocumentExplainerPanel mode="general" />}
      {page === 'alerts' && <PersonalAlertsPanel mode="general" />}
    </WorkspaceLayout>
  );
}
