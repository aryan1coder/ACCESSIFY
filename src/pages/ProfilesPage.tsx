import {ArrowLeft, ArrowRight, Ear, Eye, Globe} from 'lucide-react';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {useAccessibility} from '../context/AccessibilityContext';
import {useHapticFeedback} from '../hooks/useHapticFeedback';
import type {PageId} from '../types';

interface ProfilesPageProps {
  onNavigate: (page: PageId) => void;
}

export function ProfilesPage({onNavigate}: ProfilesPageProps) {
  const {preferences, updatePreferences, notify} = useAccessibility();
  const lang = preferences.language ?? 'en';
  const isHindi = lang === 'hi';

  const haptic = useHapticFeedback({
    enabled: preferences.hapticEnabled,
    intensity: preferences.hapticIntensity,
    audioFallback: preferences.hapticAudioFallback,
  });

  const handleLanguageChange = (nextLang: 'en' | 'hi') => {
    updatePreferences({language: nextLang});
    haptic.trigger('confirm');
    notify(
      nextLang === 'hi' ? 'भाषा हिन्दी में बदली गई।' : 'Language switched to English.',
      'info',
      {key: 'language'},
    );
  };

  const handleSelectProfile = (profile: 'blind' | 'deaf') => {
    updatePreferences({profile});
    haptic.trigger('confirm');
    onNavigate(profile);
  };

  return (
    <WorkspaceLayout
      currentPage="profiles"
      onNavigate={onNavigate}
      title={isHindi ? 'सुलभता प्रोफ़ाइल चुनें' : 'Choose Your Experience'}
      shortTitle={isHindi ? 'प्रोफ़ाइल' : 'Profiles'}
      subtitle={
        isHindi
          ? 'अपनी ज़रूरत के अनुसार एक केंद्रित मोड चुनें। आप इसे कभी भी बदल सकते हैं।'
          : 'Select a focused mode designed around how you perceive your surroundings. You can switch anytime.'
      }
      actions={
        <div
          className="inline-flex items-center gap-1 rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1"
          role="group"
          aria-label={isHindi ? 'भाषा चुनें' : 'Select language'}
        >
          <Globe className="ml-2 h-4 w-4 text-[var(--ink-muted)] shrink-0" aria-hidden={true} />
          <button
            type="button"
            onClick={() => handleLanguageChange('en')}
            aria-pressed={!isHindi}
            className={`min-h-[40px] rounded-[9px] px-3 text-sm font-semibold transition-colors ${
              !isHindi
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => handleLanguageChange('hi')}
            aria-pressed={isHindi}
            className={`min-h-[40px] rounded-[9px] px-3 text-sm font-semibold transition-colors ${
              isHindi
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            हिन्दी
          </button>
        </div>
      }
    >
      <div className="grid gap-5 md:grid-cols-2">
        <button
          type="button"
          onClick={() => handleSelectProfile('blind')}
          className="hc-border glass-card group flex min-h-[240px] min-w-0 w-full flex-col justify-between gap-6 rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 text-left transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <div className="space-y-4">
            <span className="inline-flex h-14 w-14 items-center justify-center rounded-[16px] bg-[var(--accent-soft)] text-[var(--accent)]">
              <Eye className="h-7 w-7" aria-hidden={true} />
            </span>
            <div className="space-y-2">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[var(--ink)]">
                {isHindi ? 'दृष्टिबाधित एवं अल्प दृष्टि' : 'Blind & Low Vision'}
              </h2>
              <p className="text-base leading-relaxed text-[var(--ink-muted)]">
                {isHindi
                  ? 'आवाज़ और स्पर्श फ़ीडबैक (हप्टिक्स) के माध्यम से अपने आस-पास के वातावरण को समझें।'
                  : 'Experience your surroundings through voice and tactile feedback.'}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[var(--border)]/70 pt-4 text-sm font-semibold text-[var(--accent)]">
            <span>
              {isHindi
                ? 'लाइव दृश्य वर्णन • वॉइस प्रश्न • हप्टिक संकेत'
                : 'Live scene narration • Voice Q&A • Haptic cues'}
            </span>
            <ArrowRight
              className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-1"
              aria-hidden={true}
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleSelectProfile('deaf')}
          className="hc-border glass-card group flex min-h-[240px] min-w-0 w-full flex-col justify-between gap-6 rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 text-left transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <div className="space-y-4">
            <span className="inline-flex h-14 w-14 items-center justify-center rounded-[16px] bg-[var(--accent-soft)] text-[var(--accent)]">
              <Ear className="h-7 w-7" aria-hidden={true} />
            </span>
            <div className="space-y-2">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[var(--ink)]">
                {isHindi ? 'बधिर एवं श्रवण बाधित' : 'Deaf & Hard of Hearing'}
              </h2>
              <p className="text-base leading-relaxed text-[var(--ink-muted)]">
                {isHindi
                  ? 'लाइव कैप्शन और दृश्य अलर्ट के माध्यम से अपने आस-पास के वातावरण को समझें।'
                  : 'Understand your surroundings through live captions and visual alerts.'}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[var(--border)]/70 pt-4 text-sm font-semibold text-[var(--accent)]">
            <span>
              {isHindi
                ? 'लाइव कैप्शन • ध्वनि अलर्ट • संवाद मोड'
                : 'Live captions • Sound alerts • Conversation mode'}
            </span>
            <ArrowRight
              className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-1"
              aria-hidden={true}
            />
          </div>
        </button>
      </div>

      <div className="pt-2">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] px-3 text-sm font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] transition-colors"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden={true} />
          <span>{isHindi ? 'सामान्य कार्यक्षेत्र पर वापस जाएँ' : 'General Workspace'}</span>
        </button>
      </div>
    </WorkspaceLayout>
  );
}
