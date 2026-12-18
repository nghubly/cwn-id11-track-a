/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  serverExternalPackages: ['pg'],
  // forbidden() → หน้า 403 จริง (G12 ระดับหน้า)
  experimental: { authInterrupts: true },
  // ชุดใหญ่สุด 30 × 5 MB (ไม่มี middleware จึงไม่ต้องตั้ง middlewareClientMaxBodySize)
};
export default nextConfig;
