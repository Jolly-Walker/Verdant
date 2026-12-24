import { decodeErrorResult, isHex, parseAbi } from 'viem';

const ERROR_STRING_ABI = parseAbi(['error Error(string reason)']);

const NO_ALLOWANCE = 'Insufficient allowance for this transaction';
const LOW_HEALTH_FACTOR = 'Health factor too low after this action';
const ARITHMETIC = 'Arithmetic overflow/underflow';

const MESSAGE_BY_SELECTOR: Record<string, string> = {
  '0x13be252b': NO_ALLOWANCE,
  '0xf4844814': LOW_HEALTH_FACTOR,
  '0x4e487b71': ARITHMETIC,
};

const MESSAGE_BY_PHRASE = [
  { phrase: /health\s*factor|\bhf\b/i, message: LOW_HEALTH_FACTOR },
  { phrase: /insufficient allowance/i, message: NO_ALLOWANCE },
  { phrase: /overflow|underflow/i, message: ARITHMETIC },
];

/** Providers return a revert as encoded data or as plain text. */
export function decodeRevertReason(revert: string): string {
  if (!revert || revert === '0x') return 'Unknown execution failure';
  if (!isHex(revert)) {
    return MESSAGE_BY_PHRASE.find(({ phrase }) => phrase.test(revert))?.message ?? revert;
  }

  try {
    const { args } = decodeErrorResult({ abi: ERROR_STRING_ABI, data: revert });
    return decodeRevertReason(args[0]);
  } catch {
    const selector = revert.slice(0, 10).toLowerCase();
    return MESSAGE_BY_SELECTOR[selector] || `Execution failed (Error: ${selector})`;
  }
}
