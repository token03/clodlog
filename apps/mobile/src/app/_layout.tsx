import { useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { getHoloRuntimeEffect } from '../components/card/holoShader';
import { queryClient } from '../services/client';
import { SheetHost } from '../ui/SheetHost';
import { colors } from '../ui/theme';

const ClodlogTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.bg,
    text: colors.text,
    primary: colors.text,
    border: colors.hairline,
  },
};

export default function RootLayout() {
  useEffect(() => {
    const timer = setTimeout(() => {
      getHoloRuntimeEffect();
    }, 350);
    return () => clearTimeout(timer);
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider value={ClodlogTheme}>
          <StatusBar style="light" />
          <SheetHost>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.bg },
                animation: 'fade',
                animationDuration: 190,
                gestureEnabled: true,
              }}
            >
              <Stack.Screen name="(tabs)" options={{ animation: 'none' }} />
              <Stack.Screen
                name="card/[id]"
                options={{
                  animation: 'fade',
                  animationDuration: 160,
                }}
              />
              <Stack.Screen name="search" options={{ animation: 'fade', animationDuration: 160 }} />
              <Stack.Screen
                name="card/search"
                options={{ animation: 'fade', animationDuration: 200 }}
              />
              <Stack.Screen
                name="card/scan"
                options={{
                  animation: 'fade',
                  animationDuration: 160,
                }}
              />
            </Stack>
          </SheetHost>
        </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
