# Verdant product specification

What Verdant must do, and must not do. Types, routes, tables, components and settings are defined in the code and are not repeated here.

## Product

Verdant is a discretionary multi-chain DeFi portfolio manager for power users managing $100K to $10M. It shows every position a wallet holds, and lets the user build and run sequences of transactions, such as unwinding an Aave loop, bridging the proceeds and depositing them on another chain. The full cost is shown first.

The user keeps custody and makes every decision. Verdant builds, simulates and orders transactions. The user signs each one.

## Principles

- **No contracts of our own.** Every on-chain call uses a protocol's official, audited ABI.
- **One signature at a time.** A step unlocks only after the one before it is confirmed on-chain. Nothing is batched.
- **Simulate before every signature.** The sign button never appears for a transaction that failed simulation. A failure shows the reason in plain English.
- **Keys stay on the server.** Third-party calls that need a key go through our API routes.
- **Integrations are plugins.** A chain, protocol, bridge or swap aggregator is one plugin and one registry line.

## Networks and wallets

Ethereum, Arbitrum, Base and Solana. On Solana we show token balances only.

A user may connect an EVM wallet and a Solana wallet together, and the dashboard shows both. MetaMask, WalletConnect, Ledger and Phantom must work. Rabby, Coinbase Wallet and Solflare should.

## Positions

The dashboard shows wallet tokens, supplies, borrows, Pendle PT and Pendle YT. Liquidity positions, stakes and farms are not covered yet.

- A borrow shows its debt, rate, health factor and distance to liquidation, with a warning when the health factor is below 1.5.
- A Pendle position shows its rate and maturity date.
- Zerion gives the first view of a wallet. Protocol plugins add what it lacks, and a position found by both is shown once.

## Protocols

| Protocol | Chains | Positions |
|---|---|---|
| Aave V3 | Ethereum, Arbitrum, Base | supply, borrow |
| Morpho | Ethereum, Arbitrum, Base | supply |
| Pendle | Ethereum, Arbitrum | PT, YT |
| Euler | Ethereum | supply, borrow. Withheld in live mode until its vaults can be verified |
| Checked vaults | Ethereum, Base | supply |

## Checked vaults

Verdant can deposit into a third-party ERC-4626 vault only if it is on the fixed list in
`constants/vaults.ts`. A person checks a vault's address, token and history before adding it. A listed
vault is offered only while all of these hold (`lib/server/vaultChecks.ts`):

- its `asset()` is the token Verdant expects
- a simulated deposit of $10K succeeds, which covers deposit caps and pauses
- a simulated withdrawal by a large existing holder pays out in full. A call that succeeds but sends
  nothing, as with a queue, does not count
- it holds at least $5M and has a full year of history
- its deposits have not fallen by more than 25% in 30 days
- its share value has not fallen between any two of the past year's 30-day samples

A check that cannot run counts as failed. The checks run again when a deposit is simulated and
once more just before the wallet is asked. They never hold up a withdrawal. To stop offering a vault,
mark it `closed` rather than remove it, so people in it can still withdraw.

Vaults are listed by name after the lending markets, never ranked or recommended. Each shows how its
share value (30 days) and deposits (90 days) moved, beside its rate.

## Sequences

| Template | Steps |
|---|---|
| Bridge & Deposit | bridge, deposit |
| Cross-chain Rebalance | withdraw, bridge, deposit |
| Aave Repay & Withdraw | repay, withdraw |
| De-leverage Aave Loop | repay and withdraw, repeated until unwound |
| Exit Pendle PT | redeem, bridge if needed, deposit |

The user can also build a sequence step by step.

- **De-leverage** repays from the wallet and never swaps. When debt and collateral are the same token, each withdrawal pays for the next repayment, and the dialog starts at the fewest cycles the wallet can fund. When they differ, the wallet needs the whole debt whatever the number of cycles, and the dialog says so. No cycle may bring the health factor under the safety floor.
- **A step can hold several transactions**, such as an approval and a supply. What is left of a step is simulated together, in order. The step is confirmed only when its last transaction is mined and, for a bridge, the funds have arrived.
- **Nothing mined is ever offered again.** A reload resumes from what the server recorded. Reporting the same event twice changes nothing.
- **A lost wallet answer is settled before retrying.** The step is offered again only once the server has checked that the wallet's nonce has not moved, or it resumes from a hash the server has matched to the step.
- **The wallet switches network before a step counts as signing.**
- **A failed step stops the sequence** and shows the reason and what the user can do.

## Bridges

Every bridge that can carry the route is quoted at once. Quotes are sorted by what arrives after fees, and the best one is selected. The user can choose another. A bridge that cannot carry a step through to delivery is not offered.

## Costs

The cost of the whole sequence is shown before the first signature: gas, bridge fees and slippage for each step, the total, the current and target rates, and when the move breaks even.

| Condition | Warning Text | Severity |
|---|---|---|
| Bridge fee > 0.5% of tx value | "Bridge fee is {X}% of transaction" | amber |
| Slippage > 0.5% | "Estimated slippage is {X}%" | amber |
| Break-even > 30 days | "You need {X} days to recover switching costs" | amber |
| Pendle PT maturity < 30 days | "PT matures in {X} days" | red |
| Target protocol utilisation > 90% | "Pool is {X}% utilised — withdraw may be slow" | red |
| Aave health factor would drop below 1.5 | "This sequence brings health factor to {X}" | red |
| Bridge quote expired | "Quotes have expired. Please refresh." | red |

## Errors

Every error says what happened and what to do next, and never blocks the rest of the page.

| Scenario | Message | Action |
|---|---|---|
| Zerion API unavailable | "Could not load positions. Using cached data from {time}." | Show cached; retry button |
| Bridge quote fetch failed | "Could not get bridge quote. Network may be congested." | Retry button |
| Bridge tx rejected by user | "Transaction cancelled." | Return to cost preview |
| Bridge stuck / timeout | "Bridge is taking longer than expected." | Link to bridge status page |
| Simulation failed | "This transaction would fail: {revertReason}" | Show error; edit params option |
| Deposit tx rejected by user | "Transaction cancelled." | Return to step |
| Aave health factor warning | "This action brings your health factor to {X}. Liquidation risk." | Require checkbox confirmation |
| Pendle maturity warning | "This PT matures in {X} days. Ensure you can exit before maturity." | Require checkbox |
| Solana wallet not connected | "Connect a Solana wallet to see Solana positions." | Connect button |
| Unsupported chain | "Switch to Ethereum, Arbitrum, or Base to continue." | Switch network button |
| Amount below minimum | "Minimum transaction is $1 to cover fees." | Inline validation |
| Quote expired | "Quotes have expired. Please refresh before signing." | Disable sign; refresh button |
| Bridge quote: no route | "No bridge supports this route for {token}. Try USDC instead." | Suggest alternative |

## Security

- Never request, store or log private keys or seed phrases.
- Never hold user funds in an address or contract that Verdant controls.
- Never send a transaction without an explicit wallet signature.
- Validate every input on the server.
- Limit each IP to 60 requests a minute for positions, and 10 a minute for simulation and for creating plans.
- Ask for explicit confirmation before an action that takes the health factor below 1.5, and before entering a Pendle PT that matures within 30 days.

## Out of scope

The following are explicitly out of scope for this phase:

- Vault smart contracts of Verdant's own, or LP deposit infrastructure
- Deposits into ERC-4626 vaults that are not on the checked list (see Checked vaults)
- Autonomous rebalancing without user confirmation
- Social features or copy trading
- Token launch or governance
- Admin dashboard or analytics
- Email or push notifications
- iOS or Android mobile app
- Solana DeFi protocol positions (Kamino, MarginFi, Raydium) — infrastructure built, protocols post-milestone
- EVM chains other than Ethereum, Arbitrum, Base
- Yield strategy recommendations or rankings
- Own price oracle or indexer
- NFTs or non-yield assets
- Subscription billing or paywalled features
- KYC or access control whitelisting
- Custom receiver contracts for atomic cross-chain execution

## Open before launch

- Run every bridge, protocol and swap integration with real keys and small amounts.
- Test MetaMask, Phantom and Ledger on mainnet with a real sequence.
- Test the shared rate-limit store against a real Upstash instance.
- Size the deposit after a Pendle redemption from what was received. Today it uses an estimate made when the plan is created.
- Decide what auto-compound is. Today the switch saves a preference and nothing acts on it. Running it unattended would break the rule that every transaction needs a wallet signature.
- Build the risk confirmations listed under Security. Today the app only warns.
- Add error pages, so that one failure cannot take down the whole app.
- Add terms of service and a disclaimer, required before first use.
- Complete a security review, including a check that no key reaches the browser.
