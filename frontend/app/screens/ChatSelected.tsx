import React, { useEffect, useRef, useState } from 'react';
import { RootStackParamList } from '../navigation/navigation';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import io from "socket.io-client";

import { View, Text, ListRenderItem, FlatList, Image, TouchableOpacity, SafeAreaView, KeyboardAvoidingView, Platform, TextInput } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

type Props = NativeStackScreenProps<RootStackParamList, 'ChatSelected'>;

// Move socket initialization outside component to prevent reconnections
const socket = io("http://172.20.10.2:3000", {
    transports: ["websocket"],
    autoConnect: false, // Don't auto connect, we'll connect manually
});

interface ChatSelectedProps {
    chatId: string
}

interface User {
    id: string,
    name: string,
    profilePicture: string
}

interface Messages {
    id: string,
    createdAt: string,
    content: string,
    self: boolean,
    senderId: string
    status: 'Sent' | 'Delivered' | 'Seen'
}

const ChatSelected: React.FC<Props> = ({ navigation, route }) => {
    const flatListRef = useRef<FlatList>(null);

    const { otherUserId } = route.params;
    const [msg, setMsg] = useState('');
    const [currentUserId, setCurrentUserId] = useState('');
    const [chatId, setChatId] = useState('');
    const [user, setUser] = useState<User | null>(null);
    const [messages, setMessages] = useState<Messages[]>([]);
    const [onlineStatus, setOnlineStatus] = useState(false);
    const [typingStatus, setTypingStatus] = useState(false);
    const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    const getChatData = async () => {
        try {
            const token = await AsyncStorage.getItem('chatapptoken');
            const response = await axios({
                url: `http://172.20.10.2:3000/chats/${otherUserId}`,
                method: 'get',
                headers: {
                    'Authorization': 'Bearer ' + token
                }
            });
            console.log('Chat data response:', response.data);

            setCurrentUserId(response.data.currentUserId);
            setChatId(response.data.chatId);
            setUser(response.data.user);
            setMessages(response.data.filteredMsgs || []); // Handle undefined case
        } catch (error) {
            console.error('Error fetching chat data:', error);
        }
    }

    // Initialize socket connection
    useEffect(() => {
        const handleConnect = () => {
            console.log('Connected to server with socket ID:', socket.id);
        };

        const handleDisconnect = () => {
            console.log('Disconnected from server');
        };

        const handleConnectError = (error: any) => {
            console.error('Socket connection error:', error);
        };

        // Connect socket if not already connected
        if (!socket.connected) {
            socket.connect();
        }

        socket.on('connect', handleConnect);
        socket.on('disconnect', handleDisconnect);
        socket.on('connect_error', handleConnectError);

        return () => {
            socket.off('connect', handleConnect);
            socket.off('disconnect', handleDisconnect);
            socket.off('connect_error', handleConnectError);
        };
    }, []);

    // Join user room when currentUserId is available
    useEffect(() => {
        if (currentUserId && socket.connected) {
            console.log('Joining user room:', currentUserId);
            socket.emit('join', currentUserId);
        }
    }, [currentUserId, socket.connected]);

    // Get chat data on mount
    useEffect(() => {
        getChatData();
    }, [otherUserId]);

    // Set up chat-specific socket listeners
    useEffect(() => {
        if (!chatId || !currentUserId) return;

        console.log('Setting up chat listeners for chatId:', chatId);
        
        // Join the chat room
        socket.emit('join_chat', chatId);

        const handleReceiveMsg = (content: any) => {
            console.log('Received message:', content);
            setMessages(prev => {
                // Check if message already exists to prevent duplicates
                const exists = prev.find(msg => msg.id === content.id);
                if (exists) return prev;
                
                return [...prev, {
                    id: content.id,
                    createdAt: content.createdAt,
                    content: content.content,
                    senderId: content.senderId,
                    status: content.status,
                    self: content.senderId === currentUserId
                }];
            });
            
            // Mark as read if message is from other user
            if (content.senderId === otherUserId) {
                socket.emit('is_read', content.id);
            }
        };

        const handleUpdateMessageToSeen = (content: any) => {
            console.log('Updating message to seen:', content);
            setMessages(prev =>
                prev.map((msg) => {
                    if (msg.id === content.id) {
                        return {
                            ...msg,
                            status: 'Seen'
                        }
                    }
                    return msg;
                })
            )
        }

        const handleStatusUpdate = ({ messageId, status }: { messageId: string, status: string }) => {
            console.log('Status update:', messageId, status);
            setMessages(prev =>
                prev.map(msg =>
                    msg.id === messageId ? { ...msg, status: status as 'Sent' | 'Delivered' | 'Seen' } : msg
                )
            );
        };

        const handleUserOnline = ({ userId }: { userId: string }) => {
            if (userId === otherUserId) {
                setOnlineStatus(true);
            }
        };

        const handleUserOffline = ({ userId }: { userId: string }) => {
            if (userId === otherUserId) {
                setOnlineStatus(false);
            }
        };

        const handleReceiveIsOnline = (is_online: boolean) => {
            setOnlineStatus(is_online);
        };

        const handleTypingStatus = ({ roomId, recieverId }: { roomId: string, recieverId: string }) => {
            if (roomId === chatId && recieverId === currentUserId) {
                setTypingStatus(true);
                if (typingTimeoutRef.current) {
                    clearTimeout(typingTimeoutRef.current);
                }
                
                //@ts-ignore
                typingTimeoutRef.current = setTimeout(() => {
                    setTypingStatus(false);
                }, 3000);
            }
        };

        const handleStopTyping = ({ roomId, recieverId }: { roomId: string, recieverId: string }) => {
            if (roomId === chatId && recieverId === currentUserId) {
                setTypingStatus(false);
                if (typingTimeoutRef.current) {
                    clearTimeout(typingTimeoutRef.current);
                }
            }
        };

        // Add event listeners
        socket.on('receive_msg', handleReceiveMsg);
        socket.on('status_update', handleStatusUpdate);
        socket.on('user_online', handleUserOnline);
        socket.on('user_offline', handleUserOffline);
        socket.on('recieve_is_online', handleReceiveIsOnline);
        socket.on('typing_status', handleTypingStatus);
        socket.on('stop_typing', handleStopTyping);
        socket.on('is_read_msg', handleUpdateMessageToSeen);

        // Check if other user is online
        socket.emit('is_online', otherUserId);

        // Mark messages as seen when entering chat
        socket.emit("mark_seen", { chatId, userId: currentUserId });

        // Cleanup function
        return () => {
            console.log('Cleaning up chat listeners');
            socket.off('receive_msg', handleReceiveMsg);
            socket.off('status_update', handleStatusUpdate);
            socket.off('user_online', handleUserOnline);
            socket.off('user_offline', handleUserOffline);
            socket.off('recieve_is_online', handleReceiveIsOnline);
            socket.off('typing_status', handleTypingStatus);
            socket.off('stop_typing', handleStopTyping);
            socket.off('is_read_msg', handleUpdateMessageToSeen);

            if (typingTimeoutRef.current) {
                clearTimeout(typingTimeoutRef.current);
            }
        };
    }, [chatId, currentUserId, otherUserId]);

    // Fixed input change handler for React Native
    const handleInputChange = (text: string) => {
        console.log('Input changed:', text);
        setMsg(text);

        if (text.length > 0) {
            socket.emit('typing', { chatId, otherUserId });
        } else {
            socket.emit('stop_typing', { chatId, otherUserId });
        }
    };

    const handleInputBlur = () => {
        socket.emit('stop_typing', { chatId, otherUserId });
    };

    const sendMsg = () => {
        if (msg.trim() === "" || !user || !chatId) {
            console.log('Cannot send message - missing data:', { msg: msg.trim(), user: !!user, chatId });
            return;
        }
        
        console.log('Sending message:', msg);
        socket.emit('send_message', {
            chatId,
            senderId: currentUserId,
            content: msg.trim(),
            recieverId: user.id
        });

        setMsg('');
        socket.emit('stop_typing', { chatId, otherUserId });
    }

    const convertToTime = (isoString: string) => {
        const date = new Date(isoString);
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    // Auto-scroll to bottom when new messages arrive
    useEffect(() => {
        if (messages.length > 0 && flatListRef.current) {
            setTimeout(() => {
                flatListRef.current?.scrollToEnd({ animated: true });
            }, 100);
        }
    }, [messages]);

    const renderMessage = ({ item: text }: { item: Messages }) => (
        <View
            className={`p-3 m-2 mb-4 max-w-xs rounded-xl ${text.self
                ? 'self-end bg-green-600 ml-auto'
                : 'self-start bg-gray-700'
                }`}
        >
            <Text className="text-white mb-1">{text.content}</Text>
            <View className="flex-row items-center justify-between">
                <Text className="text-xs text-white opacity-70">
                    {convertToTime(text.createdAt)}
                </Text>
                {text.senderId === currentUserId && (
                    <View className="ml-2">
                        {text.status === 'Sent' && (
                            <Image
                                className="w-4 h-4"
                                source={{
                                    uri: 'https://img.icons8.com/?size=100&id=7690&format=png&color=EBEBEB',
                                }}
                            />
                        )}
                        {text.status === 'Delivered' && (
                            <Image
                                className="w-4 h-4"
                                source={{
                                    uri: 'https://img.icons8.com/?size=100&id=21740&format=png&color=EBEBEB',
                                }}
                            />
                        )}
                        {text.status === 'Seen' && (
                            <Image
                                className="w-4 h-4"
                                source={{
                                    uri: 'https://img.icons8.com/?size=100&id=21740&format=png&color=22C3E6',
                                }}
                            />
                        )}
                    </View>
                )}
            </View>
        </View>
    );

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: '#1f2937' }}>
            <KeyboardAvoidingView 
                style={{ flex: 1 }} 
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            >
                {/* Header */}
                <View className='bg-gray-800 flex flex-row p-2 gap-4 items-center'>
                    <TouchableOpacity onPress={() => navigation.goBack()}>
                        <Text className='text-white text-lg'>←</Text>
                    </TouchableOpacity>
                    <Image className='rounded-full' style={{ width: 50, height: 50 }} source={{ uri: `${user?.profilePicture}` }} />
                    <View>
                        <Text className='text-white font-medium'>{user?.name}</Text>
                        <Text className='text-gray-400 text-sm'>
                            {typingStatus ? 'Typing...' : onlineStatus ? 'Online' : 'Offline'}
                        </Text>
                    </View>
                </View>

                {/* Messages */}
                <View className='bg-gray-500 flex-1'>
                    <FlatList 
                        ref={flatListRef}
                        data={messages} 
                        renderItem={renderMessage} 
                        keyExtractor={(item) => item.id}
                        style={{ flex: 1, padding: 8 }}
                        onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
                    />
                </View>

                {/* Input */}
                <View className='bg-gray-800 flex flex-row p-2 gap-2 items-center'>
                    <TextInput
                        className="flex-1 text-white p-3 bg-gray-600 rounded-full "
                        value={msg}
                        onChangeText={handleInputChange}
                        onBlur={handleInputBlur}
                        placeholder='Type your message here...'
                        placeholderTextColor="#9ca3af"
                        multiline
                    />
                    {msg.trim().length > 0 && (
                        <TouchableOpacity
                            className="rounded-full p-3 bg-green-600"
                            onPress={sendMsg}
                        >
                            <Image
                                style={{ width: 24, height: 24 }}
                                source={{
                                    uri: 'https://img.icons8.com/?size=100&id=59854&format=png&color=FFFFFF',
                                }}
                            />
                        </TouchableOpacity>
                    )}
                </View>
            </KeyboardAvoidingView>
        </SafeAreaView>
    )
}

export default ChatSelected