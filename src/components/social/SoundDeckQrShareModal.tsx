import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, X, Copy, Check, Download, Radio, User as UserIcon, Share2 } from 'lucide-react';
import type { SoundDeckStudioSpace } from '../../services/sounddeckSocial';

interface SoundDeckQrShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId?: string;
  userName: string;
  userHandle: string;
  spaces: SoundDeckStudioSpace[];
  initialMode?: 'profile' | 'space';
  initialSpaceId?: string | null;
}

export function SoundDeckQrShareModal({
  isOpen,
  onClose,
  userId,
  userName,
  userHandle,
  spaces,
  initialMode = 'profile',
  initialSpaceId = null,
}: SoundDeckQrShareModalProps) {
  const [mode, setMode] = useState<'profile' | 'space'>(initialMode);
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>(
    initialSpaceId || spaces[0]?.id || ''
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setMode(initialMode);
    if (initialSpaceId) {
      setSelectedSpaceId(initialSpaceId);
    } else if (!selectedSpaceId && spaces[0]?.id) {
      setSelectedSpaceId(spaces[0].id);
    }
  }, [initialMode, initialSpaceId, spaces, selectedSpaceId, isOpen]);

  const selectedSpace = spaces.find((s) => s.id === selectedSpaceId) || spaces[0] || null;

  const shareUrl = (() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://sounddeck.studio';
    if (mode === 'space' && selectedSpace) {
      return `${origin}/?tab=social&space=${encodeURIComponent(selectedSpace.id)}`;
    }
    const cleanProfile = encodeURIComponent(userId || userHandle.replace(/^@/, '') || 'creator');
    return `${origin}/?tab=social&profile=${cleanProfile}&handle=${encodeURIComponent(userHandle)}`;
  })();

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void QRCode.toDataURL(shareUrl, {
      width: 320,
      margin: 2,
      color: {
        dark: '#0B0D10',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch((err) => {
        console.error('QR generation error:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [shareUrl, isOpen]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download =
      mode === 'space' && selectedSpace
        ? `sounddeck-space-${selectedSpace.id}.png`
        : `sounddeck-profile-${userHandle.replace(/[^a-z0-9]/gi, '')}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title:
            mode === 'space' && selectedSpace
              ? `Join Studio Space: ${selectedSpace.title}`
              : `${userName} (${userHandle}) on SoundDeck Social`,
          text:
            mode === 'space' && selectedSpace
              ? `Tap to join my live audio Studio Space on SoundDeck`
              : `Scan or tap to connect with ${userName} on SoundDeck Social`,
          url: shareUrl,
        });
      } catch {
        // user cancelled share
      }
    } else {
      await handleCopy();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SoundDeck QR Code Share"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#232833] bg-[#11141B] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#232833] bg-[#151922] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Persistent QR Code Share</h3>
              <p className="text-[11px] text-slate-400">
                Scan from phone, tablet, or laptop to open immediately
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#232833]"
            aria-label="Close QR modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Mode Toggle */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0B0D10] border border-[#232833]">
            <button
              type="button"
              onClick={() => setMode('profile')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'profile'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5" />
              <span>Creator Profile</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('space')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'space'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Studio Space</span>
            </button>
          </div>

          {/* Space Selector when in space mode */}
          {mode === 'space' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Select Studio Space Room
              </label>
              {spaces.length === 0 ? (
                <p className="text-xs text-slate-400 bg-[#0B0D10] border border-[#232833] rounded-lg px-3 py-2">
                  No active Studio Spaces yet. Start one in the Studio Spaces tab to share it!
                </p>
              ) : (
                <select
                  value={selectedSpace?.id || ''}
                  onChange={(e) => setSelectedSpaceId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-white focus:outline-none focus:border-emerald-500"
                >
                  {spaces.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.title} ({sp.hostName})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Scannable QR Card */}
          <div className="rounded-2xl bg-gradient-to-br from-[#181C26] to-[#0E1117] border border-[#2A3140] p-5 flex flex-col items-center text-center space-y-3">
            <div className="p-3 rounded-2xl bg-white shadow-xl">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="SoundDeck Scannable QR Code"
                  className="w-48 h-48 sm:w-52 sm:h-52 object-contain"
                />
              ) : (
                <div className="w-48 h-48 flex items-center justify-center text-xs text-slate-500">
                  Generating QR...
                </div>
              )}
            </div>

            <div className="space-y-0.5 max-w-full">
              <div className="text-sm font-bold text-white truncate">
                {mode === 'space' && selectedSpace ? selectedSpace.title : userName}
              </div>
              <div className="text-xs font-mono text-amber-400 truncate">
                {mode === 'space' && selectedSpace
                  ? `Hosted by ${selectedSpace.hostName} · ${selectedSpace.currentBpm || 120} BPM`
                  : userHandle}
              </div>
            </div>
          </div>

          {/* Copyable Persistent URL */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              className="flex-1 px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#232833] text-[11px] font-mono text-slate-300 truncate focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="px-3 py-2 rounded-lg bg-[#1A202B] hover:bg-[#232A38] border border-[#2D3545] text-xs font-medium text-white flex items-center gap-1.5 shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          {/* Actions */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleDownloadQr}
              disabled={!qrDataUrl}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#181D27] hover:bg-[#222938] border border-[#2D3545] text-xs font-semibold text-white flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4 text-amber-400" />
              <span>Save QR PNG</span>
            </button>
            <button
              type="button"
              onClick={handleNativeShare}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-2"
            >
              <Share2 className="w-4 h-4" />
              <span>Share Link</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
