export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const NOT_HEX_PREFIX = '0xdemo';

export function demoTxHash(label: string): string {
  return `${NOT_HEX_PREFIX}${label.replace(/-/g, '')}${Date.now().toString(16)}`;
}
