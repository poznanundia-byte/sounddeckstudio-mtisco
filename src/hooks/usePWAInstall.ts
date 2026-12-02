import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __pwaDeferredPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => {
    if (typeof window !== 'undefined' && window.__pwaDeferredPrompt) {
      return window.__pwaDeferredPrompt;
    }
    return null;
  });
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isInIframe, setIsInIframe] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const checkStandalone = () =>
      (window.matchMedia?.('(display-mode: standalone)').matches ?? false) ||
      (window.matchMedia?.('(display-mode: window-controls-overlay)').matches ?? false) ||
      (window.matchMedia?.('(display-mode: minimal-ui)').matches ?? false) ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    setIsInstalled(checkStandalone());

    try {
      setIsInIframe(window.self !== window.top);
    } catch {
      setIsInIframe(true);
    }

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(userAgent);
    setIsIOS(isIOSDevice);

    if (window.__pwaDeferredPrompt) {
      setDeferredPrompt(window.__pwaDeferredPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__pwaDeferredPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      window.__pwaDeferredPrompt = null;
    };

    const handleDisplayModeChange = () => {
      setIsInstalled(checkStandalone());
    };

    const standaloneQuery = window.matchMedia?.('(display-mode: standalone)');
    const wcoQuery = window.matchMedia?.('(display-mode: window-controls-overlay)');
    standaloneQuery?.addEventListener?.('change', handleDisplayModeChange);
    wcoQuery?.addEventListener?.('change', handleDisplayModeChange);

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      standaloneQuery?.removeEventListener?.('change', handleDisplayModeChange);
      wcoQuery?.removeEventListener?.('change', handleDisplayModeChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptToUse = deferredPrompt || window.__pwaDeferredPrompt || null;
    if (!promptToUse) return 'unavailable';
    setInstalling(true);
    try {
      await promptToUse.prompt();
      const { outcome } = await promptToUse.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
        window.__pwaDeferredPrompt = null;
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    } finally {
      setInstalling(false);
    }
  };

  const hasPrompt = Boolean(
    deferredPrompt || (typeof window !== 'undefined' && window.__pwaDeferredPrompt)
  );

  return {
    isInstallable: hasPrompt,
    isInstalled,
    isIOS,
    isInIframe,
    installing,
    install,
  };
}
