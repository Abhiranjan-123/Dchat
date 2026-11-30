import { OAuth2Client } from "google-auth-library";
import User from "../models/User.js"; // apne User model ka exact path check kar lena

const googleClient = new OAuth2Client(
  process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
);

router.post("/google", async (req, res) => {
  try {
    const token = req.body?.credential || req.body?.idToken || req.body?.token;
    if (!token) {
      return res.status(400).json({ message: "Google token is required." });
    }

    const audience =
      process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    const ticket = await googleClient.verifyIdToken({
      idToken: token,
      audience,
    });

    const payload = ticket.getPayload();
    const email = payload?.email?.toLowerCase()?.trim();
    if (!email) {
      return res
        .status(400)
        .json({ message: "Google account email not found." });
    }

    let user = await User.findOne({ email });

    if (!user) {
      const baseUsername =
        (payload.name || email.split("@")[0])
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, "")
          .slice(0, 14) || "dchat_user";

      let candidateUsername = baseUsername;
      while (await User.findOne({ username: candidateUsername })) {
        candidateUsername = `${baseUsername}${Math.floor(
          100 + Math.random() * 900
        )}`;
      }

      user = await User.create({
        name: payload.name || candidateUsername,
        username: candidateUsername,
        email,
        password: `${Math.random().toString(36).slice(-12)}Aa1!`,
        profilePic: payload.picture || "",
      });
    } else if (!user.profilePic && payload.picture) {
      user.profilePic = payload.picture;
      await user.save();
    }

    return res.status(200).json({
      message: "Google sign-in successful",
      user: {
        id: user._id,
        name: user.name,
        username: user.username,
        email: user.email,
        profilePic: user.profilePic || "",
      },
    });
  } catch (err) {
    console.error("Google auth error:", err);
    return res
      .status(401)
      .json({ message: "Invalid or expired Google credential." });
  }
});
