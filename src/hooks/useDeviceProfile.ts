import { useCallback, useEffect, useState } from 'react';

export type DeviceCategory = 'phone' | 'tablet' | 'laptop' | 'desktop';
export type DeviceOverride = 'auto' | DeviceCategory;
export type AppLayoutMode = 'mobile-app' | 'desktop';

export interface DeviceProfile {
  detectedCategory: DeviceCategory;
  deviceCategory: DeviceCategory;
  layoutMode: AppLayoutMode;
  override: DeviceOverride;
  setOverride: (next: DeviceOverride) => void;
  osName: string;
  browserName: string;
  viewportLabel: string;
  visualWidth: number;
  visualHeight: number;
  isTouchCapable: boolean;
  isStandalone: boolean;
  developerUnlocked: boolean;
  unlockDeveloperMode: () => void;
  resetDeveloperMode: () => void;
}

const OVERRIDE_KEY = 'sounddeck_device_override';
const DEV_UNLOCKED_KEY = 'sounddeck_dev_mode_unlocked';

function detectOsAndBrowser(ua: string): { osName: string; browserName: string } {
  const lower = ua.toLowerCase();
  let osName = 'Desktop OS';
  if (/iphone|ipod/.test(lower)) osName = 'iOS';
  else if (/ipad/.test(lower) || (/macintosh/.test(lower) && navigator.maxTouchPoints > 1)) osName = 'iPadOS';
  else if (/android/.test(lower)) osName = 'Android';
  else if (/cros/.test(lower)) osName = 'ChromeOS';
  else if (/windows/.test(lower)) osName = 'Windows';
  else if (/mac os x|macintosh/.test(lower)) osName = 'macOS';
  else if (/linux/.test(lower)) osName = 'Linux';

  let browserName = 'Web Browser';
  if (/opera mini|opios/.test(lower)) browserName = 'Opera Mini';
  else if (/edg\/|edga\/|edgios\//.test(lower)) browserName = 'Edge';
  else if (/opr\/|opera/.test(lower)) browserName = 'Opera';
  else if (/firefox|fxios/.test(lower)) browserName = 'Firefox';
  else if (/chrome|crios/.test(lower)) browserName = 'Chrome';
  else if (/safari/.test(lower)) browserName = 'Safari';

  return { osName, browserName };
}

export function detectHardwareDeviceCategory(): DeviceCategory {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'desktop';
  }

  const vv = window.visualViewport;
  const vw = vv ? vv.width : window.innerWidth;
  const vh = vv ? vv.height : window.innerHeight;
  const sw = window.screen?.width || vw;
  const sh = window.screen?.height || vh;
  const minScreen = Math.min(sw, sh);
  const maxTouch = navigator.maxTouchPoints || 0;
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const uaMobile =
    (navigator as unknown as { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile ??
    false;

  const ua = navigator.userAgent || '';
  const lower = ua.toLowerCase();

  const isIPhoneOrPod = /iphone|ipod/.test(lower);
  const isIPad = /ipad/.test(lower) || (/macintosh/.test(lower) && maxTouch > 1);
  const isAndroid = /android/.test(lower);
  const isAndroidMobile = isAndroid && /mobile/.test(lower);
  const isAndroidTablet = isAndroid && !/mobile/.test(lower);
  const isGenericTablet = /tablet|kindle|playbook|silk/.test(lower);
  const isGenericMobile = /windows phone|blackberry|opera mini|iemobile|infinix|hot|tecno|itel/.test(lower);

  if (vw < 768 || minScreen < 600 || isIPhoneOrPod || isAndroidMobile || isGenericMobile || uaMobile) {
    return 'phone';
  }

  if (isIPad || isAndroidTablet || isGenericTablet) {
    return 'tablet';
  }

  if (vw < 768) {
    return 'phone';
  }

  if ((coarsePointer || maxTouch > 1) && vw >= 768 && vw < 1200) {
    return 'tablet';
  }

  if (sw < 1536 || vw < 1536) {
    return 'laptop';
  }

  return 'desktop';
}

function readStoredOverride(): DeviceOverride {
  try {
    const params = new URLSearchParams(window.location.search);
    const paramDevice = params.get('device');
    if (
      paramDevice === 'phone' ||
      paramDevice === 'tablet' ||
      paramDevice === 'laptop' ||
      paramDevice === 'desktop'
    ) {
      return paramDevice;
    }
    const saved = localStorage.getItem(OVERRIDE_KEY);
    if (
      saved === 'phone' ||
      saved === 'tablet' ||
      saved === 'laptop' ||
      saved === 'desktop' ||
      saved === 'auto'
    ) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function useDeviceProfile(): DeviceProfile {
  const [detectedCategory, setDetectedCategory] = useState<DeviceCategory>(() =>
    detectHardwareDeviceCategory()
  );
  const [override, setOverrideState] = useState<DeviceOverride>(() => readStoredOverride());
  const [visualWidth, setVisualWidth] = useState(() =>
    typeof window !== 'undefined' ? window.visualViewport?.width || window.innerWidth : 1440
  );
  const [visualHeight, setVisualHeight] = useState(() =>
    typeof window !== 'undefined' ? window.visualViewport?.height || window.innerHeight : 900
  );
  const [viewportLabel, setViewportLabel] = useState(() =>
    typeof window !== 'undefined' ? `${Math.round(window.visualViewport?.width || window.innerWidth)}×${Math.round(window.visualViewport?.height || window.innerHeight)}` : '1440×900'
  );
  const [isStandalone, setIsStandalone] = useState(false);
  const [developerUnlocked, setDeveloperUnlocked] = useState(() => {
    try {
      return localStorage.getItem(DEV_UNLOCKED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    let orientationTimer: number | null = null;

    const updateMetrics = () => {
      const vv = window.visualViewport;
      const vw = vv ? vv.width : window.innerWidth;
      const vh = vv ? vv.height : window.innerHeight;
      setVisualWidth(vw);
      setVisualHeight(vh);
      setDetectedCategory(detectHardwareDeviceCategory());
      setViewportLabel(`${Math.round(vw)}×${Math.round(vh)}`);
      const standalone =
        (window.matchMedia?.('(display-mode: standalone)').matches ?? false) ||
        (window.matchMedia?.('(display-mode: window-controls-overlay)').matches ?? false) ||
        (window.matchMedia?.('(display-mode: minimal-ui)').matches ?? false) ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true;
      setIsStandalone(standalone);
    };

    const handleOrientationChange = () => {
      updateMetrics();
      if (orientationTimer !== null) {
        window.clearTimeout(orientationTimer);
      }
      orientationTimer = window.setTimeout(updateMetrics, 140);
    };

    const standaloneQuery = window.matchMedia?.('(display-mode: standalone)');
    const wcoQuery = window.matchMedia?.('(display-mode: window-controls-overlay)');

    updateMetrics();
    window.addEventListener('resize', updateMetrics);
    window.addEventListener('orientationchange', handleOrientationChange);
    window.visualViewport?.addEventListener('resize', updateMetrics);
    window.visualViewport?.addEventListener('scroll', updateMetrics);
    standaloneQuery?.addEventListener?.('change', updateMetrics);
    wcoQuery?.addEventListener?.('change', updateMetrics);
    return () => {
      if (orientationTimer !== null) {
        window.clearTimeout(orientationTimer);
      }
      window.removeEventListener('resize', updateMetrics);
      window.removeEventListener('orientationchange', handleOrientationChange);
      window.visualViewport?.removeEventListener('resize', updateMetrics);
      window.visualViewport?.removeEventListener('scroll', updateMetrics);
      standaloneQuery?.removeEventListener?.('change', updateMetrics);
      wcoQuery?.removeEventListener?.('change', updateMetrics);
    };
  }, []);

  const setOverride = useCallback((next: DeviceOverride) => {
    setOverrideState(next);
    try {
      localStorage.setItem(OVERRIDE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const unlockDeveloperMode = useCallback(() => {
    setDeveloperUnlocked(true);
    try {
      localStorage.setItem(DEV_UNLOCKED_KEY, 'true');
    } catch {
      // ignore
    }
  }, []);

  const resetDeveloperMode = useCallback(() => {
    setDeveloperUnlocked(false);
    try {
      localStorage.removeItem(DEV_UNLOCKED_KEY);
    } catch {
      // ignore
    }
  }, []);

  const deviceCategory: DeviceCategory = override === 'auto' ? detectedCategory : override;
  const layoutMode: AppLayoutMode =
    deviceCategory === 'phone' || deviceCategory === 'tablet' ? 'mobile-app' : 'desktop';

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const { osName, browserName } = detectOsAndBrowser(ua);
  const isTouchCapable =
    typeof navigator !== 'undefined' &&
    (navigator.maxTouchPoints > 0 ||
      (typeof window !== 'undefined' &&
        (window.matchMedia?.('(pointer: coarse)').matches ?? false)));

  return {
    detectedCategory,
    deviceCategory,
    layoutMode,
    override,
    setOverride,
    osName,
    browserName,
    viewportLabel,
    visualWidth,
    visualHeight,
    isTouchCapable,
    isStandalone,
    developerUnlocked,
    unlockDeveloperMode,
    resetDeveloperMode,
  };
}
