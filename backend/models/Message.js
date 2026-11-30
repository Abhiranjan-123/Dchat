const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['text', 'image', 'sketch', 'gif', 'sticker', 'audio', 'voice', 'video'],
      default: 'text',
    },
    text: {
      type: String,
      default: '',
    },
    attachmentData: {
      type: String,
      default: '',
    },
    mediaUrl: {
      type: String,
      default: '',
    },
    fileName: {
      type: String,
      default: '',
    },
    mimeType: {
      type: String,
      default: '',
    },
    filterName: {
      type: String,
      default: '',
    },
    duration: {
      type: Number,
      default: 0,
    },
    replyTo: {
      id: { type: String, default: '' },
      senderId: { type: String, default: '' },
      senderName: { type: String, default: '' },
      type: { type: String, default: 'text' },
      text: { type: String, default: '' },
      mediaUrl: { type: String, default: '' },
    },
    reactions: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        emoji: { type: String, required: true },
      },
    ],
    deletedFor: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    edited: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Message', messageSchema);
