# Investor demo runbook

How to run Verdant in demo mode, what to show, and what to avoid. Demo mode uses a sample portfolio and simulates every transaction. No wallet, database or API key is needed.

## Before the meeting

Present from a production build. First page loads on the dev server took 10 to 15 seconds.

From `frontend/`:

```bash
bun install --frozen-lockfile
NEXT_PUBLIC_DEMO_MODE=true bun run build
NEXT_PUBLIC_DEMO_MODE=true bun run start
```

The flag is read at build time, so a build made without it is not a demo build.

1. Open `http://localhost:3000` in a new browser window.
2. Walk the main flow once, so every page has loaded.
3. Close the tab and open a new one. Plans and claims are kept per tab, so a new tab starts clean.
4. Keep developer tools closed. The wallet service logs errors for addresses it does not know. They do not affect the page.

## Main flow

1. **Landing page.** Choose "Open the demo dashboard".
2. **Dashboard.** Net value is $391,000: $433,000 of assets less $42,000 of debt. $87 of rewards can be claimed.
3. **Build a sequence.** On the Aave USDC position on Arbitrum, choose "Sequence". On a phone, tap the position first. Add these steps:
   1. Withdraw, then confirm.
   2. Bridge. Set "To Chain" to **Base** first, because it opens on Ethereum. Then choose Across ($0.90).
   3. Deposit into Morpho Gauntlet USDC.
4. **Execute.** The plan page shows one step at a time and a total cost of $3.50, which breaks even in about 7 hours. After costs the move is $387 ahead in 1 month, $1,167 in 3 and $4,677 in 12, at the sample rates.
5. **Sign each step.** The bridge step offers a quote. Choose "Approve & Bridge 180,000 USDC".
6. **Sequence complete.** The page says that every step was simulated.

## If there is time

- **De-leverage:** open the USDC loan on Ethereum and choose "De-leverage". It repays 42,000 USDC and withdraws 28.13 WETH. The dialog shows about 15.69 WETH, which is what remains after the debt. Someone may ask where the USDC comes from, because the portfolio holds none on Ethereum.
- **Repay the loan:** choose "Repay" on the same loan and open the Source card. Type **42003.40**, without a comma, then choose "Choose next action". Add Withdraw, Bridge to Ethereum with Across, and Repay, then select the Aave V3 USDC debt. The $3.40 bridge fee comes out of the amount, so exactly 42,000 arrives. The default amount leaves $3.40 owing.
- **Harvest:** choose "Harvest $87" beside the net value, or "Claim rewards" on the Harvest page. The claim then disappears from both pages.
- **Refresh during a plan:** the plan comes back at the same step. Do not refresh while a bridge is in progress, because it asks you to approve the bridge again.

## What to avoid

| Avoid | Why | Instead |
|---|---|---|
| Changing a bridge or swap and clicking another card | The form forgets a choice that was not confirmed | Pick the quote, or choose "Confirm Swap", first |
| Reopening a bridge or swap and confirming it again | The steps after it are removed | Reopen a step only to change it |
| A part repayment with Repay & Withdraw | It frees as much collateral as the safety limit allows, which leaves the loan close to that limit | Repay the full loan with 42,003.40 |
| Switching to a dearer bridge on the plan page | Later steps keep the amounts planned for the first route | Choose the route in the builder |
| Opening a form on the Sequences page | The forms start with placeholder amounts, and the transfer forms do not check that you hold the funds | Show the cards only, and start sequences from the dashboard |
| Ending on Repay & Withdraw | Execute stays disabled | Add a deposit after it |
| Depositing ETH, or swapping to USDT and depositing | There is no market for them in the builder | Swap to WETH or USDC first |
| Pointing at dashboard balances after a sequence | They do not change in demo mode | Finish on the completion page |

## What not to claim

- **Bridge quotes in the builder are samples**, even outside demo mode. They are labelled "Sample quote".
- **Swap prices and gas costs in the demo are estimates**, not live figures.
- **Do not switch to a real wallet.** Live mode has known problems with amounts in the sequence form, and it has not been tested with real wallets.
