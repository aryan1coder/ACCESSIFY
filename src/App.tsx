/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {useCallback, useEffect, useState} from 'react';
import {OfflineIndicator, PWAInstallPopup} from './components/PWAInstallPrompt';
import {ToastRegion} from './components/ToastRegion';
import {AccessibilityProvider, useAccessibility} from './context/AccessibilityContext';
import {AssistantPage} from './pages/AssistantPage';
import {BlindModePage} from './pages/BlindModePage';
import {DashboardPage} from './pages/DashboardPage';
import {DeafModePage} from './pages/DeafModePage';
import {FeatureToolPage, type FeatureToolPageId} from './pages/FeatureToolPage';
import {ImageStudioPage} from './pages/ImageStudioPage';
import {LandingPage} from './pages/LandingPage';
import {LiveCaptionsPage} from './pages/LiveCaptionsPage';
import {ProfilesPage} from './pages/ProfilesPage';
import {SettingsPage} from './pages/SettingsPage';
import {TextReaderPage} from './pages/TextReaderPage';
import type {PageId} from './types';

const FEATURE_TOOL_PAGES: FeatureToolPageId[] = [
  'find-object',
  'saved-objects',
  'whats-changed',
  'conversation-memory',
  'document-explainer',
  'alerts',
];

const VALID_PAGES: PageId[] = [
  'landing',
  'dashboard',
  'profiles',
  'blind',
  'deaf',
  'image',
  'reader',
  'captions',
  'assistant',
  'settings',
  ...FEATURE_TOOL_PAGES,
];

function getInitialPage(): PageId {
  if (typeof window === 'undefined') return 'landing';
  const hash = window.location.hash.replace('#', '') as PageId;
  return VALID_PAGES.includes(hash) ? hash : 'landing';
}

function AccessifyShell() {
  const [page, setPage] = useState<PageId>(getInitialPage);
  const [initialFindObjectId, setInitialFindObjectId] = useState<string | null>(null);
  const {preferences, updatePreferences, notify, clearToasts} = useAccessibility();

  const navigate = useCallback(
    (next: PageId) => {
      clearToasts();
      setPage(next);
      if (typeof window !== 'undefined') {
        const targetHash = next === 'landing' ? '' : `#${next}`;
        if (window.location.hash !== targetHash) {
          window.history.pushState(null, '', targetHash || window.location.pathname);
        }
        window.scrollTo({top: 0, behavior: 'auto'});
      }
      window.requestAnimationFrame(() => {
        document.getElementById('main-content')?.focus({preventScroll: true});
      });
    },
    [clearToasts],
  );

  useEffect(() => {
    const onPopState = () => {
      clearToasts();
      setPage(getInitialPage());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [clearToasts]);

  // Global keyboard shortcuts (Alt+1..6, Alt+H high contrast, Alt+D theme toggle)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const key = e.key.toLowerCase();

      if (key === '1') {
        e.preventDefault();
        navigate('dashboard');
      } else if (key === '2') {
        e.preventDefault();
        navigate('image');
      } else if (key === '3') {
        e.preventDefault();
        navigate('reader');
      } else if (key === '4') {
        e.preventDefault();
        navigate('captions');
      } else if (key === '5') {
        e.preventDefault();
        navigate('assistant');
      } else if (key === '6') {
        e.preventDefault();
        navigate('settings');
      } else if (key === 'h') {
        e.preventDefault();
        const nextTheme = preferences.theme === 'high-contrast' ? 'light' : 'high-contrast';
        updatePreferences({theme: nextTheme});
        notify(
          nextTheme === 'high-contrast'
            ? 'High contrast mode enabled.'
            : 'High contrast mode disabled.',
          'info',
          {key: 'theme'},
        );
      } else if (key === 'd') {
        e.preventDefault();
        const nextTheme = preferences.theme === 'dark' ? 'light' : 'dark';
        updatePreferences({theme: nextTheme});
        notify(`Switched to ${nextTheme} theme.`, 'info', {key: 'theme'});
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, notify, preferences.theme, updatePreferences]);

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {page === 'landing' && <LandingPage onNavigate={navigate} />}
      {page === 'dashboard' && <DashboardPage onNavigate={navigate} />}
      {page === 'profiles' && <ProfilesPage onNavigate={navigate} />}
      {page === 'blind' && <BlindModePage onNavigate={navigate} />}
      {page === 'deaf' && <DeafModePage onNavigate={navigate} />}
      {page === 'image' && <ImageStudioPage onNavigate={navigate} />}
      {page === 'reader' && <TextReaderPage onNavigate={navigate} />}
      {page === 'captions' && <LiveCaptionsPage onNavigate={navigate} />}
      {page === 'assistant' && <AssistantPage onNavigate={navigate} />}
      {page === 'settings' && <SettingsPage onNavigate={navigate} />}
      {FEATURE_TOOL_PAGES.includes(page as FeatureToolPageId) && (
        <FeatureToolPage
          page={page as FeatureToolPageId}
          onNavigate={navigate}
          initialFindObjectId={initialFindObjectId}
          onSearchSavedObject={(objectId) => {
            setInitialFindObjectId(objectId);
            navigate('find-object');
          }}
        />
      )}

      <PWAInstallPopup suppressPopup={page === 'blind'} />
      <OfflineIndicator />
      <ToastRegion />
    </>
  );
}

export default function App() {
  return (
    <AccessibilityProvider>
      <AccessifyShell />
    </AccessibilityProvider>
  );
}
