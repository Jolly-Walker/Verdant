import { encodeFunctionData, erc4626Abi, type Hex } from 'viem';

export const depositCall = (assets: bigint, user: Hex) =>
  encodeFunctionData({ abi: erc4626Abi, functionName: 'deposit', args: [assets, user] });

export const withdrawCall = (assets: bigint, user: Hex) =>
  encodeFunctionData({ abi: erc4626Abi, functionName: 'withdraw', args: [assets, user, user] });

export const redeemCall = (shares: bigint, user: Hex) =>
  encodeFunctionData({ abi: erc4626Abi, functionName: 'redeem', args: [shares, user, user] });
