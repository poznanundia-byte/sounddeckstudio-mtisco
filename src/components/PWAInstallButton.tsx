import React, { useState } from 'react';
import { Download, X, Smartphone, Laptop, Tablet, Monitor } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { type DeviceProfile } from '../hooks/useDeviceProfile';
import { DeviceInstallerModal } from './DeviceInstallerModal';
import {
  getShareableAppUrl,
  resolvePublicAsset,
  toSharedAiStudioUrl,
} from '../assets/studioAssets';
import { refreshAppShellCache } from '../services/autoUpdateManager';

function buildAutoinstallUrl(rawUrl: string): string {
  const cleanBase = rawUrl.split('#')[0];
  return `${cleanBase}${cleanBase.includes('?') ? '&' : '?'}autoinstall=1`;
}

function resolveCanonicalInstallUrl(targetUrl?: string): string {
  const raw = (targetUrl || '').trim();
  const fallback = getShareableAppUrl();
  if (!raw) return fallback;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
      return fallback;
    }
    return toSharedAiStudioUrl(parsed.toString()).replace(/["'`\r\n]/g, '');
  } catch {
    return fallback;
  }
}

export function triggerAppLauncherDownload(deviceCategory: string): void {
  const origin = buildAutoinstallUrl(resolveCanonicalInstallUrl());
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>SoundDeck Studio Installer (${deviceCategory})</title>
  <meta http-equiv="refresh" content="0;url=${origin}" />
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0B0D10; color: #F1F5F9; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }
    .card { text-align: center; padding: 32px 24px; border: 1px solid #2A313E; border-radius: 20px; background: #13161B; max-width: 400px; box-shadow: 0 24px 60px rgba(0,0,0,0.65); }
    .notes { font-size: 24px; color: #F59E0B; letter-spacing: 8px; margin-bottom: 12px; }
    a { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; margin-top: 18px; padding: 12px 24px; border-radius: 12px; background: #F59E0B; color: #0B0D10; font-weight: 700; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="notes">&#9833; &#9834; &#9835; &#9836;</div>
    <h2>SoundDeck Studio</h2>
    <p>Launching standalone ${deviceCategory} app installer (no browser URL bar)...</p>
    <a href="${origin}">Install Standalone App</a>
  </div>
  <script>window.location.replace(${JSON.stringify(origin)});</script>
</body>
</html>`;
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SoundDeck-Studio-${deviceCategory}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function triggerDesktopLauncherDownload(
  targetUrl: string,
  osName: string
): Promise<'windows' | 'mac' | 'linux'> {
  const lowerOs = osName.toLowerCase();
  const osKey: 'windows' | 'mac' | 'linux' = lowerOs.includes('mac')
    ? 'mac'
    : lowerOs.includes('linux')
    ? 'linux'
    : 'windows';
  const cleanUrl = resolveCanonicalInstallUrl(targetUrl);

  const fileName =
    osKey === 'mac'
      ? 'SoundDeck-Studio-Mac-Installer.command'
      : osKey === 'linux'
      ? 'SoundDeck-Studio-Linux-Installer.sh'
      : 'SoundDeck-Studio-Windows-Installer.bat';

  try {
    const endpoint = `/api/app/download-desktop-launcher?url=${encodeURIComponent(
      cleanUrl
    )}&os=${osKey}`;
    const response = await fetch(endpoint);
    const contentType = response.headers.get('content-type') || '';
    if (response.ok && contentType.includes('text/plain')) {
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return osKey;
    }
  } catch {
    // Fall back to client-generated standalone launcher when hosted statically or offline
  }

  const content =
    osKey === 'mac'
      ? [
          '#!/bin/bash',
          `APP_URL="${cleanUrl}"`,
          'if [ -d "/Applications/Google Chrome.app" ]; then',
          '  open -na "Google Chrome" --args --app="$APP_URL" --new-window',
          'elif [ -d "/Applications/Microsoft Edge.app" ]; then',
          '  open -na "Microsoft Edge" --args --app="$APP_URL" --new-window',
          'elif [ -d "/Applications/Brave Browser.app" ]; then',
          '  open -na "Brave Browser" --args --app="$APP_URL" --new-window',
          'else',
          '  open "$APP_URL"',
          'fi',
          '',
        ].join('\n')
      : osKey === 'linux'
      ? [
          '#!/usr/bin/env bash',
          `APP_URL="${cleanUrl}"`,
          'BROWSER_BIN=""',
          'for candidate in google-chrome chromium chromium-browser microsoft-edge brave-browser; do',
          '  if command -v "$candidate" >/dev/null 2>&1; then',
          '    BROWSER_BIN="$candidate"',
          '    break',
          '  fi',
          'done',
          'if [ -n "$BROWSER_BIN" ]; then',
          '  mkdir -p "$HOME/.local/share/applications"',
          '  cat > "$HOME/.local/share/applications/sounddeck-studio.desktop" <<EOF',
          '[Desktop Entry]',
          'Version=1.0',
          'Type=Application',
          'Name=SoundDeck Studio',
          'Comment=Standalone Music Studio & DJ Console',
          'Exec=$BROWSER_BIN --app=$APP_URL --new-window',
          'Terminal=false',
          'Categories=AudioVideo;Audio;Music;',
          'EOF',
          '  nohup "$BROWSER_BIN" --app="$APP_URL" --new-window >/dev/null 2>&1 &',
          'else',
          '  xdg-open "$APP_URL" >/dev/null 2>&1 &',
          'fi',
          '',
        ].join('\n')
      : [
          '@echo off',
          'setlocal EnableExtensions',
          `set "APP_URL=${cleanUrl}"`,
          'set "BROWSER_EXE="',
          'if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER_EXE=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
          'if not defined BROWSER_EXE if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER_EXE=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
          'if not defined BROWSER_EXE if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER_EXE=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
          'if not defined BROWSER_EXE if exist "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER_EXE=%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"',
          'if not defined BROWSER_EXE if exist "%ProgramFiles%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe" set "BROWSER_EXE=%ProgramFiles%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe"',
          'if not defined BROWSER_EXE for %%B in (msedge.exe chrome.exe brave.exe) do if not defined BROWSER_EXE for /f "delims=" %%P in (\'where %%B 2^>nul\') do set "BROWSER_EXE=%%P"',
          'if defined BROWSER_EXE (',
          '  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $lnk = $ws.CreateShortcut([Environment]::GetFolderPath(\'Desktop\') + \'\\SoundDeck Studio.lnk\'); $lnk.TargetPath = \'%BROWSER_EXE%\'; $lnk.Arguments = \'--app=%APP_URL% --new-window\'; $lnk.Save()" >nul 2>&1',
          '  start "" "%BROWSER_EXE%" --app="%APP_URL%" --new-window',
          ') else (',
          '  start "" "%APP_URL%"',
          ')',
          'endlocal',
          '',
        ].join('\r\n');

  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return osKey;
}

export async function cacheStudioOfflineAssets(): Promise<void> {
  try {
    await refreshAppShellCache();
    if ('serviceWorker' in navigator) {
      await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((resolve) => window.setTimeout(resolve, 1200)),
      ]);
    }
  } catch {
    // Service worker precache handles offline assets
  }
}

export const PWAInstallButton: React.FC<{
  deviceProfile?: DeviceProfile;
  onOpenInstaller?: () => void;
}> = ({ deviceProfile, onOpenInstaller }) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, installing, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [downloadedNotice, setDownloadedNotice] = useState<string | null>(null);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = () => {
    if (onOpenInstaller) {
      onOpenInstaller();
      return;
    }
    setShowGuide(true);
  };

  const handleDownloadLauncher = async () => {
    triggerAppLauncherDownload(deviceProfile?.deviceCategory || 'app');
    await cacheStudioOfflineAssets();
    setDownloadedNotice(
      'Standalone app package downloaded and offline studio shell cached for your device!'
    );
  };

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        disabled={installing}
        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shadow-md shadow-amber-500/20 disabled:opacity-60 shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span>{installing ? 'Installing...' : 'Install App'}</span>
      </button>

      {!onOpenInstaller && deviceProfile && (
        <DeviceInstallerModal
          isOpen={showGuide}
          onClose={() => setShowGuide(false)}
          deviceProfile={deviceProfile}
          canTriggerNativeInstall={isInstallable}
          installing={installing}
          isIOS={isIOS}
          isInIframe={isInIframe}
          onNativeInstall={install}
          onDownloadAppShortcut={handleDownloadLauncher}
          downloadedNotice={downloadedNotice}
        />
      )}
    </>
  );
};

export { triggerAndroidProjectDownload } from '../utils/androidInstallBridge';

export const PWAInstallBanner: React.FC<{
  deviceProfile: DeviceProfile;
  onOpenInstaller: (initialView?: 'about' | 'android' | 'wireless' | 'adaptive') => void;
}> = ({ deviceProfile, onOpenInstaller }) => {
  const { isInstallable, isInstalled, installing, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('sounddeck_install_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });

  if (isInstalled || dismissed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem('sounddeck_install_banner_dismissed', '1');
    } catch {
      // ignore
    }
  };

  const handlePrimaryInstall = async () => {
    void cacheStudioOfflineAssets();
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') return;
    }
    onOpenInstaller('about');
  };

  const DeviceIcon =
    deviceProfile.deviceCategory === 'phone'
      ? Smartphone
      : deviceProfile.deviceCategory === 'tablet'
      ? Tablet
      : deviceProfile.deviceCategory === 'laptop'
      ? Laptop
      : Monitor;

  return (
    <div className="rounded-xl bg-[#13161B] border border-amber-500/40 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <img
          src={resolvePublicAsset('pwa-192x192.png')}
          alt="SoundDeck App"
          className="w-10 h-10 rounded-lg border border-[#2A313E] shrink-0"
        />
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-semibold text-slate-100 flex items-center gap-1.5">
            <span>Install Standalone SoundDeck App</span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Runs in its own app window with zero browser link bar &amp; offline support — auto-fits{' '}
            <span className="text-amber-300 font-medium inline-flex items-center gap-1">
              <DeviceIcon className="w-3 h-3 inline" />
              {deviceProfile.deviceCategory}
            </span>
            .
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => void handlePrimaryInstall()}
          disabled={installing}
          className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{installing ? 'Installing...' : 'Install Standalone App'}</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenInstaller('android')}
          className="min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-medium border border-emerald-500/40 whitespace-nowrap transition-colors flex items-center gap-1.5"
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>Android (Kotlin)</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenInstaller('wireless')}
          className="min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] text-slate-200 text-xs font-medium border border-[#232833] whitespace-nowrap transition-colors"
        >
          Share / QR
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1B2028] flex items-center justify-center transition-colors"
          aria-label="Dismiss install banner"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

