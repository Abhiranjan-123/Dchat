const express = require('express');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');

const router = express.Router();

const getClientMeta = (req) => ({
  ipAddress: req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'Unknown IP',
  deviceInfo: req.headers['user-agent'] || 'Unknown Device'
});

const formatUserProfile = (user) => ({
  id: user._id,
  name: user.name,
  username: user.username,
  email: user.email,
  profilePic: user.profilePic,
  socialLinks: user.socialLinks
});

// PUT /api/profile/update/:userId (Name, Profile Pic, Social Links)
router.put('/update/:userId', async (req, res) => {
  try {
    const { name, profilePic, socialLinks } = req.body;
    const user = await User.findById(req.params.userId);

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    if (name && name.trim()) user.name = name.trim();
    if (profilePic !== undefined) user.profilePic = profilePic;
    if (socialLinks) {
      user.socialLinks = {
        instagram: socialLinks.instagram || '',
        github: socialLinks.github || '',
        linkedin: socialLinks.linkedin || '',
        twitter: socialLinks.twitter || ''
      };
    }

    await user.save();
    res.status(200).json({ message: 'Profile updated successfully.', user: formatUserProfile(user) });
  } catch (error) {
    res.status(500).json({ message: 'Failed to update profile.', error: error.message });
  }
});

// PUT /api/profile/change-password/:userId
router.put('/change-password/:userId', async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmNewPassword } = req.body;

    if (!currentPassword || !newPassword || !confirmNewPassword) {
      return res.status(400).json({ message: 'All password fields are required.' });
    }
    if (newPassword !== confirmNewPassword) {
      return res.status(400).json({ message: 'New passwords do not match.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters.' });
    }

    const user = await User.findById(req.params.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Current password is incorrect.' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    await ActivityLog.create({
      user: user._id,
      action: 'PASSWORD_CHANGE',
      ...getClientMeta(req)
    });

    res.status(200).json({ message: 'Password updated successfully.' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to change password.', error: error.message });
  }
});

// POST /api/profile/send-delete-otp/:userId
router.post('/send-delete-otp/:userId', async (req, res) => {
  try {
    const user = await User.findById(req.params.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    user.deleteOtp = otp;
    user.deleteOtpExpires = new Date(Date.now() + 10 * 60 * 1000); // 10 mins
    await user.save();

    if (process.env.EMAIL_USER && process.env.EMAIL_PASS && process.env.EMAIL_USER !== 'your_email@gmail.com') {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: process.env.EMAIL_USER,
          pass: process.env.EMAIL_PASS
        }
      });

      await transporter.sendMail({
        from: `"Dchat Security" <${process.env.EMAIL_USER}>`,
        to: user.email,
        subject: 'Dchat Account Deletion OTP',
        html: `
          <div style="font-family:sans-serif;padding:20px;background:#0f172a;color:#fff;border-radius:12px;">
            <h2 style="color:#818cf8;">Dchat Account Verification</h2>
            <p>Hi ${user.name}, use the OTP below to permanently delete your Dchat account:</p>
            <div style="font-size:28px;font-weight:bold;letter-spacing:6px;padding:12px 20px;background:#1e293b;display:inline-block;border-radius:8px;margin:10px 0;">
              ${otp}
            </div>
            <p style="color:#94a3b8;font-size:12px;">This OTP expires in 10 minutes. If you didn't request this, ignore this email.</p>
          </div>
        `
      });
    } else {
      console.log(`[DEV MODE] Delete Account OTP for ${user.email}: ${otp}`);
    }

    res.status(200).json({ message: `OTP sent to ${user.email}` });
  } catch (error) {
    res.status(500).json({ message: 'Failed to send OTP.', error: error.message });
  }
});

// DELETE /api/profile/delete-account/:userId
router.delete('/delete-account/:userId', async (req, res) => {
  try {
    const { otp } = req.body;
    if (!otp) {
      return res.status(400).json({ message: 'Please enter the 6-digit OTP.' });
    }

    const user = await User.findById(req.params.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    if (!user.deleteOtp || user.deleteOtp !== otp.trim()) {
      return res.status(400).json({ message: 'Invalid OTP.' });
    }

    if (user.deleteOtpExpires < new Date()) {
      return res.status(400).json({ message: 'OTP has expired. Please request a new one.' });
    }

    await ActivityLog.create({
      user: user._id,
      action: 'ACCOUNT_DELETED',
      ...getClientMeta(req)
    });

    await User.findByIdAndDelete(user._id);
    res.status(200).json({ message: 'Account permanently deleted.' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to delete account.', error: error.message });
  }
});

module.exports = router;