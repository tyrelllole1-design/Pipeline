/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next.js 14: use experimental.* — top-level `serverExternalPackages` is ignored until newer majors.
  experimental: {
    serverComponentsExternalPackages: [
      "@ffmpeg-installer/ffmpeg",
      "@ffprobe-installer/ffprobe",
    ],
  },
};

export default nextConfig;
