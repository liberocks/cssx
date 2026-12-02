import { create, props } from '@cssxio/react-native';
import { StatusBar } from 'expo-status-bar';
import React, { useState } from 'react';
import { SafeAreaView, Text, TouchableOpacity, View } from 'react-native';

import { nativeButtonStyles } from './design-system/native';
import { selectButtonStyles } from './design-system/recipe';

const styles = create({
  screen: 'flex-1 items-center justify-center bg-gray-900 p-6',
  card: 'w-full max-w-md gap-4 rounded-xl bg-white p-6',
  badge: 'rounded-full bg-blue-100 px-3 py-2',
  badgeText: 'text-center font-semibold text-blue-700',
  title: 'text-2xl font-semibold text-gray-900',
  buttonLabelPrimary: 'font-semibold text-white',
  buttonLabelSecondary: 'font-semibold text-slate-900',
});
export default function App(): React.JSX.Element {
  const [count, setCount] = useState(0);
  const selectedButtonStyles = selectButtonStyles({
    intent: count % 2 === 0 ? 'primary' : 'secondary',
    size: count > 4 ? 'small' : 'medium',
  });
  return (
    <SafeAreaView {...props(styles.screen)}>
      <StatusBar style="light" />
      <View {...props(styles.card)}>
        <View {...props(styles.badge)}>
          <Text {...props(styles.badgeText)}>Expo SDK 58</Text>
        </View>
        <Text {...props(styles.title)}>CSSX on Expo</Text>
        <TouchableOpacity
          {...props(...selectedButtonStyles.map((name) => nativeButtonStyles[name]))}
          onPress={() => setCount((value) => value + 1)}
        >
          <Text {...props(count % 2 === 0 ? styles.buttonLabelPrimary : styles.buttonLabelSecondary)}>
            count is {count}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
