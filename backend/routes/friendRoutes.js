const express = require('express');
const User = require('../models/User');

const router = express.Router();

const safeUserProjection = 'name username profilePic socialLinks';

// GET /api/friends/search?q=abhi&userId=123
router.get('/search', async (req, res) => {
  try {
    const { q = '', userId } = req.query;
    if (!userId) {
      return res.status(400).json({ message: 'userId is required.' });
    }

    const currentUser = await User.findById(userId).select('friends blockedUsers friendRequests');
    if (!currentUser) {
      return res.status(404).json({ message: 'Current user not found.' });
    }

    const cleanQuery = q.trim();
    const filter = { _id: { $ne: currentUser._id } };

    if (cleanQuery) {
      const regex = new RegExp(cleanQuery, 'i');
      filter.$or = [{ name: regex }, { username: regex }];
    }

    const matches = await User.find(filter).select(safeUserProjection).limit(20);

    const friendSet = new Set(currentUser.friends.map((id) => id.toString()));
    const blockedSet = new Set((currentUser.blockedUsers || []).map((id) => id.toString()));
    const incomingSet = new Set(
      currentUser.friendRequests
        .filter((r) => r.status === 'pending')
        .map((r) => r.from.toString())
    );

    const results = matches.map((target) => {
      const targetId = target._id.toString();
      const outgoingPending = target.friendRequests?.some(
        (r) => r.from.toString() === currentUser._id.toString() && r.status === 'pending'
      );

      let relation = 'none';
      if (blockedSet.has(targetId)) relation = 'blocked';
      else if (friendSet.has(targetId)) relation = 'friends';
      else if (incomingSet.has(targetId)) relation = 'incoming';
      else if (outgoingPending) relation = 'outgoing';

      return {
        id: target._id,
        name: target.name,
        username: target.username,
        profilePic: target.profilePic,
        socialLinks: target.socialLinks,
        relation
      };
    });

    res.status(200).json({ users: results });
  } catch (error) {
    res.status(500).json({ message: 'Failed to search users.', error: error.message });
  }
});

// POST /api/friends/request/:targetUserId
router.post('/request/:targetUserId', async (req, res) => {
  try {
    const { senderId } = req.body;
    const { targetUserId } = req.params;

    if (!senderId || senderId === targetUserId) {
      return res.status(400).json({ message: 'Invalid sender or target user.' });
    }

    const [sender, target] = await Promise.all([
      User.findById(senderId),
      User.findById(targetUserId)
    ]);

    if (!sender || !target) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const senderBlockedTarget = (sender.blockedUsers || []).some((id) => id.toString() === targetUserId);
    const targetBlockedSender = (target.blockedUsers || []).some((id) => id.toString() === senderId);
    if (senderBlockedTarget || targetBlockedSender) {
      return res.status(403).json({ message: 'Cannot send request while blocked.' });
    }

    if (sender.friends.some((id) => id.toString() === targetUserId)) {
      return res.status(400).json({ message: 'You are already friends.' });
    }

    const alreadySent = target.friendRequests.some(
      (r) => r.from.toString() === senderId && r.status === 'pending'
    );
    if (alreadySent) {
      return res.status(400).json({ message: 'Friend request already sent.' });
    }

    const incomingIndex = sender.friendRequests.findIndex(
      (r) => r.from.toString() === targetUserId && r.status === 'pending'
    );
    if (incomingIndex !== -1) {
      sender.friendRequests.splice(incomingIndex, 1);
      sender.friends.push(target._id);
      target.friends.push(sender._id);
      await Promise.all([sender.save(), target.save()]);
      return res.status(200).json({ message: `You are now friends with @${target.username}!`, relation: 'friends' });
    }

    target.friendRequests.push({ from: sender._id, status: 'pending' });
    await target.save();

    res.status(200).json({ message: `Friend request sent to @${target.username}.`, relation: 'outgoing' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to send friend request.', error: error.message });
  }
});

// GET /api/friends/requests/:userId
router.get('/requests/:userId', async (req, res) => {
  try {
    const user = await User.findById(req.params.userId)
      .populate('friendRequests.from', safeUserProjection)
      .select('friendRequests blockedUsers');

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const blockedSet = new Set((user.blockedUsers || []).map((id) => id.toString()));

    const requests = user.friendRequests
      .filter((r) => r.status === 'pending' && r.from && !blockedSet.has(r.from._id.toString()))
      .map((r) => ({
        requestId: r._id,
        createdAt: r.createdAt,
        from: {
          id: r.from._id,
          name: r.from.name,
          username: r.from.username,
          profilePic: r.from.profilePic,
          socialLinks: r.from.socialLinks
        }
      }));

    res.status(200).json({ requests });
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch requests.', error: error.message });
  }
});

// POST /api/friends/respond/:requestId
router.post('/respond/:requestId', async (req, res) => {
  try {
    const { userId, action } = req.body;
    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const reqIndex = user.friendRequests.findIndex(
      (r) => r._id.toString() === req.params.requestId
    );
    if (reqIndex === -1) {
      return res.status(404).json({ message: 'Friend request not found.' });
    }

    const senderId = user.friendRequests[reqIndex].from;
    user.friendRequests.splice(reqIndex, 1);

    if (action === 'accept') {
      const sender = await User.findById(senderId);
      if (!sender) {
        return res.status(404).json({ message: 'Sender user no longer exists.' });
      }
      if (!user.friends.some((id) => id.toString() === senderId.toString())) {
        user.friends.push(sender._id);
      }
      if (!sender.friends.some((id) => id.toString() === user._id.toString())) {
        sender.friends.push(user._id);
      }
      await Promise.all([user.save(), sender.save()]);
      return res.status(200).json({ message: `Accepted friend request from @${sender.username}.` });
    }

    await user.save();
    res.status(200).json({ message: 'Friend request rejected.' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to respond to request.', error: error.message });
  }
});

// GET /api/friends/list/:userId
router.get('/list/:userId', async (req, res) => {
  try {
    const user = await User.findById(req.params.userId)
      .populate('friends', safeUserProjection)
      .populate('blockedUsers', safeUserProjection)
      .select('friends blockedUsers');

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const blockedByMeSet = new Set((user.blockedUsers || []).map((b) => b._id.toString()));

    const friends = (user.friends || []).map((f) => ({
      id: f._id,
      name: f.name,
      username: f.username,
      profilePic: f.profilePic,
      socialLinks: f.socialLinks,
      isBlocked: blockedByMeSet.has(f._id.toString()),
      blockedByThem: (f.blockedUsers || []).some((id) => id.toString() === user._id.toString())
    }));

    const blockedUsers = (user.blockedUsers || []).map((b) => ({
      id: b._id,
      name: b.name,
      username: b.username,
      profilePic: b.profilePic,
      socialLinks: b.socialLinks,
      isBlocked: true
    }));

    res.status(200).json({ friends, blockedUsers });
  } catch (error) {
    res.status(500).json({ message: 'Failed to load friends list.', error: error.message });
  }
});

// POST /api/friends/block/:targetId
router.post('/block/:targetId', async (req, res) => {
  try {
    const { userId } = req.body;
    const { targetId } = req.params;

    if (!userId || userId === targetId) {
      return res.status(400).json({ message: 'Invalid user IDs.' });
    }

    const [user, target] = await Promise.all([
      User.findById(userId),
      User.findById(targetId)
    ]);

    if (!user || !target) {
      return res.status(404).json({ message: 'User not found.' });
    }

    user.blockedUsers = user.blockedUsers || [];
    if (!user.blockedUsers.some((id) => id.toString() === targetId)) {
      user.blockedUsers.push(target._id);
    }
    user.friendRequests = (user.friendRequests || []).filter(
      (r) => r.from.toString() !== targetId
    );
    target.friendRequests = (target.friendRequests || []).filter(
      (r) => r.from.toString() !== userId
    );

    await Promise.all([user.save(), target.save()]);

    const io = req.app.get('io');
    if (io) {
      io.to(targetId.toString()).emit('block_status_changed', {
        byUserId: userId,
        targetUserId: targetId,
        blocked: true
      });
      io.to(userId.toString()).emit('block_status_changed', {
        byUserId: userId,
        targetUserId: targetId,
        blocked: true
      });
    }

    res.status(200).json({ message: `Blocked @${target.username}.` });
  } catch (error) {
    res.status(500).json({ message: 'Failed to block user.', error: error.message });
  }
});

// POST /api/friends/unblock/:targetId
router.post('/unblock/:targetId', async (req, res) => {
  try {
    const { userId } = req.body;
    const { targetId } = req.params;

    const [user, target] = await Promise.all([
      User.findById(userId),
      User.findById(targetId)
    ]);

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    user.blockedUsers = (user.blockedUsers || []).filter((id) => id.toString() !== targetId);
    await user.save();

    const io = req.app.get('io');
    if (io) {
      io.to(targetId.toString()).emit('block_status_changed', {
        byUserId: userId,
        targetUserId: targetId,
        blocked: false
      });
      io.to(userId.toString()).emit('block_status_changed', {
        byUserId: userId,
        targetUserId: targetId,
        blocked: false
      });
    }

    res.status(200).json({ message: `Unblocked ${target ? `@${target.username}` : 'user'}.` });
  } catch (error) {
    res.status(500).json({ message: 'Failed to unblock user.', error: error.message });
  }
});

// DELETE /api/friends/remove/:friendId
router.delete('/remove/:friendId', async (req, res) => {
  try {
    const { userId } = req.body;
    const { friendId } = req.params;

    const [user, friend] = await Promise.all([
      User.findById(userId),
      User.findById(friendId)
    ]);

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    user.friends = user.friends.filter((id) => id.toString() !== friendId);
    if (friend) {
      friend.friends = friend.friends.filter((id) => id.toString() !== userId);
      await friend.save();
    }
    await user.save();

    res.status(200).json({ message: 'Removed from friends.' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to remove friend.', error: error.message });
  }
});

module.exports = router;