import React from 'react';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { usePushNotifications } from '../../hooks/usePushNotifications';
import { useSyncParticipantLanguage } from '../../hooks/useSyncParticipantLanguage';
import { useTenantTheme } from '../../constants/ThemeContext';
import { DarkLiquidGlassDock } from '../../components/DarkLiquidGlassDock';

export default function AppLayout() {
  usePushNotifications();
  useSyncParticipantLanguage();
  const { t } = useTranslation();
  const { colors } = useTenantTheme();

  return (
    <Tabs
      tabBar={(props) => <DarkLiquidGlassDock {...props} />}
      screenOptions={{
        headerShown: false,
        // animate-expo Hard Rule: Tab switches never slide (peers, not hierarchy)
        animation: 'none',
        sceneStyle: { backgroundColor: colors.canvas },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('dashboard.tab_surveys'),
        }}
      />
      <Tabs.Screen
        name="chat"
        options={{
          title: t('dashboard.tab_chat'),
        }}
      />
      <Tabs.Screen
        name="report"
        options={{
          title: t('dashboard.tab_report'),
        }}
      />
      <Tabs.Screen
        name="survey/[id]"
        options={{
          href: null,
        }}
      />
    </Tabs>
  );
}
