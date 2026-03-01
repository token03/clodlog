import { Tabs } from 'expo-router';
import { BookOpen, Camera, MoreHorizontal, Search } from '@tamagui/lucide-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Platform, Pressable } from 'react-native';

export default function TabLayout() {
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarShowLabel: false,
        
        tabBarButton: (props) => {
          const { ref: _ref, key: _key, disabled, style, children, ...rest } = props;

          return (
            <Pressable
              {...rest}
              disabled={disabled ?? undefined}
              style={({ pressed }) => [
                style,
                {
                  flex: 1,
                  justifyContent: 'center',
                  alignItems: 'center',
                  borderRadius: 32,
                  backgroundColor: pressed ? 'rgba(0, 0, 0, 0.08)' : 'transparent',
                  transform: [{ scale: pressed ? 0.95 : 1 }],
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              {children}
            </Pressable>
          );
        },

        tabBarStyle: {
          position: 'absolute',
          bottom: Math.max(insets.bottom, 20),
          left: 20,
          right: 20,
          height: 64,
          borderRadius: 32,
          backgroundColor: '#fff',
          borderTopWidth: 0,
          paddingBottom: 0, 
          marginHorizontal: 20,
          
          ...Platform.select({
            ios: {
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.1,
              shadowRadius: 12,
            },
            android: {
              elevation: 8,
            },
          }),
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Index',
          tabBarIcon: ({ size }) => <BookOpen color={"$accent1"} size={size} />,
        }}
      />
      <Tabs.Screen
        name="browse"
        options={{
          title: 'Browse',
          tabBarIcon: ({ size }) => <Search color={"$accent1"} size={size} />,
        }}
      />
      <Tabs.Screen
        name="scan"
        options={{
          title: 'Scan',
          tabBarIcon: ({ size }) => <Camera color={"$accent1"} size={size} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'Settings',
          tabBarIcon: ({ size }) => <MoreHorizontal color={"$accent1"} size={size} />,
        }}
      />
    </Tabs>
  );
}