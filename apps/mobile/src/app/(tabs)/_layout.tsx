import { Tabs } from 'expo-router';
import { TabBar, TAB_SCREENS } from '../../components/tab/TabBar';
import { TabBarProvider } from '../../contexts/TabBarContext';

export default function TabLayout() {
  return (
    <TabBarProvider>
      <Tabs
        tabBar={(props) => <TabBar {...props} />}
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
              tabBarIcon: ({ color, size }) => <Icon color={color} size={size} />,
            }}
          />
        ))}
      </Tabs>
    </TabBarProvider>
  );
}