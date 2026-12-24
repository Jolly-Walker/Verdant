/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: { dirs: ['app', 'components', 'constants', 'hooks', 'lib', 'types'] },
  webpack: (config) => {
    config.resolve.fallback = {
      ...config.resolve.fallback,
      'pino-pretty': false,
      lokijs: false,
      encoding: false,
      net: false,
      tls: false,
      '@react-native-async-storage/async-storage': false,
    };
    return config;
  },
};

export default nextConfig;
