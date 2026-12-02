const CANONICAL_SHARED_APP_URL =
  'https://ais-pre-dqeil73zmlyqb6ao3bclrh-586655090019.europe-west2.run.app/';

function toSharedAiStudioUrl(rawUrl: string): string {
  if (!rawUrl) return CANONICAL_SHARED_APP_URL;
  try {
    const parsed = new URL(
      rawUrl,
      typeof window !== 'undefined' ? window.location.href : 'https://localhost/'
    );
    if (/^ais-dev-/i.test(parsed.hostname)) {
      parsed.hostname = parsed.hostname.replace(/^ais-dev-/i, 'ais-pre-');
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(/^(https?:\/\/)ais-dev-/i, '$1ais-pre-');
  }
}

export interface AndroidEnvironmentInfo {
  isAndroid: boolean;
  androidVersion: string | null;
  browserName: string;
  isChrome: boolean;
  isSamsungInternet: boolean;
  supportsWebApk: boolean;
  isStandalone: boolean;
  isInIframe: boolean;
}

export function detectAndroidEnvironment(): AndroidEnvironmentInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isAndroid: false,
      androidVersion: null,
      browserName: 'Unknown',
      isChrome: false,
      isSamsungInternet: false,
      supportsWebApk: false,
      isStandalone: false,
      isInIframe: false,
    };
  }

  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const versionMatch = ua.match(/Android\s+([0-9.]+)/i);
  const androidVersion = versionMatch ? versionMatch[1] : null;

  const isSamsungInternet = /SamsungBrowser/i.test(ua);
  const isChrome = /Chrome/i.test(ua) && !isSamsungInternet && !/Edg/i.test(ua);
  const isEdge = /EdgA/i.test(ua);
  const isFirefox = /Firefox/i.test(ua);

  let browserName = 'Android Browser';
  if (isSamsungInternet) browserName = 'Samsung Internet';
  else if (isChrome) browserName = 'Google Chrome';
  else if (isEdge) browserName = 'Microsoft Edge';
  else if (isFirefox) browserName = 'Firefox';

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;

  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }

  // WebAPK is supported natively on Android Chrome & Samsung Internet
  const supportsWebApk = isAndroid && (isChrome || isSamsungInternet);

  return {
    isAndroid,
    androidVersion,
    browserName,
    isChrome,
    isSamsungInternet,
    supportsWebApk,
    isStandalone,
    isInIframe,
  };
}

export function resolveAndroidCanonicalUrl(targetUrl?: string): string {
  const raw = (targetUrl || '').trim();
  const fallback = CANONICAL_SHARED_APP_URL;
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

/**
 * Builds an Android Chrome Intent URI.
 * Launching this intent opens Google Chrome directly on Android with browsable action,
 * escaping iframe sandboxes and immediately triggering Android's native WebAPK installer.
 */
export function buildAndroidChromeIntentUrl(canonicalUrl?: string): string {
  const url = resolveAndroidCanonicalUrl(canonicalUrl);
  try {
    const parsed = new URL(url);
    const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search ? parsed.search + '&' : '?'}autoinstall=1`;
    return `intent://${hostAndPath}#Intent;scheme=https;package=com.android.chrome;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end;`;
  } catch {
    return url;
  }
}

/**
 * Builds an Android Generic Intent URI that opens any default browser capable of WebAPK minting.
 */
export function buildAndroidGenericIntentUrl(canonicalUrl?: string): string {
  const url = resolveAndroidCanonicalUrl(canonicalUrl);
  try {
    const parsed = new URL(url);
    const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search ? parsed.search + '&' : '?'}autoinstall=1`;
    return `intent://${hostAndPath}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end;`;
  } catch {
    return url;
  }
}

export interface DevicePairSyncData {
  activeTab?: string;
  activeTrackTitle?: string;
  bpm?: number;
  isPlaying?: boolean;
  currentTime?: number;
  volume?: number;
  lyricsSnippet?: string;
  syncedAt?: number;
  syncSource?: 'host' | 'mobile';
  action?: string;
}

export interface AndroidPairSession {
  code: string;
  hostDevice: string;
  targetDevice: string;
  status: 'waiting' | 'connected' | 'developer_unlocked' | 'installed';
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  connectedInfo?: {
    category: string;
    osName: string;
    browserName: string;
    viewport: string;
  } | null;
  sessionSync?: DevicePairSyncData | null;
}

/**
 * Builds a dynamic cross-device pairing and session synchronization URL.
 * Automatically bundles ?pair=SDxxxx and &sync=1 so scanning instantly binds the mobile device.
 */
export function buildAndroidPairingUrl(pairCode: string, appUrl?: string): string {
  const cleanBase = resolveAndroidCanonicalUrl(appUrl).split('?')[0].split('#')[0];
  const separator = cleanBase.includes('?') ? '&' : '?';
  return `${cleanBase}${separator}pair=${encodeURIComponent(pairCode)}&sync=1`;
}


export interface AndroidProjectFile {
  name: string;
  content: string;
}

/**
 * Generates all native Android Kotlin project files configured with Android SDK 35,
 * Kotlin 2.0.20, Android Jetpack, Audio Recording permissions, and Fullscreen Immersive Activity.
 */
export function generateAndroidKotlinProjectFiles(appUrl?: string): AndroidProjectFile[] {
  const canonicalAppUrl = resolveAndroidCanonicalUrl(appUrl);
  let parsedHost = 'ais-pre-dqeil73zmlyqb6ao3bclrh-586655090019.europe-west2.run.app';
  try {
    parsedHost = new URL(canonicalAppUrl).host;
  } catch {
    // keep default
  }

  const mainActivityKt = `package studio.sounddeck.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * SoundDeck Studio Native Android Activity (Kotlin + Android SDK 35).
 * Features:
 * - Zero browser link bar / standalone chromeless layout
 * - Immersive edge-to-edge UI
 * - Hardware Web Audio recording permissions (Audio DSP, Vocals, Samples)
 * - WakeLock prevention during live performance & DJ playback
 * - File chooser bridge for audio stems & wav export
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    private val requestAudioPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { isGranted ->
            if (isGranted) {
                // Audio recording permission granted for microphone input & sample slice
            }
        }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            filePathCallback?.onReceiveValue(uris)
            filePathCallback = null
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Keep screen active during music production & DJ mixing
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        // Edge-to-edge immersive presentation with zero browser link bar
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val insetsController = WindowInsetsControllerCompat(window, window.decorView)
        insetsController.isAppearanceLightStatusBars = false
        insetsController.isAppearanceLightNavigationBars = false

        webView = WebView(this).apply {
            id = View.generateViewId()
            overScrollMode = View.OVER_SCROLL_NEVER
            setBackgroundColor(0xFF0B0D10.toInt())
        }
        setContentView(webView)

        configureWebSettings(webView.settings)
        setupWebClients()
        requestAudioPermissions()

        val startUrl = intent?.dataString ?: APP_DEFAULT_URL
        webView.loadUrl(startUrl)

        // Handle native back-press navigation
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebSettings(settings: WebSettings) {
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = true
            allowContentAccess = true
            useWideViewPort = true
            loadWithOverviewMode = true
            cacheMode = WebSettings.LOAD_DEFAULT
            userAgentString = "\${settings.userAgentString} SoundDeckNativeKotlin/1.0"
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }
    }

    private fun setupWebClients() {
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url ?: return false
                val host = url.host?.lowercase() ?: ""
                if (host.contains("run.app") || host.contains("sounddeck") || host.contains("web.app") || host.contains("firebaseapp.com")) {
                    return false
                }
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                    true
                } catch (e: Exception) {
                    false
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                runOnUiThread {
                    request?.grant(request.resources)
                }
            }

            override fun onShowFileChooser(
                view: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                val intent = params?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                    type = "audio/*"
                }
                fileChooserLauncher.launch(intent)
                return true
            }
        }
    }

    private fun requestAudioPermissions() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            requestAudioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        const val APP_DEFAULT_URL = "${canonicalAppUrl}"
    }
}
`;

  const androidManifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="studio.sounddeck.app">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />

    <application
        android:allowBackup="true"
        android:hardwareAccelerated="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:roundIcon="@mipmap/ic_launcher"
        android:supportsRtl="true"
        android:theme="@style/Theme.SoundDeckStudio">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:configChanges="orientation|screenSize|screenLayout|keyboardHidden"
            android:launchMode="singleTask"
            android:windowSoftInputMode="adjustResize">

            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>

            <!-- Android App Links deep linking into SoundDeck Studio -->
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="${parsedHost}" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;

  const appBuildGradleKts = `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "studio.sounddeck.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "studio.sounddeck.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.browser:browser:1.8.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
}
`;

  const rootBuildGradleKts = `// Top-level build file where you can add configuration options common to all sub-projects/modules.
plugins {
    id("com.android.application") version "8.7.2" apply false
    id("org.jetbrains.kotlin.android") version "2.0.20" apply false
}
`;

  const settingsGradleKts = `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "SoundDeckStudio"
include(":app")
`;

  const stringsXml = `<resources>
    <string name="app_name">SoundDeck Studio</string>
</resources>
`;

  const colorsXml = `<resources>
    <color name="primary">#F59E0B</color>
    <color name="primary_dark">#B45309</color>
    <color name="accent">#10B981</color>
    <color name="background">#0B0D10</color>
    <color name="surface">#13161B</color>
</resources>
`;

  const themesXml = `<resources>
    <style name="Theme.SoundDeckStudio" parent="Theme.MaterialComponents.DayNight.NoActionBar">
        <item name="colorPrimary">@color/primary</item>
        <item name="colorPrimaryVariant">@color/primary_dark</item>
        <item name="colorOnPrimary">#000000</item>
        <item name="android:windowBackground">@color/background</item>
        <item name="android:statusBarColor">@color/background</item>
        <item name="android:navigationBarColor">@color/background</item>
    </style>
</resources>
`;

  const gradleWrapperProperties = `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`;

  const readmeMd = `# SoundDeck Studio Native Android App (Kotlin & Android SDK)

This is the native Android project for **SoundDeck Studio**, built with **Kotlin** and **Android SDK 35 (Android 15)**.

## Key Features
- **Zero Browser Link Bar**: Runs chromeless as a standalone Android application in its own task stack.
- **Hardware Audio Permissions**: Configured with \`RECORD_AUDIO\` and Web Audio DSP permission grants for beat recording, sampling, and live Kaoss effects.
- **Trusted Web Activity & WebView**: Integrates with Google Chrome's native WebAPK minting service and standalone Android WebView.
- **Screen WakeLock**: Prevents display sleep during DJ sets and multitrack playback.

## How to Build in Android Studio
1. Open **Android Studio** (Ladybug / Koala or newer).
2. Click **Open** and select this extracted directory.
3. Allow Gradle to sync.
4. Connect an Android phone via USB/WiFi or launch an Android Virtual Device (AVD).
5. Click **Run 'app'** (or execute \`./gradlew assembleDebug\` / \`./gradlew installDebug\`).

## Canonical Public App Link for Neighbours
\`${canonicalAppUrl}\`
`;

  return [
    { name: 'README.md', content: readmeMd },
    { name: 'settings.gradle.kts', content: settingsGradleKts },
    { name: 'build.gradle.kts', content: rootBuildGradleKts },
    { name: 'app/build.gradle.kts', content: appBuildGradleKts },
    { name: 'app/src/main/AndroidManifest.xml', content: androidManifestXml },
    { name: 'app/src/main/java/studio/sounddeck/app/MainActivity.kt', content: mainActivityKt },
    { name: 'app/src/main/res/values/strings.xml', content: stringsXml },
    { name: 'app/src/main/res/values/colors.xml', content: colorsXml },
    { name: 'app/src/main/res/values/themes.xml', content: themesXml },
    { name: 'gradle/wrapper/gradle-wrapper.properties', content: gradleWrapperProperties },
  ];
}

/**
 * Calculates standard CRC32 for zip local header checksums.
 */
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = (c >>> 8) ^ CRC32_TABLE[(c ^ buf[i]) & 0xff];
  }
  return (c ^ 0xffffffff) >>> 0;
}

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

/**
 * Pure client/server ZIP builder that writes standard PKZIP format with zero dependencies.
 */
export function buildZipFromFiles(files: AndroidProjectFile[]): Uint8Array {
  const encoder = new TextEncoder();
  const localHeaders: Uint8Array[] = [];
  const centralHeaders: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const data = encoder.encode(file.content);
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(data);
    const size = data.length;

    // Local Header (30 bytes + name length)
    const lh = new Uint8Array(30 + nameBytes.length);
    const dvLh = new DataView(lh.buffer);
    dvLh.setUint32(0, 0x04034b50, true); // Local file header signature
    dvLh.setUint16(4, 20, true); // Version needed to extract (2.0)
    dvLh.setUint16(6, 0, true); // General purpose bit flag
    dvLh.setUint16(8, 0, true); // Compression method (0 = stored)
    dvLh.setUint16(10, 0, true); // File last mod time
    dvLh.setUint16(12, 0, true); // File last mod date
    dvLh.setUint32(14, crc, true); // CRC-32
    dvLh.setUint32(18, size, true); // Compressed size
    dvLh.setUint32(22, size, true); // Uncompressed size
    dvLh.setUint16(26, nameBytes.length, true); // File name length
    dvLh.setUint16(28, 0, true); // Extra field length
    lh.set(nameBytes, 30);

    localHeaders.push(lh, data);

    // Central Directory Header (46 bytes + name length)
    const cd = new Uint8Array(46 + nameBytes.length);
    const dvCd = new DataView(cd.buffer);
    dvCd.setUint32(0, 0x02014b50, true); // Central directory file header signature
    dvCd.setUint16(4, 20, true); // Version made by
    dvCd.setUint16(6, 20, true); // Version needed to extract
    dvCd.setUint16(8, 0, true); // General purpose bit flag
    dvCd.setUint16(10, 0, true); // Compression method
    dvCd.setUint16(12, 0, true); // File last mod time
    dvCd.setUint16(14, 0, true); // File last mod date
    dvCd.setUint32(16, crc, true); // CRC-32
    dvCd.setUint32(20, size, true); // Compressed size
    dvCd.setUint32(24, size, true); // Uncompressed size
    dvCd.setUint16(28, nameBytes.length, true); // File name length
    dvCd.setUint16(30, 0, true); // Extra field length
    dvCd.setUint16(32, 0, true); // File comment length
    dvCd.setUint16(34, 0, true); // Disk number where file starts
    dvCd.setUint16(36, 0, true); // Internal file attributes
    dvCd.setUint32(38, 0, true); // External file attributes
    dvCd.setUint32(42, offset, true); // Relative offset of local file header
    cd.set(nameBytes, 46);

    centralHeaders.push(cd);
    offset += lh.length + data.length;
  }

  const centralDirOffset = offset;
  let centralDirSize = 0;
  for (const cd of centralHeaders) centralDirSize += cd.length;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const dvEocd = new DataView(eocd.buffer);
  dvEocd.setUint32(0, 0x06054b50, true); // End of central dir signature
  dvEocd.setUint16(4, 0, true); // Number of this disk
  dvEocd.setUint16(6, 0, true); // Disk where central directory starts
  dvEocd.setUint16(8, files.length, true); // Total entries on this disk
  dvEocd.setUint16(10, files.length, true); // Total entries
  dvEocd.setUint32(12, centralDirSize, true); // Size of central directory
  dvEocd.setUint32(16, centralDirOffset, true); // Offset of start of central directory
  dvEocd.setUint16(20, 0, true); // ZIP file comment length

  const allParts = [...localHeaders, ...centralHeaders, eocd];
  let totalLength = 0;
  for (const p of allParts) totalLength += p.length;

  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const p of allParts) {
    result.set(p, pos);
    pos += p.length;
  }

  return result;
}

export function generateAndroidProjectZipBlob(appUrl?: string): Blob {
  const files = generateAndroidKotlinProjectFiles(appUrl);
  const bytes = buildZipFromFiles(files);
  return new Blob([bytes as unknown as BlobPart], { type: 'application/zip' });
}

export async function triggerAndroidProjectDownload(appUrl?: string): Promise<string> {
  const fileName = 'SoundDeck-Studio-Android-Kotlin-Project.zip';

  // Try server endpoint first
  try {
    const cleanUrl = resolveAndroidCanonicalUrl(appUrl);
    const res = await fetch(
      `/api/app/download-android-project?url=${encodeURIComponent(cleanUrl)}`
    );
    if (res.ok && res.headers.get('content-type')?.includes('application/zip')) {
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
      return fileName;
    }
  } catch {
    // Fall back to client generation
  }

  const clientBlob = generateAndroidProjectZipBlob(appUrl);
  const blobUrl = URL.createObjectURL(clientBlob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(blobUrl);
  return fileName;
}
