const mongoose = require('mongoose');

const activityLogSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    action: {
      type: String,
      enum: ['SIGNUP', 'LOGIN', 'PASSWORD_CHANGE', 'ACCOUNT_DELETED'],
      required: true
    },
    ipAddress: { type: String },
    deviceInfo: { type: String }
  },
  { timestamps: true }
);

module.exports = mongoose.model('ActivityLog', activityLogSchema);