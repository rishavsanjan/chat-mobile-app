import React, { useEffect, useState } from 'react'
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Search, EllipsisVertical } from 'lucide-react-native';

import type { RootStackParamList } from '../navigation/navigation';
import { View, Text, ListRenderItem, FlatList, Image, TouchableOpacity } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import LoginScreen from './LoginScreen';

type Props = NativeStackScreenProps<RootStackParamList, 'Main'>;

interface ChatList {
    chatId: string,
    lastMessage: LastMessage,
    otherUser: User
}

interface User {
    id:string,
    name: string,
    profilePicture: string
}

interface LastMessage {
    content: string,
    status: string
}

const HomePage: React.FC<Props> = ({ navigation }) => {
    const [chats, setChats] = useState<ChatList[]>();
    const [isLogin, setIsLogin] = useState(false);
    const getChats = async () => {
        const token = await AsyncStorage.getItem('chatapptoken');
        if (!token) {
            return;
        }
        console.log(token)
        console.log(token)
        const response = await axios({
            url: 'http://172.20.10.2:3000/chats',
            method: 'get',
            headers: {
                'Authorization': 'Bearer ' + token
            }
        })
        setChats(response.data.formatted)
        if (response.status === 200) {
            setIsLogin(true);
        }
        console.log(response.data)
    }

    useEffect(() => {
        getChats()
    }, []);

    if (!isLogin) {
        //@ts-ignore
        return <LoginScreen navigation={navigation} />
    }

    const renderChatist: ListRenderItem<ChatList> = ({ item, index }) => {
        return (
            <TouchableOpacity onPress={() => {navigation.navigate('ChatSelected', {otherUserId:item.otherUser.id})}}>
                <View className='flex flex-row  p-4 gap-2'>
                    <Image style={{ width: 50, height: 50 }} className='rounded-full' source={{ uri: `${item?.otherUser?.profilePicture || 'https://img.icons8.com/?size=100&id=fUUEbUbXhzOA&format=png&color=000000'}` }} />
                    <View className='border-b border-gray-400 w-full'>
                        <Text className='text-black'>{item.otherUser.name}</Text>
                        <Text>{item?.lastMessage?.content || 'Start Conversation!'}</Text>
                    </View>
                </View>

            </TouchableOpacity>

        )
    }

    return (
        <View className='flex flex-col '>
            <View className='flex flex-row justify-between bg-[#075E55] p-4'>
                <Text className='text-white text-xl font-medium'>ChatApp</Text>
                <View className='flex flex-row gap-4' >
                    <Search size={24} color="white" />
                    <EllipsisVertical size={24} color="white" />
                </View>

            </View>
            <View>
                <FlatList data={chats} renderItem={renderChatist} keyExtractor={(item) => item.chatId} />
            </View>

        </View>
    )
}

export default HomePage