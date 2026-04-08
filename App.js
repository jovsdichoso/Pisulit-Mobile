import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { useFonts } from 'expo-font';
import AppNavigator from './navigation/AppNavigator';

export default function App() {
  const [fontsLoaded] = useFonts({
    'Poppins-Regular': require('./assets/fonts/fonts/Poppins-Regular.ttf'),
    'Poppins-Bold': require('./assets/fonts/fonts/Poppins-Bold.ttf'),
    'Poppins-Medium': require('./assets/fonts/fonts/Poppins-Medium.ttf'),
    'Poppins-Black': require('./assets/fonts/fonts/Poppins-Black.ttf'),
  });

  if (!fontsLoaded) return null;

  return (
    <NavigationContainer>
      <AppNavigator />
    </NavigationContainer>
  );
}