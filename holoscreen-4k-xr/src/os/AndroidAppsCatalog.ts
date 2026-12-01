export interface AndroidAppDefinition {
  id: string;
  name: string;
  arabicName: string;
  packageName: string;
  category: 'Media' | 'Search' | 'Social' | 'Productivity' | 'System';
  primaryColor: string;
  secondaryColor: string;
  glyph: string;
  webUrl: string;
  androidIntentUrl: string;
  embedUrl?: string;
  description: string;
}

export const ANDROID_APPS: readonly AndroidAppDefinition[] = [
  {
    id: 'youtube',
    name: 'YouTube',
    arabicName: 'يوتيوب',
    packageName: 'com.google.android.youtube',
    category: 'Media',
    primaryColor: '#ef4444',
    secondaryColor: '#991b1b',
    glyph: '▶',
    webUrl: 'https://www.youtube.com',
    androidIntentUrl:
      'intent://www.youtube.com/#Intent;scheme=https;package=com.google.android.youtube;end',
    embedUrl:
      'https://www.youtube-nocookie.com/embed/LXb3EKWsInQ?autoplay=1&rel=0&playsinline=1',
    description: '4K HDR Spatial Video & Music Streaming',
  },
  {
    id: 'google',
    name: 'Google',
    arabicName: 'جوجل',
    packageName: 'com.google.android.googlequicksearchbox',
    category: 'Search',
    primaryColor: '#3b82f6',
    secondaryColor: '#1d4ed8',
    glyph: 'G',
    webUrl: 'https://www.google.com',
    androidIntentUrl:
      'intent://www.google.com/#Intent;scheme=https;package=com.google.android.googlequicksearchbox;end',
    description: 'Live Web Search & Spatial Reader',
  },
  {
    id: 'facebook',
    name: 'Facebook',
    arabicName: 'فيسبوك',
    packageName: 'com.facebook.katana',
    category: 'Social',
    primaryColor: '#2563eb',
    secondaryColor: '#1e3a8a',
    glyph: 'f',
    webUrl: 'https://www.facebook.com',
    androidIntentUrl:
      'intent://facewebmodal/f?href=https://m.facebook.com#Intent;scheme=fb;package=com.facebook.katana;end',
    description: 'Feeds, Reels, Messenger & Marketplace',
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    arabicName: 'واتساب',
    packageName: 'com.whatsapp',
    category: 'Social',
    primaryColor: '#22c55e',
    secondaryColor: '#15803d',
    glyph: '💬',
    webUrl: 'https://web.whatsapp.com',
    androidIntentUrl:
      'intent://send/#Intent;scheme=whatsapp;package=com.whatsapp;end',
    description: 'Encrypted Voice, Video & Spatial Chats',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    arabicName: 'إنستجرام',
    packageName: 'com.instagram.android',
    category: 'Social',
    primaryColor: '#ec4899',
    secondaryColor: '#9d174d',
    glyph: '◎',
    webUrl: 'https://www.instagram.com',
    androidIntentUrl:
      'intent://instagram.com/#Intent;scheme=https;package=com.instagram.android;end',
    description: 'Stories, Reels & High-Res Photos',
  },
  {
    id: 'maps',
    name: 'Maps',
    arabicName: 'خرائط جوجل',
    packageName: 'com.google.android.apps.maps',
    category: 'Productivity',
    primaryColor: '#10b981',
    secondaryColor: '#047857',
    glyph: '⌖',
    webUrl: 'https://maps.google.com',
    androidIntentUrl:
      'intent://maps.google.com/#Intent;scheme=https;package=com.google.android.apps.maps;end',
    embedUrl:
      'https://maps.google.com/maps?q=Cairo&t=&z=12&ie=UTF8&iwloc=&output=embed',
    description: 'Live Navigation, Traffic & Street View',
  },
  {
    id: 'chrome',
    name: 'Chrome',
    arabicName: 'كروم',
    packageName: 'com.android.chrome',
    category: 'Search',
    primaryColor: '#0ea5e9',
    secondaryColor: '#0369a1',
    glyph: '◉',
    webUrl: 'https://www.google.com/chrome/',
    androidIntentUrl:
      'intent://www.google.com/#Intent;scheme=https;package=com.android.chrome;end',
    description: 'Multi-Tab Spatial Web Browser',
  },
  {
    id: 'gmail',
    name: 'Gmail',
    arabicName: 'جيميل',
    packageName: 'com.google.android.gm',
    category: 'Productivity',
    primaryColor: '#f43f5e',
    secondaryColor: '#be123c',
    glyph: '✉',
    webUrl: 'https://mail.google.com',
    androidIntentUrl:
      'intent://mail.google.com/#Intent;scheme=https;package=com.google.android.gm;end',
    description: 'Email Inbox & Workspace Alerts',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    arabicName: 'سبوتيفاي',
    packageName: 'com.spotify.music',
    category: 'Media',
    primaryColor: '#16a34a',
    secondaryColor: '#14532d',
    glyph: '♫',
    webUrl: 'https://open.spotify.com',
    androidIntentUrl:
      'intent://open.spotify.com/#Intent;scheme=https;package=com.spotify.music;end',
    embedUrl:
      'https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M?utm_source=generator&theme=0',
    description: 'Spatial Audio & Lossless Playlists',
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    arabicName: 'تيك توك',
    packageName: 'com.zhiliaoapp.musically',
    category: 'Media',
    primaryColor: '#06b6d4',
    secondaryColor: '#1e293b',
    glyph: '♪',
    webUrl: 'https://www.tiktok.com',
    androidIntentUrl:
      'intent://www.tiktok.com/#Intent;scheme=https;package=com.zhiliaoapp.musically;end',
    description: 'Short Vertical Video Feed on 4K Canvas',
  },
  {
    id: 'playstore',
    name: 'Play Store',
    arabicName: 'متجر بلاي',
    packageName: 'com.android.vending',
    category: 'System',
    primaryColor: '#14b8a6',
    secondaryColor: '#0f766e',
    glyph: '▷',
    webUrl: 'https://play.google.com/store',
    androidIntentUrl:
      'intent://play.google.com/store#Intent;scheme=https;package=com.android.vending;end',
    description: 'Android Apps, Games & XR Packages',
  },
  {
    id: 'paint',
    name: '4K Touch Paint',
    arabicName: 'الرسم 4K',
    packageName: 'com.holoscreen.paint4k',
    category: 'Productivity',
    primaryColor: '#a855f7',
    secondaryColor: '#6b21a8',
    glyph: '✎',
    webUrl: '#paint',
    androidIntentUrl: '#paint',
    description: 'Native 3840×2160 Optical Hand Canvas',
  },
];
