import { Tabs } from 'expo-router/js-tabs';
import { CardSelectionProvider } from '../../components/selection/CardSelection';
import { TabBar, TAB_SCREENS } from '../../components/tab/TabBar';
import { TabBarVisibilityProvider } from '../../ui/TabBarVisibilityContext';

export default function TabLayout() {
  return (
    <TabBarVisibilityProvider>
      <CardSelectionProvider>
        <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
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
      </CardSelectionProvider>
    </TabBarVisibilityProvider>
  );
}
