import express from "express";
import cors from "cors";
import { PrismaClient } from "../../../chat-app/backend/client";
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken'
import authMiddleware from "./middlewares/auth";
import http from "http";
import { Server } from "socket.io";


const JWT_SECRET = process.env.JWT_SECRET!;

const app = express();
const prisma = new PrismaClient();

app.use(express.json());
app.use(cors({
    origin: '*',
}));

const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*", // in dev allow all, in prod restrict to RN app URL
        methods: ["GET", "POST"],
    },
});

const users: Record<string, string> = {};

io.on("connection", (socket) => {

    socket.on('join', (currentUserId) => {
        if (currentUserId) {
            console.log('User connected', socket.id, currentUserId)
            users[currentUserId] = socket.id;
            const userId = currentUserId;
            socket.broadcast.emit("user_online", { userId });
        }

        const updateDeliveredMessages = async (currentUserId: string) => {
            try {
                const chats = await prisma.chat.findMany({
                    where: {
                        members: { some: { userId: currentUserId } },
                    },
                    include: {
                        members: {
                            include: {
                                user: true,
                            },
                        },
                        messages: {
                            take: 1,
                            orderBy: { createdAt: "desc" },
                            include: { sender: true },
                        },
                    },
                });

                const allMessages = await prisma.message.findMany({
                    where: {
                        senderId: { not: currentUserId },
                        chatId: { in: chats.map(c => c.id) },
                        status: "Sent"
                    }
                });

                if (allMessages.length > 0) {
                    await prisma.message.updateMany({
                        where: {
                            senderId: { not: currentUserId },
                            chatId: { in: chats.map(c => c.id) },
                            status: "Sent"
                        },
                        data: { status: "Delivered" }
                    });

                    allMessages.forEach((msg) => {
                        const senderSocket = users[msg.senderId];
                        if (senderSocket) {
                            io.to(senderSocket).emit("status_update", { messageId: msg.id, status: "Delivered" });
                        }
                    });
                }
            } catch (error) {
                console.error('Error updating delivered messages:', error);
            }
        }

        updateDeliveredMessages(currentUserId);
    })

    socket.on('join_chat', (chatId) => {
        socket.join(chatId);
        console.log(`Socket ${socket.id} joined chat ${chatId}`);
    })

    socket.on("mark_seen", async ({ chatId, userId }) => {
        try {
            const unseenMessages = await prisma.message.findMany({
                where: {
                    chatId,
                    senderId: { not: userId },
                    status: "Delivered"
                }
            });

            if (unseenMessages.length > 0) {
                await prisma.message.updateMany({
                    where: { id: { in: unseenMessages.map(m => m.id) } },
                    data: { status: "Seen" }
                });

                unseenMessages.forEach((msg) => {
                    const senderSocket = users[msg.senderId];
                    if (senderSocket) {
                        io.to(senderSocket).emit("status_update", { messageId: msg.id, status: "Seen" });
                    }
                });
            }
        } catch (error) {
            console.error('Error marking messages as seen:', error);
        }
    });

    socket.on('is_online', (otherUserId) => {
        console.log('is_online', otherUserId)
        const is_online = Boolean(users[otherUserId]);
        io.to(socket.id).emit('recieve_is_online', is_online);
    })

    socket.on('typing', ({ chatId, otherUserId }) => {
        socket.to(chatId).emit("typing_status", { roomId: chatId, recieverId: otherUserId });
    })

    socket.on('stop_typing', ({ chatId, otherUserId }) => {
        socket.to(chatId).emit("stop_typing", { roomId: chatId, recieverId: otherUserId });
    })

    socket.on('send_message', async (data) => {
        const { chatId, senderId, content, recieverId } = data;

        try {
            const message = await prisma.message.create({
                data: {
                    content,
                    chatId,
                    senderId,
                    status: 'Sent'
                }
            });
            console.log(message)

            const chat = await prisma.chat.findUnique({
                where: { id: chatId },
                include: { members: true }
            });

            if (chat) {
                let messageToEmit = message;
                let isReceiverOnline = false;

                chat.members.forEach((member) => {
                    if (member.userId !== senderId && users[member.userId]) {
                        isReceiverOnline = true;
                    }
                });

                if (isReceiverOnline) {
                    const updatedMessage = await prisma.message.update({
                        where: { id: message.id },
                        data: { status: 'Delivered' },
                    });
                    messageToEmit = updatedMessage;

                    const senderSocket = users[senderId];
                    if (senderSocket) {
                        io.to(senderSocket).emit("status_update", { messageId: message.id, status: "Delivered" });
                    }
                }

                io.to(chatId).emit("receive_msg", messageToEmit);
                chat.members.forEach((member) => {
                    const memberSocket = users[member.userId];
                    if (memberSocket) {
                        console.log('member socket', memberSocket)
                        io.to(memberSocket).emit("recieve_msg_to_home", {
                            updatedMsg: messageToEmit,
                            chatId
                        });
                    }
                });
            }
        } catch (error) {
            console.error('Error sending message:', error);
        }
    });

    socket.on('is_read', (msgId) => {
        const updateMsgToSeen = async () => {
            const updatedMsg = await prisma.message.update({
                where: { id: msgId },
                data: { status: 'Seen' }
            })

            socket.to(users[updatedMsg.senderId]).emit('is_read_msg', updatedMsg);
        }

        updateMsgToSeen();
    })

    socket.on("disconnect", () => {
        console.log("User disconnected", socket.id);
        for (const userId in users) {
            if (users[userId] === socket.id) {
                socket.broadcast.emit("user_offline", { userId });
                delete users[userId];
                break;
            }
        }
    });
})

app.post("/login", async (req, res) => {

    const { email, password } = req.body;
    console.log(email)
    const user = await prisma.user.findUnique({
        where: {
            email: email
        }
    })

    if (!user) {
        return res.json({ error: 'User does not exist' })
    }
    //@ts-ignore
    const isValid = bcrypt.compare(password, user.password);
    if (!isValid) {
        return res.json({ error: 'Inavalid password!' });
    }
    const token = jwt.sign(
        { id: user.id, email: user.email },
        JWT_SECRET
    )

    if (user) {
        return res.json({ user, token });
    }
});

app.get('/chats', authMiddleware, async (req, res) => {
    //@ts-ignore
    const userId = req.user?.id;
    console.log('hello')

    if (!userId) {
        return res.json({ error: "Unauthorized No Access!" });
    }



    const otherUsers = await prisma.user.findMany({
        where: { NOT: { id: userId } }
    });



    for (const other of otherUsers) {
        const existingChat = await prisma.chat.findFirst({
            where: {
                isGroup: false,
                AND: [
                    { members: { some: { userId } } },
                    { members: { some: { userId: other.id } } }
                ]
            }
        });

        if (!existingChat) {
            await prisma.chat.create({
                data: {
                    isGroup: false,
                    members: {
                        create: [
                            { userId },
                            { userId: other.id }
                        ]
                    }
                }
            });
        }
    }

    const chats = await prisma.chat.findMany({
        where: {
            members: { some: { userId } },
        },
        include: {
            members: {
                include: {
                    user: true,
                },
            },
            messages: {
                take: 1,
                orderBy: { createdAt: "desc" },
                include: { sender: true },


            },
        },
    });


    const formatted = chats.map(chat => {
        const otherUser = chat.members.find(m => m.userId !== userId)?.user;
        const lastMessage = chat.messages[0] || null;


        return {
            chatId: chat.id,
            otherUser,
            lastMessage: lastMessage
                ? { ...lastMessage, self: lastMessage.senderId === userId }
                : null,
        };
    });




    return res.json({ currentUserId: userId, formatted });

})

app.get('/chats/:id', authMiddleware, async (req, res) => {
    //@ts-ignore
    const currentUserId = req.user?.id;
    if (!currentUserId) {
        return res.json({ error: "Unauthorized No Access!" });
    }

    const { id:otherUserId } = req.params;
    const user = await prisma.user.findFirst({
        where: {
            id: otherUserId
        }
    })

    let existingChat = await prisma.chat.findFirst({
        where: {
            isGroup: false,
            members: {
                every: {
                    OR: [
                        { userId: currentUserId },
                        { userId: otherUserId }
                    ]
                }
            }
        },
        include: { members: true }
    })

    const test = await prisma.message.findMany({
        where: { chatId: existingChat!.id },
        orderBy: { createdAt: "asc" },
        select: {
            id: true,
            status: true
        }

    });

    if (existingChat) {
        const messages = await prisma.message.findMany({
            where: { chatId: existingChat.id },
            orderBy: { createdAt: "asc" },

        });
        console.log(messages)
        const filteredMsgs = messages.map((item) => {
            if (item.senderId === currentUserId) {
                return {
                    ...item,
                    self: true
                }
            } else {
                return {
                    ...item,
                    self: false
                }
            }
        })

        return res.json({ chatId: existingChat.id, currentUserId: currentUserId, user, filteredMsgs, })
    }

    const newChat = await prisma.chat.create({
        data: {
            isGroup: false,
            members: {
                create: [
                    { userId: currentUserId },
                    { userId: otherUserId }
                ]
            }
        }
    })



    return res.json({ chatId: newChat.id, currentUserId: currentUserId, user });

})


server.listen(3000, () => console.log("🚀 Server running on port 3000"));
