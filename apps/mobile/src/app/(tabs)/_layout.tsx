import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router/js-tabs';
import { SearchOverlay } from '../../components/search/SearchOverlay';
import { TabBar, TAB_SCREENS } from '../../components/tab/TabBar';

export default function TabLayout() {
  const [searchOpen, setSearchOpen] = useState(false);

  return (
    <View style={styles.root}>
      <Tabs
        tabBar={(props) => <TabBar {...props} onOpenSearch={() => setSearchOpen(true)} />}
        screenOptions={{
          headerShown: false,
          tabBarShowLabel: false,
        }}
      >
        {TAB_SCREENS.map(({ name, title, Icon }) => (
          <Tabs.Screen
            key={name}
            name={name}
            options={{
              title,
              tabBarIcon: ({ color, size }) => (
                <Icon color={typeof color === 'string' ? color : undefined} size={size} />
              ),
            }}
          />
        ))}
      </Tabs>

      <SearchOverlay visible={searchOpen} onClose={() => setSearchOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
