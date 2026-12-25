/** Changes are fractions: -0.26 is down 26%. */
export interface VaultHistory {
  /** How far back it goes, up to a year. */
  days: number;
  shareValueChange: number;
  shareValueChange30d: number | null;
  /** The largest fall from an earlier high, or 0. */
  worstFall: number;
  depositsChange90d: number | null;
}

export interface VaultFacts {
  source: string;
  token: string;
  /** In tokens. */
  deposits: number;
  history: VaultHistory | null;
  withdrawals: { kind: 'available'; amount: number } | { kind: 'trial'; worked: boolean };
  /** Shares of the deposits, largest first. A null collateral is money not lent out. */
  lentAgainst?: { collateral: string | null; share: number }[];
  runBy?: string;
  /** The share of the interest its manager keeps. */
  fee?: number;
  /** In Unix seconds. */
  openedAt?: number;
}
