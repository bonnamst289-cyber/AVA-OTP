import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import type { NextConfig } from "next";

const appDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(appDir, "../../.env"), quiet: true });
dotenv.config({ path: path.resolve(appDir, ".env.local"), quiet: true });

const nextConfig: NextConfig = {
  transpilePackages: ["@ava-otp/core"],
  serverExternalPackages: ["mysql2", "nodemailer"],
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
