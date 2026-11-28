const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const Message = require('../models/Message');

const router = express.Router();

const emitToParticipants = (req, userA, userB, eventName, payload) => {
  const io = req.app.get('io');
  if (!io) return;
  if (userA) io.to(userA.toString()).emit(eventName, payload);
  if (userB) io.to(userB.toString()).emit(eventName, payload);
};

// GET /api/messages/:userId/:friendId
router.get('/:userId/:friendId', async (req, res) => {
  try {
    const { userId, friendId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(userId) || !mongoose.Types.ObjectId.isValid(friendId)) {
      return res.status(400).json({ message: 'Invalid user IDs.' });
    }

    const [user, friend] = await Promise.all([
      User.findById(userId).select('friends blockedUsers'),
      User.findById(friendId).select('blockedUsers')
    ]);

    if (!user || !friend) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const isFriend = user.friends.some((id) => id.toString() === friendId);
    if (!isFriend) {
      return res.status(403).json({ message: 'You can only view messages with friends.' });
    }

    const blockedByMe = (user.blockedUsers || []).some((id) => id.toString() === friendId);
    const blockedByThem = (friend.blockedUsers || []).some((id) => id.toString() === userId);

    if (blockedByMe || blockedByThem) {
      return res.status(200).json({
        messages: [],
        blockedByMe,
        blockedByThem
      });
    }

    const messages = await Message.find({
      $or: [
        { sender: userId, receiver: friendId },
        { sender: friendId, receiver: userId }
      ]
    }).sort({ createdAt: 1 });

    res.status(200).json({
      messages,
      blockedByMe: false,
      blockedByThem: false
    });
  } catch (error) {
    res.status(500).json({ message: 'Failed to load messages.', error: error.message });
  }
});

// POST /api/messages/send
router.post('/send', async (req, res) => {
  try {
    const {
      senderId,
      receiverId,
      type = 'text',
      text = '',
      attachmentData = '',
      fileName = '',
      mimeType = '',
      filterName = ''
    } = req.body;

    if (!senderId || !receiverId) {
      return res.status(400).json({ message: 'senderId and receiverId are required.' });
    }

    const [sender, receiver] = await Promise.all([
      User.findById(senderId).select('friends blockedUsers name username'),
      User.findById(receiverId).select('friends blockedUsers name username')
    ]);

    if (!sender || !receiver) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const senderBlockedReceiver = (sender.blockedUsers || []).some(
      (id) => id.toString() === receiverId.toString()
    );
    const receiverBlockedSender = (receiver.blockedUsers || []).some(
      (id) => id.toString() === senderId.toString()
    );

    if (senderBlockedReceiver || receiverBlockedSender) {
      return res.status(403).json({ message: 'You blocked the user.' });
    }

    const areFriends =
      sender.friends.some((id) => id.toString() === receiverId.toString()) &&
      receiver.friends.some((id) => id.toString() === senderId.toString());

    if (!areFriends) {
      return res.status(403).json({ message: 'Add this user as a friend before sending messages.' });
    }

    if (type === 'text' && !text.trim()) {
      return res.status(400).json({ message: 'Message text cannot be empty.' });
    }

    if (type !== 'text' && !attachmentData) {
      return res.status(400).json({ message: 'Attachment data is required for this message type.' });
    }

    const created = await Message.create({
      sender: sender._id,
      receiver: receiver._id,
      type,
      text: text.trim(),
      attachmentData,
      fileName,
      mimeType,
      filterName
    });

    emitToParticipants(req, senderId, receiverId, 'new_message', created);

    res.status(201).json({ message: created });
  } catch (error) {
    res.status(500).json({ message: 'Failed to send message.', error: error.message });
  }
});

// PUT /api/messages/edit/:messageId (Edit own text message -> syncs both sides)
router.put('/edit/:messageId', async (req, res) => {
  try {
    const { messageId } = req.params;
    const { userId, text } = req.body;

    if (!mongoose.Types.ObjectId.isValid(messageId)) {
      return res.status(400).json({ message: 'Invalid message ID.' });
    }

    if (!text || !text.trim()) {
      return res.status(400).json({ message: 'Updated message cannot be empty.' });
    }

    const msg = await Message.findById(messageId);
    if (!msg) {
      return res.status(404).json({ message: 'Message not found.' });
    }

    if (msg.sender.toString() !== String(userId)) {
      return res.status(403).json({ message: 'You can only edit your own message.' });
    }

    msg.text = text.trim();
    msg.edited = true;
    await msg.save();

    emitToParticipants(req, msg.sender, msg.receiver, 'message_updated', msg);

    res.status(200).json({ message: msg });
  } catch (error) {
    res.status(500).json({ message: 'Failed to edit message.', error: error.message });
  }
});

// DELETE /api/messages/:messageId (Delete specific message for both sides)
router.delete('/:messageId', async (req, res) => {
  try {
    const { messageId } = req.params;
    const userId = req.body?.userId || req.query?.userId;

    if (!mongoose.Types.ObjectId.isValid(messageId)) {
      return res.status(400).json({ message: 'Invalid message ID.' });
    }

    const msg = await Message.findById(messageId);
    if (!msg) {
      return res.status(404).json({ message: 'Message not found.' });
    }

    const isParticipant =
      msg.sender.toString() === String(userId) || msg.receiver.toString() === String(userId);
    if (!isParticipant) {
      return res.status(403).json({ message: 'Not authorized to delete this message.' });
    }

    const payload = {
      messageId: msg._id.toString(),
      sender: msg.sender.toString(),
      receiver: msg.receiver.toString()
    };

    await Message.findByIdAndDelete(messageId);

    emitToParticipants(req, msg.sender, msg.receiver, 'message_deleted', payload);

    res.status(200).json({ message: 'Message deleted for everyone.', ...payload });
  } catch (error) {
    res.status(500).json({ message: 'Failed to delete message.', error: error.message });
  }
});

// POST /api/messages/react/:messageId (Add / toggle reaction -> syncs both sides)
router.post('/react/:messageId', async (req, res) => {
  try {
    const { messageId } = req.params;
    const { userId, emoji } = req.body;

    if (!mongoose.Types.ObjectId.isValid(messageId)) {
      return res.status(400).json({ message: 'Invalid message ID.' });
    }

    if (!userId || !emoji) {
      return res.status(400).json({ message: 'userId and emoji are required.' });
    }

    const msg = await Message.findById(messageId);
    if (!msg) {
      return res.status(404).json({ message: 'Message not found.' });
    }

    msg.reactions = msg.reactions || [];
    const existingIdx = msg.reactions.findIndex((r) => r.userId.toString() === String(userId));

    if (existingIdx !== -1) {
      if (msg.reactions[existingIdx].emoji === emoji) {
        // Same emoji clicked again -> remove reaction
        msg.reactions.splice(existingIdx, 1);
      } else {
        // Switch emoji
        msg.reactions[existingIdx].emoji = emoji;
      }
    } else {
      msg.reactions.push({ userId, emoji });
    }

    await msg.save();

    emitToParticipants(req, msg.sender, msg.receiver, 'message_updated', msg);

    res.status(200).json({ message: msg });
  } catch (error) {
    res.status(500).json({ message: 'Failed to react to message.', error: error.message });
  }
});

// DELETE /api/messages/conversation/:userId/:friendId (Delete entire chat for everyone)
router.delete('/conversation/:userId/:friendId', async (req, res) => {
  try {
    const { userId, friendId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(userId) || !mongoose.Types.ObjectId.isValid(friendId)) {
      return res.status(400).json({ message: 'Invalid user IDs.' });
    }

    await Message.deleteMany({
      $or: [
        { sender: userId, receiver: friendId },
        { sender: friendId, receiver: userId }
      ]
    });

    emitToParticipants(req, userId, friendId, 'conversation_deleted', {
      userId,
      friendId
    });

    res.status(200).json({ message: 'Entire chat deleted for everyone.' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to delete conversation.', error: error.message });
  }
});

module.exports = router;