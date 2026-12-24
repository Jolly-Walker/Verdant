export const DEMO_WALLET_ADDRESS: `0x${string}` = '0xdemo0000000000000000000000000000000000001';

export function isDemoMode(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
}
