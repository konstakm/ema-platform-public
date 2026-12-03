import { ExpoConfig, ConfigContext } from 'expo/config';

/**
 * Dynamic Expo configuration supporting both:
 * 1. Flagship multi-tenant app (Apple 4.3(a) compliant dynamic branding by study code)
 * 2. Enterprise white-label builds (Apple 4.2.6 compliant build for university developer accounts)
 *
 * Enterprise override example:
 *   TENANT_SLUG=helsinki-ema APP_NAME="Helsinki EMA" BUNDLE_ID=fi.helsinki.ema npx expo prebuild
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const tenantSlug = process.env.TENANT_SLUG || 'ema-hub';
  const appName = process.env.APP_NAME || process.env.EXPO_PUBLIC_BRAND_NAME || 'EMA Hub';
  const bundleId = process.env.BUNDLE_ID || 'org.emahub.participant';

  return {
    ...config,
    name: appName,
    slug: tenantSlug,
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/images/icon.png',
    scheme: tenantSlug.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'emahub',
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
        backgroundColor: '#E6F4FE',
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
          backgroundColor: '#EEF1EA',
          dark: {
            backgroundColor: '#121611',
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
