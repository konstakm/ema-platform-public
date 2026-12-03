import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';
import { BRAND } from '../constants/brand';

const GLOBAL_WEB_CSS = `
@font-face {
  font-family: 'Red Hat Display';
  font-style: normal;
  font-display: swap;
  font-weight: 300 900;
  src: url('/fonts/red-hat-display-latin-ext-wght-normal.woff2') format('woff2');
  unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF;
}
@font-face {
  font-family: 'Red Hat Display';
  font-style: normal;
  font-display: swap;
  font-weight: 300 900;
  src: url('/fonts/red-hat-display-latin-wght-normal.woff2') format('woff2');
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}
@font-face {
  font-family: 'Red Hat Text';
  font-style: normal;
  font-display: swap;
  font-weight: 300 700;
  src: url('/fonts/red-hat-text-latin-ext-wght-normal.woff2') format('woff2');
  unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF;
}
@font-face {
  font-family: 'Red Hat Text';
  font-style: normal;
  font-display: swap;
  font-weight: 300 700;
  src: url('/fonts/red-hat-text-latin-wght-normal.woff2') format('woff2');
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}
@font-face {
  font-family: 'Red Hat Mono';
  font-style: normal;
  font-display: swap;
  font-weight: 300 700;
  src: url('/fonts/red-hat-mono-latin-ext-wght-normal.woff2') format('woff2');
  unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF;
}
@font-face {
  font-family: 'Red Hat Mono';
  font-style: normal;
  font-display: swap;
  font-weight: 300 700;
  src: url('/fonts/red-hat-mono-latin-wght-normal.woff2') format('woff2');
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}

html, body {
  margin: 0;
  padding: 0;
  min-height: 100dvh;
  background-color: ${BRAND.colors.frame};
  font-family: ${BRAND.fonts.body};
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  -webkit-tap-highlight-color: transparent;
  -webkit-text-size-adjust: 100%;
  overscroll-behavior: none;
}

@media (prefers-color-scheme: dark) {
  html:not([data-theme="light"]), html:not([data-theme="light"]) body {
    background-color: ${BRAND.darkColors.frame};
  }
}

button, a, label, [role="button"], [role="tab"] {
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

input, textarea, select {
  font-size: 16px;
}

.ema-top-scroll-fade {
  -webkit-backdrop-filter: blur(10px) saturate(140%);
  backdrop-filter: blur(10px) saturate(140%);
  -webkit-mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 1) 56%, rgba(0, 0, 0, 0) 100%);
  mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 1) 56%, rgba(0, 0, 0, 0) 100%);
}

.ema-vas-slider {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 36px;
  background: transparent;
  cursor: pointer;
  touch-action: pan-y;
  margin: 0;
}
.ema-vas-slider:focus {
  outline: none;
}
.ema-vas-slider::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 999px;
  background: var(--ema-track-bg);
}
.ema-vas-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 26px;
  height: 26px;
  border-radius: 999px;
  background: var(--ema-thumb-bg);
  border: 2.5px solid var(--ema-thumb-border);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22);
  margin-top: -10px;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease;
}
.ema-vas-slider:active::-webkit-slider-thumb {
  transform: scale(1.12);
}
.ema-vas-slider::-moz-range-track {
  height: 6px;
  border-radius: 999px;
  background: var(--ema-track-bg);
}
.ema-vas-slider::-moz-range-thumb {
  width: 24px;
  height: 24px;
  border-radius: 999px;
  background: var(--ema-thumb-bg);
  border: 2.5px solid var(--ema-thumb-border);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22);
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1);
}
.ema-vas-slider:active::-moz-range-thumb {
  transform: scale(1.12);
}

@media (prefers-reduced-motion: reduce) {
  .ema-vas-slider::-webkit-slider-thumb,
  .ema-vas-slider::-moz-range-thumb {
    transition: none;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .ema-dark-dock,
  .ema-checkin-chrome,
  .ema-top-scroll-fade {
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
  }
}

@media (prefers-contrast: more) {
  .ema-dark-dock {
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
  }
}
`;

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="fi">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover, interactive-widget=resizes-content"
        />
        <meta name="color-scheme" content="light dark" />

        {/* Preload critical self-hosted variable fonts for zero FOUT / zero CLS */}
        <link
          rel="preload"
          href="/fonts/red-hat-display-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/red-hat-text-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/red-hat-mono-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />

        {/* PWA Meta Tags */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="EMA Surveys" />
        <meta name="theme-color" id="meta-theme-color" content={BRAND.colors.canvas} />
        <meta
          name="theme-color"
          media="(prefers-color-scheme: light)"
          content={BRAND.colors.canvas}
        />
        <meta
          name="theme-color"
          media="(prefers-color-scheme: dark)"
          content={BRAND.darkColors.canvas}
        />
        <meta name="mobile-web-app-capable" content="yes" />

        {/* PWA Manifest & Touch Icon */}
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/icon-192.png" />

        <ScrollViewStyleReset />
        <style id="ema-redhat-fonts" dangerouslySetInnerHTML={{ __html: GLOBAL_WEB_CSS }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
