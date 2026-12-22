export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Not valid hex on purpose, so a demo hash can never name a real transaction. */
export function demoTxHash(label: string): string {
  return `0xdemo${label.replace(/-/g, '')}${Date.now().toString(16)}`;
}
