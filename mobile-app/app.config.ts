import { ExpoConfig, ConfigContext } from 'expo/config';

/**
 * Expo configuration. The participant app ships as a web app (PWA); the
 * native settings are here for later store builds. Name, slug and bundle id
 * can be set per installation:
 *   APP_NAME="My Study" TENANT_SLUG=my-study BUNDLE_ID=org.example.mystudy npx expo prebuild
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const tenantSlug = process.env.TENANT_SLUG || 'ema-survey-studio';
  const appName = process.env.APP_NAME || process.env.EXPO_PUBLIC_BRAND_NAME || 'EMA Survey Studio';
  const bundleId = process.env.BUNDLE_ID || 'org.example.emasurveystudio';

  return {
    ...config,
    name: appName,
    slug: tenantSlug,
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/images/icon.png',
    scheme: tenantSlug.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'emasurveystudio',
    userInterfaceStyle: 'automatic',
    newArchEnabled: true,
    ios: {
      supportsTablet: true,
      bundleIdentifier: bundleId,
      infoPlist: {
        CADisableMinimumFrameDurationOnPhone: true,
      },
    },
    android: {
      package: bundleId,
      adaptiveIcon: {
        backgroundColor: '#FFFFFF',
        foregroundImage: './assets/images/android-icon-foreground.png',
        backgroundImage: './assets/images/android-icon-background.png',
        monochromeImage: './assets/images/android-icon-monochrome.png',
      },
      edgeToEdgeEnabled: true,
      predictiveBackGestureEnabled: false,
    },
    web: {
      output: 'static',
      favicon: './assets/images/favicon.png',
    },
    plugins: [
      'expo-router',
      'expo-notifications',
      [
        'expo-splash-screen',
        {
          image: './assets/images/splash-icon.png',
          imageWidth: 200,
          resizeMode: 'contain',
          backgroundColor: '#F5F3F1',
          dark: {
            backgroundColor: '#0C0C0D',
          },
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
    extra: {
      router: {},
      tenantSlug,
    },
  };
};
