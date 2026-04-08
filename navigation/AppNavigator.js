import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import LockScreen from '../screens/LockScreen';
import ClientDashboard from '../screens/ClientDashboard';
import AdminDashboard from '../screens/AdminDashboard';

const Stack = createStackNavigator();

export default function AppNavigator() {
    return (
        <Stack.Navigator screenOptions={{ headerShown: false, animationEnabled: false }}>
            <Stack.Screen name="Lock" component={LockScreen} />
            <Stack.Screen name="ClientHome" component={ClientDashboard} />
            <Stack.Screen name="AdminHome" component={AdminDashboard} />
        </Stack.Navigator>
    );
}