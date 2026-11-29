const rawApiUrl =
  process.env.NEXT_PUBLIC_API_URL || "https://dchat-1-r3uu.onrender.com/api";

export const API_BASE_URL = rawApiUrl.replace(/\/+$/, "");
export const SOCKET_BASE_URL = API_BASE_URL.replace(/\/api\/?$/, "");
