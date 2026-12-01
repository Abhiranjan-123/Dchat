const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');

const router = express.Router();

const getGoogleClientId = () =>
  process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

const getClientMeta = (req) => ({
  ipAddress:
    req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'Unknown IP',
  deviceInfo: req.headers['user-agent'] || 'Unknown Device'
});

const formatUserPayload = (u) => ({
  id: u._id,
  _id: u._id,
  name: u.name,
  username: u.username,
  email: u.email,
  profilePic: u.profilePic || '',
  socialLinks: u.socialLinks || {}
});

// POST /api/auth/signup
router.post('/signup', async (req, res) => {
  try {
    const name = (req.body.name || '').toString().trim();
    const username = (req.body.username || '').toString().trim().toLowerCase();
    const email = (req.body.email || '').toString().trim().toLowerCase();
    const password = (req.body.password || '').toString();
    const confirmPassword =
      req.body.confirmPassword !== undefined
        ? (req.body.confirmPassword || '').toString()
        : password;

    if (!name || !username || !email || !password || !confirmPassword) {
      return res.status(400).json({ message: 'All fields are required.' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ message: 'Passwords do not match.' });
    }
    if (password.length < 6) {
      return res
        .status(400)
        .json({ message: 'Password must be at least 6 characters.' });
    }

    const existingUser = await User.findOne({
      $or: [{ email }, { username }]
    });
    if (existingUser) {
      return res
        .status(400)
        .json({ message: 'Username or Email already exists.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newUser = await User.create({
      name,
      username,
      email,
      password: hashedPassword
    });

    await ActivityLog.create({
      user: newUser._id,
      action: 'SIGNUP',
      ...getClientMeta(req)
    });

    return res.status(201).json({
      user: formatUserPayload(newUser)
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: 'Server error during signup.', error: error.message });
  }
});

// POST /api/auth/login (Email OR Username + Password)
router.post('/login', async (req, res) => {
  try {
    const rawIdentifier = (
      req.body.identifier ??
      req.body.emailOrUsername ??
      req.body.loginId ??
      req.body.email ??
      req.body.username ??
      ''
    )
      .toString()
      .trim()
      .toLowerCase();

    const password = (req.body.password || '').toString();

    if (!rawIdentifier || !password) {
      return res
        .status(400)
        .json({ message: 'Please enter email/username and password.' });
    }

    const user = await User.findOne({
      $or: [{ email: rawIdentifier }, { username: rawIdentifier }]
    });

    if (!user || !user.password) {
      return res.status(401).json({ message: 'Invalid credentials.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials.' });
    }

    await ActivityLog.create({
      user: user._id,
      action: 'LOGIN',
      ...getClientMeta(req)
    });

    return res.status(200).json({
      user: formatUserPayload(user)
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: 'Server error during login.', error: error.message });
  }
});

// POST /api/auth/google
router.post('/google', async (req, res) => {
  try {
    const token =
      req.body?.credential || req.body?.idToken || req.body?.token;
    if (!token) {
      return res.status(400).json({ message: 'Google token is required.' });
    }

    const clientId = getGoogleClientId();
    if (!clientId) {
      return res
        .status(500)
        .json({ message: 'GOOGLE_CLIENT_ID is not configured on server.' });
    }

    const client = new OAuth2Client(clientId);
    const ticket = await client.verifyIdToken({
      idToken: token,
      audience: clientId
    });

    const payload = ticket.getPayload();
    const email = payload?.email?.toLowerCase()?.trim();
    if (!email) {
      return res
        .status(400)
        .json({ message: 'Google account email could not be verified.' });
    }

    let user = await User.findOne({ email });
    let action = 'LOGIN';

    if (!user) {
      action = 'SIGNUP';
      const baseUsername =
        (payload.name || email.split('@')[0])
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '')
          .slice(0, 14) || 'dchat_user';

      let candidateUsername = baseUsername;
      while (await User.findOne({ username: candidateUsername })) {
        candidateUsername = `${baseUsername}${Math.floor(100 + Math.random() * 900)}`;
      }

      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(
        crypto.randomBytes(16).toString('hex'),
        salt
      );

      user = await User.create({
        name: payload.name || candidateUsername,
        username: candidateUsername,
        email,
        password: hashedPassword,
        profilePic: payload.picture || ''
      });
    } else if (!user.profilePic && payload.picture) {
      user.profilePic = payload.picture;
      await user.save();
    }

    await ActivityLog.create({
      user: user._id,
      action,
      ...getClientMeta(req)
    });

    return res.status(200).json({
      message: 'Google sign-in successful',
      user: formatUserPayload(user)
    });
  } catch (error) {
    return res.status(401).json({
      message: 'Invalid or expired Google credential.',
      error: error.message
    });
  }
});

// PUT /api/auth/profile/:userId
router.put('/profile/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const rawName = (req.body.name || '').toString().trim();
    const rawUsername = (req.body.username || '')
      .toString()
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._]/g, '');
    const profilePic = req.body.profilePic;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    if (rawName) {
      user.name = rawName;
    }

    if (rawUsername && rawUsername !== user.username) {
      if (rawUsername.length < 3) {
        return res.status(400).json({
          message: 'Username must be at least 3 characters long.'
        });
      }
      const existing = await User.findOne({
        username: rawUsername,
        _id: { $ne: userId }
      });
      if (existing) {
        return res
          .status(409)
          .json({ message: 'Username is already taken.' });
      }
      user.username = rawUsername;
    }

    if (typeof profilePic === 'string') {
      user.profilePic = profilePic;
    }

    await user.save();

    return res.status(200).json({
      message: 'Profile updated successfully',
      user: formatUserPayload(user)
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: 'Failed to update profile.', error: error.message });
  }
});

// GET /api/auth/me
router.get('/me', async (req, res) => {
  try {
    const userId = req.query?.userId || req.headers['x-user-id'];
    if (!userId) {
      return res.status(400).json({ message: 'userId is required.' });
    }
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }
    return res.status(200).json({ user: formatUserPayload(user) });
  } catch (error) {
    return res
      .status(500)
      .json({ message: 'Failed to fetch user session.', error: error.message });
  }
});

// GET /api/auth/history/:userId
router.get('/history/:userId', async (req, res) => {
  try {
    const logs = await ActivityLog.find({ user: req.params.userId }).sort({
      createdAt: -1
    });
    res.status(200).json(logs);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch history.' });
  }
});

module.exports = router;
