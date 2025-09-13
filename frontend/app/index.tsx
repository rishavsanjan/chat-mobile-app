import { Text, View } from "react-native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { SafeAreaView } from 'react-native-safe-area-context';

import "./global.css";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { RootStackParamList } from "./navigation/navigation";
import HomePage from "./screens/home-page";
import LoginScreen from "./screens/LoginScreen";
import ChatSelected from "./screens/ChatSelected";

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator();

export default function Index() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#1F183E' }}>
      <Stack.Navigator initialRouteName="Main" screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Main" component={HomePage} />
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="ChatSelected" component={ChatSelected} />
      </Stack.Navigator>
    </SafeAreaView>
  );
}
