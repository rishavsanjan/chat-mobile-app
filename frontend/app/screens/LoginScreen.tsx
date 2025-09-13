import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert } from 'react-native';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/navigation';

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>;


const LoginScreen: React.FC<Props> = ({ navigation }) => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');

    const handleLogin = async () => {
        if (!email || !password) {
            Alert.alert('Error', 'Please enter both email and password');
            return;
        }

        try {
            const response = await axios.post('http://172.20.10.2:3000/login', { email, password });

            if (response.data.error) {
                Alert.alert('Login Error', response.data.error);
                return;
            }
            console.log(response.data)
            await AsyncStorage.setItem('chatapptoken', response.data.token);
            navigation.navigate('Main')
            Alert.alert('Success', 'Logged in!');
        } catch (error) {
            console.log(error);
            Alert.alert('Error', 'Something went wrong. Try again.');
        }
    };

    return (
        <View className="flex-1 justify-center items-center bg-gray-50 px-6">
            <Text className="text-2xl font-bold mb-6">Login</Text>

            <TextInput
                className="w-full bg-white p-4 rounded-lg mb-4 border border-gray-300"
                placeholder="Email"
                keyboardType="email-address"
                value={email}
                onChangeText={setEmail}
            />

            <TextInput
                className="w-full bg-white p-4 rounded-lg mb-4 border border-gray-300"
                placeholder="Password"
                secureTextEntry
                value={password}
                onChangeText={setPassword}
            />

            <TouchableOpacity
                className="w-full bg-blue-600 p-4 rounded-lg"
                onPress={handleLogin}
            >
                <Text className="text-white text-center font-semibold">Login</Text>
            </TouchableOpacity>
        </View>
    );
};

export default LoginScreen;
