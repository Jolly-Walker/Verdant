/**
 * @vitest-environment jsdom
 */

import { useWallet as useSolanaWallet } from '@solana/wallet-adapter-react';
import { Connection, VersionedTransaction } from '@solana/web3.js';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSendTransaction, useSwitchChain } from 'wagmi';
import { getAccount, getPublicClient } from 'wagmi/actions';
import { PATCH } from '@/app/api/sequencer/plan/[planId]/step/[stepId]/route';
import { getSequencePlan, updateSequencePlanStep } from '@/lib/data/sequencePlans';
import {
  deserializeSequencePlan,
  deserializeSequenceStep,
  serializeSequencePlan,
} from '@/lib/sequencer/engine';
import { getPublicClient as getServerClient } from '@/lib/server/rpc';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type {
  BridgeAndDepositParams,
  SequencePlan,
  SerializedSequencePlan,
  SerializedSequenceStep,
} from '@/types/sequencer';
import { useSequencer } from '../useSequencer';
import { useWallet } from '../useWallet';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/data/sequencePlans', () => ({
  getSequencePlan: vi.fn(),
  updateSequencePlanStep: vi.fn(),
}));
vi.mock('@/lib/server/rpc', () => ({ getPublicClient: vi.fn() }));

// External I/O — no live network in tests.
vi.mock('@/lib/utils/fetch', () => ({
  fetchWithTimeout: vi.fn(),
}));

vi.mock('wagmi', () => ({
  useSendTransaction: vi.fn(),
  useSwitchChain: vi.fn(),
  useConfig: () => ({}),
}));

vi.mock('wagmi/actions', () => ({ getAccount: vi.fn(), getPublicClient: vi.fn() }));

vi.mock('@solana/wallet-adapter-react', () => ({
  useWallet: vi.fn(),
}));

vi.mock('@solana/web3.js', () => ({
  Connection: vi.fn(),
  VersionedTransaction: { deserialize: vi.fn() },
}));

// Sibling hooks: mock the wallet identity and the demo variant (IS_DEMO is
// false in tests, but the module is still imported at the top of useSequencer).
vi.mock('../useWallet', () => ({
  useWallet: vi.fn(),
}));

vi.mock('../useDemoSequencer', () => ({
  useDemoSequencer: vi.fn(),
}));

const WALLET = '0x1234567890123456789012345678901234567890';

const SERIALIZED_TX = {
  chainId: 42161,
  to: '0x000000000000000000000000000000000000dEaD',
  data: '0xdeadbeef',
  value: '1000000000000000000',
  gasLimit: '210000',
  description: 'Bridge USDC',
};

function makeSerializedStep(overrides: Partial<SerializedSequenceStep>): SerializedSequenceStep {
  return {
    id: 's1',
    label: 'Bridge',
    chain: 'arbitrum',
    status: 'pending',
    dependsOn: [],
    pluginId: 'across',
    buildParams: {
      action: 'supply',
      protocol: 'aave',
      chain: 'arbitrum',
      asset: 'USDC',
      amount: '1000000',
      userAddress: WALLET,
    },
    ...overrides,
  };
}

function makeSerializedPlan(
  stepOverrides: Partial<SerializedSequenceStep>[] = [{}, { id: 's2', dependsOn: ['s1'] }],
  planOverrides: Partial<SerializedSequencePlan> = {},
): SerializedSequencePlan {
  return {
    id: 'plan-1',
    walletAddress: WALLET,
    createdAt: '2026-07-11T00:00:00.000Z',
    status: 'draft',
    totalCostUsd: 12.5,
    description: 'Bridge & deposit',
    templateId: 'bridgeAndDeposit',
    steps: stepOverrides.map(makeSerializedStep),
    ...planOverrides,
  };
}

const BRIDGE_PARAMS: BridgeAndDepositParams = {
  asset: 'USDC',
  amount: '1000000',
  amountUsd: 1000,
  fromChain: 'ethereum',
  toChain: 'arbitrum',
  fromProtocol: 'wallet',
  toProtocol: 'aave',
  walletAddress: WALLET,
  slippagePercent: 0.5,
};

function jsonResponse(body: unknown, ok = true, status = ok ? 200 : 409): Response {
  // Minimal Response stand-in — the hook only reads .ok, .status and .json().
  return { ok, status, json: async () => body } as unknown as Response;
}

function lastFetchBody(callIndex: number): Record<string, unknown> {
  const init = vi.mocked(fetchWithTimeout).mock.calls[callIndex][1];
  return JSON.parse((init as RequestInit).body as string);
}

const sendTransactionAsync = vi.fn();
const signSolanaTransaction = vi.fn();
const switchChainAsync = vi.fn();
const waitForTransactionReceipt = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAccount).mockReturnValue({ chainId: 42161 } as ReturnType<typeof getAccount>);
  vi.mocked(getPublicClient).mockReturnValue({
    waitForTransactionReceipt,
  } as unknown as ReturnType<typeof getPublicClient>);
  waitForTransactionReceipt.mockImplementation(async ({ hash }) => ({
    status: 'success',
    transactionHash: hash,
  }));
  vi.mocked(useSwitchChain).mockReturnValue({
    switchChainAsync,
  } as unknown as ReturnType<typeof useSwitchChain>);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});

  vi.mocked(useWallet).mockReturnValue({
    address: WALLET,
  } as unknown as ReturnType<typeof useWallet>);
  vi.mocked(useSendTransaction).mockReturnValue({
    sendTransactionAsync,
  } as unknown as ReturnType<typeof useSendTransaction>);
  vi.mocked(useSolanaWallet).mockReturnValue({
    signTransaction: signSolanaTransaction,
  } as unknown as ReturnType<typeof useSolanaWallet>);
});

/** What the server has saved. */
let saved: SequencePlan;
const onChain = { getTransactionCount: vi.fn(), getCode: vi.fn(), getTransaction: vi.fn() };

/** The real step route over a plan in memory, so the hook meets the rules it will meet live. */
async function server(url: string, init?: RequestInit): Promise<Response> {
  if (init?.method !== 'PATCH') return Response.json({ plan: serializeSequencePlan(saved) });
  const stepId = url.split('/').pop() ?? '';
  return PATCH(new Request(`http://localhost${url}`, init), {
    params: { planId: 'plan-1', stepId },
  });
}

function startServer(plan: SerializedSequencePlan) {
  saved = deserializeSequencePlan(plan);
  vi.mocked(getSequencePlan).mockImplementation(async () => saved);
  vi.mocked(updateSequencePlanStep).mockImplementation(async (_plan, _step, steps, status) => {
    saved = { ...saved, steps, status };
    return true;
  });
  onChain.getTransactionCount.mockResolvedValue(5);
  vi.mocked(getServerClient).mockReturnValue(
    onChain as unknown as ReturnType<typeof getServerClient>,
  );
  vi.mocked(fetchWithTimeout).mockImplementation(server);
}

/** Renders the hook and seeds it with a deserialized plan via setPlan. */
function renderSeeded(serialized: SerializedSequencePlan = makeSerializedPlan()) {
  startServer(serialized);
  const rendered = renderHook(() => useSequencer());
  act(() => {
    rendered.result.current.setPlan(serialized);
  });
  return rendered;
}

describe('useSequencer — createPlan', () => {
  it('POSTs the template body and stores the deserialized plan', async () => {
    const serialized = makeSerializedPlan([
      { transactions: [{ unsignedTx: SERIALIZED_TX }] },
      { id: 's2', dependsOn: ['s1'] },
    ]);
    vi.mocked(fetchWithTimeout).mockResolvedValueOnce(jsonResponse({ plan: serialized }));

    const { result } = renderHook(() => useSequencer());

    let created: Awaited<ReturnType<typeof result.current.createPlan>> | undefined;
    await act(async () => {
      created = await result.current.createPlan('bridgeAndDeposit', BRIDGE_PARAMS);
    });

    expect(fetchWithTimeout).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetchWithTimeout).mock.calls[0][0]).toBe('/api/sequencer/plan');
    expect(lastFetchBody(0)).toEqual({
      templateId: 'bridgeAndDeposit',
      walletAddress: WALLET,
      params: BRIDGE_PARAMS,
    });

    // Deserialization: ISO date -> Date, string value/gasLimit -> BigInt.
    expect(result.current.plan?.id).toBe('plan-1');
    expect(result.current.plan?.createdAt).toBeInstanceOf(Date);
    expect(result.current.plan?.steps[0].transactions?.[0].unsignedTx.value).toBe(
      1000000000000000000n,
    );
    expect(result.current.plan?.steps[0].transactions?.[0].unsignedTx.gasLimit).toBe(210000n);
    expect(created).toBe(result.current.plan);

    // First dependency-free pending step is active.
    expect(result.current.currentStep?.id).toBe('s1');
  });

  it('sends customPlan (not params) for the custom template', async () => {
    const serialized = makeSerializedPlan();
    vi.mocked(fetchWithTimeout).mockResolvedValueOnce(jsonResponse({ plan: serialized }));

    const { result } = renderHook(() => useSequencer());
    const customPlan = { steps: [{ id: 's1' }] };
    await act(async () => {
      await result.current.createPlan('custom', { customPlan });
    });

    const body = lastFetchBody(0);
    expect(body.customPlan).toEqual(customPlan);
    expect(body.params).toBeUndefined();
  });

  it('rejects with the server error message and leaves plan null on API failure', async () => {
    vi.mocked(fetchWithTimeout).mockResolvedValueOnce(
      jsonResponse({ error: 'Invalid template params' }, false),
    );

    const { result } = renderHook(() => useSequencer());
    await act(async () => {
      await expect(result.current.createPlan('bridgeAndDeposit', BRIDGE_PARAMS)).rejects.toThrow(
        'Invalid template params',
      );
    });
    expect(result.current.plan).toBeNull();
  });

  it('rejects without fetching when the wallet is not connected', async () => {
    vi.mocked(useWallet).mockReturnValue({
      address: undefined,
    } as unknown as ReturnType<typeof useWallet>);

    const { result } = renderHook(() => useSequencer());
    await act(async () => {
      await expect(result.current.createPlan('bridgeAndDeposit', BRIDGE_PARAMS)).rejects.toThrow(
        'Wallet not connected',
      );
    });
    expect(fetchWithTimeout).not.toHaveBeenCalled();
  });

  it('wraps non-Error failures in a friendly network message', async () => {
    vi.mocked(fetchWithTimeout).mockRejectedValueOnce('socket hangup');

    const { result } = renderHook(() => useSequencer());
    await act(async () => {
      await expect(result.current.createPlan('bridgeAndDeposit', BRIDGE_PARAMS)).rejects.toThrow(
        'Network error — please check your connection and retry',
      );
    });
  });
});

describe('useSequencer — simulateStep (simulation gate)', () => {
  it('transitions pending -> simulating -> ready and deserializes the simulation result', async () => {
    const { result } = renderSeeded();

    let resolveSim: (r: Response) => void = () => {};
    vi.mocked(fetchWithTimeout).mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveSim = resolve;
      }),
    );

    let simPromise: Promise<unknown> = Promise.resolve();
    act(() => {
      simPromise = result.current.simulateStep('s1');
    });

    // In-flight: step is visibly simulating and the flag is up.
    expect(result.current.plan?.steps[0].status).toBe('simulating');
    expect(result.current.isSimulating).toBe(true);

    const updatedStep = makeSerializedStep({
      status: 'ready',
      transactions: [{ unsignedTx: SERIALIZED_TX }],
      simulation: {
        success: true,
        gasEstimate: '21000',
        gasCostUsd: 0.42,
        simulatedAt: '2026-07-11T00:01:00.000Z',
      },
    });
    await act(async () => {
      resolveSim(jsonResponse({ updatedStep }));
      await simPromise;
    });

    expect(vi.mocked(fetchWithTimeout).mock.calls[0][0]).toBe('/api/sequencer/simulate');
    expect(lastFetchBody(0)).toEqual({ planId: 'plan-1', stepId: 's1', walletAddress: WALLET });

    const step = result.current.plan?.steps[0];
    expect(step?.status).toBe('ready');
    expect(step?.simulation?.success).toBe(true);
    expect(step?.simulation?.gasEstimate).toBe(21000n);
    expect(step?.simulation?.simulatedAt).toBeInstanceOf(Date);
    expect(result.current.isSimulating).toBe(false);
    await expect(simPromise).resolves.toMatchObject({ success: true });
  });

  it('refuses to simulate a step whose dependencies are not confirmed', async () => {
    const { result } = renderSeeded();

    await act(async () => {
      await expect(result.current.simulateStep('s2')).rejects.toThrow(/unmet dependencies s1/);
    });
    expect(fetchWithTimeout).not.toHaveBeenCalled();
    expect(result.current.plan?.steps[1].status).toBe('pending');
  });

  it('marks the step failed and clears the flag when simulation errors', async () => {
    const { result } = renderSeeded();
    vi.mocked(fetchWithTimeout).mockResolvedValueOnce(
      jsonResponse({ error: 'execution reverted' }, false),
    );

    await act(async () => {
      await expect(result.current.simulateStep('s1')).rejects.toThrow('execution reverted');
    });

    expect(result.current.plan?.steps[0].status).toBe('failed');
    expect(result.current.isSimulating).toBe(false);
  });
});

it('forgets the last simulation when the next one fails', async () => {
  const { result } = renderSeeded(
    makeSerializedPlan([
      { status: 'ready', simulation: { success: true, simulatedAt: '2026-07-11T00:01:00.000Z' } },
    ]),
  );
  vi.mocked(fetchWithTimeout).mockRejectedValueOnce(new Error('offline'));
  await act(async () => {
    await expect(result.current.simulateStep('s1')).rejects.toThrow('offline');
  });
  expect(result.current.plan?.steps[0].status).toBe('failed');
  expect(result.current.plan?.steps[0].simulation).toBeUndefined();
});

it('takes what the server has when it says the step has moved on', async () => {
  const { result } = renderSeeded();
  saved = deserializeSequencePlan(makeSerializedPlan([{ status: 'confirmed' }, { id: 's2' }]));
  vi.mocked(fetchWithTimeout).mockResolvedValueOnce(jsonResponse({ error: 'Moved on' }, false));
  await act(async () => {
    await expect(result.current.simulateStep('s1')).rejects.toThrow('Moved on');
  });
  expect(result.current.plan?.steps.map((s) => s.status)).toEqual(['confirmed', 'pending']);
});

describe('useSequencer — executeStep', () => {
  const readyPlan = () =>
    makeSerializedPlan([
      {
        status: 'ready',
        transactions: [{ unsignedTx: SERIALIZED_TX }],
        simulation: { success: true, simulatedAt: '2026-07-11T00:01:00.000Z' },
      },
      { id: 's2', dependsOn: ['s1'] },
    ]);

  it('refuses a step that has not passed the simulation gate', async () => {
    const { result } = renderSeeded(); // s1 still 'pending'

    await act(async () => {
      await expect(result.current.executeStep('s1')).rejects.toThrow(
        'Step is not ready to execute',
      );
    });
    expect(fetchWithTimeout).not.toHaveBeenCalled();
    expect(sendTransactionAsync).not.toHaveBeenCalled();
  });

  it('refuses a step with unconfirmed dependencies', async () => {
    const { result } = renderSeeded();

    await act(async () => {
      await expect(result.current.executeStep('s2')).rejects.toThrow(/unmet dependencies s1/);
    });
    expect(sendTransactionAsync).not.toHaveBeenCalled();
  });

  it('PATCHes signing, sends the EVM tx, confirms, and unlocks the next step', async () => {
    const { result } = renderSeeded(readyPlan());
    sendTransactionAsync.mockResolvedValueOnce('0xtxhash');

    // Nothing is active while s1 awaits its signature.
    expect(result.current.currentStep).toBeNull();

    let txHash = '';
    await act(async () => {
      txHash = await result.current.executeStep('s1');
    });

    expect(txHash).toBe('0xtxhash');
    expect(sendTransactionAsync).toHaveBeenCalledWith({
      account: WALLET,
      to: SERIALIZED_TX.to,
      data: SERIALIZED_TX.data,
      value: 1000000000000000000n,
      chainId: 42161, // arbitrum
    });

    // DB updated before the wallet prompt, then after confirmation.
    const urls = vi.mocked(fetchWithTimeout).mock.calls.map((c) => c[0]);
    expect(urls).toEqual(Array(3).fill('/api/sequencer/plan/plan-1/step/s1'));
    expect(lastFetchBody(0)).toMatchObject({ status: 'signing', acknowledged: true });
    expect(lastFetchBody(1)).toMatchObject({ status: 'signing', txHash: '0xtxhash' });
    expect(lastFetchBody(2)).toMatchObject({
      status: 'confirmed',
      txHash: '0xtxhash',
    });

    const step = result.current.plan?.steps[0];
    expect(step?.status).toBe('confirmed');
    expect(step?.txHash).toBe('0xtxhash');

    // Only after on-chain confirmation does the dependent step become active.
    expect(result.current.currentStep?.id).toBe('s2');
  });

  it('ignores a second executeStep call while the first is in flight', async () => {
    const { result } = renderSeeded(readyPlan());

    let resolveTx: (hash: string) => void = () => {};
    sendTransactionAsync.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        resolveTx = resolve;
      }),
    );

    let first: Promise<string> = Promise.resolve('');
    let second: Promise<string> = Promise.resolve('');
    await act(async () => {
      first = result.current.executeStep('s1');
      second = result.current.executeStep('s1');
      await expect(second).resolves.toBe('');
    });

    await act(async () => {
      resolveTx('0xtxhash');
      await expect(first).resolves.toBe('0xtxhash');
    });

    expect(sendTransactionAsync).toHaveBeenCalledTimes(1);
  });

  it('reverts the step to ready when the user rejects the signature', async () => {
    const { result } = renderSeeded(readyPlan());
    sendTransactionAsync.mockRejectedValueOnce(new Error('User rejected the request'));

    await act(async () => {
      await expect(result.current.executeStep('s1')).rejects.toThrow(
        'Transaction cancelled by user',
      );
    });

    expect(result.current.plan?.steps[0].status).toBe('ready');
    // The revert is persisted to the DB too.
    const patchBodies = vi.mocked(fetchWithTimeout).mock.calls.map((_, i) => lastFetchBody(i));
    expect(patchBodies.at(-1)).toMatchObject({ status: 'ready' });
  });

  it('keeps a step from being offered again when the wallet’s answer was lost', async () => {
    const { result } = renderSeeded(readyPlan());
    sendTransactionAsync.mockRejectedValueOnce(new Error('request timed out'));

    await act(async () => {
      await expect(result.current.executeStep('s1')).rejects.toThrow('did not say whether it sent');
    });

    expect(result.current.plan?.steps[0].status).toBe('signing');
    await act(async () => {
      await expect(result.current.executeStep('s1')).rejects.toThrow('not ready');
    });
    expect(sendTransactionAsync).toHaveBeenCalledTimes(1);
  });

  it('never asks the wallet when the signing PATCH fails', async () => {
    const { result } = renderSeeded(readyPlan());
    vi.mocked(fetchWithTimeout).mockResolvedValueOnce(
      jsonResponse({ error: 'step moved on' }, false),
    );

    await act(async () => {
      await expect(result.current.executeStep('s1')).rejects.toThrow('step moved on');
    });

    // The wallet is never prompted, the step returns to 'ready', and the
    // generic catch must not overwrite that with a 'failed' PATCH.
    expect(sendTransactionAsync).not.toHaveBeenCalled();
    expect(result.current.plan?.steps[0].status).toBe('ready');
  });

  it('waits to be checked again when a mined transaction could not be saved', async () => {
    const { result } = renderSeeded(readyPlan());
    vi.mocked(fetchWithTimeout)
      .mockImplementationOnce(server) // signing PATCH
      .mockImplementationOnce(server) // hash PATCH
      .mockResolvedValueOnce(jsonResponse({}, false, 400)); // confirm PATCH
    sendTransactionAsync.mockResolvedValueOnce('0xtxhash');

    await act(async () => {
      await expect(result.current.executeStep('s1')).rejects.toThrow(
        /Transaction successful on-chain/,
      );
    });
    // Not moved on here, or the next simulation would start before the server knows.
    expect(result.current.plan?.steps[0].status).toBe('signing');

    await act(async () => {
      await result.current.resumeStep('s1');
    });
    expect(result.current.plan?.steps[0]).toMatchObject({
      status: 'confirmed',
      txHash: '0xtxhash',
    });
    expect(sendTransactionAsync).toHaveBeenCalledTimes(1);
  });

  it('shows a mined transaction only once the server has saved it', async () => {
    const { result } = renderSeeded(readyPlan());
    sendTransactionAsync.mockResolvedValueOnce('0xtxhash');
    let save: () => void = () => {};
    const isSaving = new Promise<void>((resolve) => {
      save = resolve;
    });
    vi.mocked(fetchWithTimeout).mockImplementation(async (url, init) => {
      if (String(init?.body).includes('"confirmed"')) await isSaving;
      return server(url, init);
    });

    let done: Promise<string> = Promise.resolve('');
    await act(async () => {
      done = result.current.executeStep('s1');
      await vi.waitFor(() => expect(lastFetchBody(2)).toMatchObject({ status: 'confirmed' }));
    });
    // The next step would start its simulation here, and the server would refuse it.
    expect(result.current.plan?.steps[0].status).toBe('signing');
    expect(result.current.currentStep).toBeNull();

    save();
    await act(async () => {
      await done;
    });
    expect(result.current.currentStep?.id).toBe('s2');
    expect(saved.steps[0].status).toBe('confirmed');
  });

  it('signs and broadcasts through the Solana wallet for solana steps', async () => {
    const solanaPlan = makeSerializedPlan([
      {
        chain: 'solana',
        status: 'ready',
        transactions: [
          {
            unsignedTx: {
              ...SERIALIZED_TX,
              chainId: 'solana-mainnet',
              data: Buffer.from([1, 2, 3]).toString('base64'),
            },
          },
        ],
        simulation: { success: true, simulatedAt: '2026-07-11T00:01:00.000Z' },
      },
    ]);
    const { result } = renderSeeded(solanaPlan);

    const fakeUnsigned = { kind: 'versioned-tx' };
    vi.mocked(VersionedTransaction.deserialize).mockReturnValueOnce(
      fakeUnsigned as unknown as VersionedTransaction,
    );
    const signedBytes = new Uint8Array([9, 9, 9]);
    signSolanaTransaction.mockResolvedValueOnce({ serialize: () => signedBytes });
    const sendRawTransaction = vi.fn().mockResolvedValueOnce('solTxHash');
    const confirmTransaction = vi.fn().mockResolvedValueOnce({ value: { err: null } });
    // Regular function (not arrow) so the mocked class can be `new`-ed.
    vi.mocked(Connection).mockImplementation(function connectionStub() {
      return { sendRawTransaction, confirmTransaction } as unknown as Connection;
    });

    let txHash = '';
    await act(async () => {
      txHash = await result.current.executeStep('s1');
    });

    expect(txHash).toBe('solTxHash');
    expect(signSolanaTransaction).toHaveBeenCalledWith(fakeUnsigned);
    expect(sendRawTransaction).toHaveBeenCalledWith(signedBytes);
    expect(confirmTransaction).toHaveBeenCalledWith('solTxHash');
    expect(sendTransactionAsync).not.toHaveBeenCalled();
    expect(result.current.plan?.steps[0].status).toBe('confirmed');
  });
});

describe('useSequencer — a step with several transactions', () => {
  const APPROVE = { ...SERIALIZED_TX, data: '0x095ea7b3', value: '0', description: 'Approve' };
  const SUPPLY = { ...SERIALIZED_TX, data: '0x617ba037', value: '0', description: 'Supply' };
  const simulation = { success: true, simulatedAt: '2026-07-11T00:01:00.000Z' };
  const steps = (overrides: Partial<SerializedSequenceStep> = {}) =>
    makeSerializedPlan([
      {
        status: 'ready',
        simulation,
        transactions: [{ unsignedTx: APPROVE }, { unsignedTx: SUPPLY }],
        ...overrides,
      },
      { id: 's2', dependsOn: ['s1'] },
    ]);

  it('signs the approval, simulates again, then signs the deposit', async () => {
    const { result } = renderSeeded(steps());
    sendTransactionAsync.mockResolvedValueOnce('0xapprove').mockResolvedValueOnce('0xsupply');

    await act(async () => {
      await result.current.executeStep('s1');
    });
    expect(result.current.plan?.steps[0].status).toBe('pending');
    expect(result.current.currentStep?.id).toBe('s1');

    const updatedStep = makeSerializedStep({
      status: 'ready',
      simulation,
      transactions: [
        { unsignedTx: APPROVE, txHash: '0xapprove', confirmed: true },
        { unsignedTx: SUPPLY },
      ],
    });
    saved = { ...saved, steps: [deserializeSequenceStep(updatedStep), saved.steps[1]] };
    vi.mocked(fetchWithTimeout).mockResolvedValueOnce(jsonResponse({ updatedStep }));
    await act(async () => {
      await result.current.simulateStep('s1');
    });
    await act(async () => {
      await result.current.executeStep('s1');
    });
    expect(sendTransactionAsync.mock.calls.map(([tx]) => tx.data)).toEqual([
      APPROVE.data,
      SUPPLY.data,
    ]);
    expect(result.current.plan?.steps[0].status).toBe('confirmed');
    expect(result.current.currentStep?.id).toBe('s2');
  });

  it('waits for a transaction sent before a reload, and sends nothing', async () => {
    const { result } = renderSeeded(
      steps({
        status: 'signing',
        transactions: [
          { unsignedTx: APPROVE, txHash: '0xapprove', confirmed: true },
          { unsignedTx: SUPPLY, txHash: '0xsupply' },
        ],
      }),
    );
    await act(async () => {
      await result.current.resumeStep('s1');
    });
    expect(waitForTransactionReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ hash: '0xsupply' }),
    );
    expect(sendTransactionAsync).not.toHaveBeenCalled();
    expect(result.current.plan?.steps[0].status).toBe('confirmed');
  });

  it('fails a transaction that reverted on-chain, and keeps the approval', async () => {
    const { result } = renderSeeded(
      steps({
        transactions: [
          { unsignedTx: APPROVE, txHash: '0xapprove', confirmed: true },
          { unsignedTx: SUPPLY },
        ],
      }),
    );
    sendTransactionAsync.mockResolvedValueOnce('0xsupply');
    waitForTransactionReceipt.mockResolvedValueOnce({ status: 'reverted' });
    await act(async () => {
      await expect(result.current.executeStep('s1')).rejects.toThrow('failed on-chain');
    });
    const step = result.current.plan?.steps[0];
    expect(step?.status).toBe('failed');
    expect(step?.transactions?.map((t) => t.txHash)).toEqual(['0xapprove', undefined]);
    expect(result.current.currentStep?.id).not.toBe('s2');
  });

  it('stays signing while the receipt cannot be read', async () => {
    const { result } = renderSeeded(steps());
    sendTransactionAsync.mockResolvedValueOnce('0xapprove');
    waitForTransactionReceipt.mockRejectedValueOnce(new Error('timeout'));
    await act(async () => {
      await expect(result.current.executeStep('s1')).rejects.toThrow('not confirmed yet');
    });
    expect(result.current.plan?.steps[0]).toMatchObject({
      status: 'signing',
      transactions: [{ txHash: '0xapprove' }, {}],
    });
  });

  it('saves a hash again when the server could not be reached', async () => {
    const { result } = renderSeeded(steps());
    vi.mocked(fetchWithTimeout)
      .mockImplementationOnce(server)
      .mockRejectedValueOnce(new Error('offline'));
    sendTransactionAsync.mockResolvedValueOnce('0xapprove');
    await act(async () => {
      await result.current.executeStep('s1');
    });
    expect(lastFetchBody(1)).toEqual(lastFetchBody(2));
    expect(lastFetchBody(2)).toMatchObject({ status: 'signing', txHash: '0xapprove' });
  });

  /** The server asked the wallet at nonce 5, and the answer was lost. */
  const lost = () =>
    steps({ status: 'signing', transactions: [{ unsignedTx: APPROVE, nonce: 5 }] });
  const other = { from: WALLET, to: WALLET, input: '0x', value: 0n, nonce: 5, blockNumber: 9n };

  it('starts over only once the server agrees that nothing was sent', async () => {
    const { result } = renderSeeded(lost());
    onChain.getTransactionCount.mockResolvedValue(6);
    await act(async () => {
      await expect(result.current.recoverStep('s1')).rejects.toThrow('cannot rule out');
    });
    expect(result.current.plan?.steps[0].status).toBe('signing');

    onChain.getTransactionCount.mockResolvedValue(5);
    await act(async () => {
      await result.current.recoverStep('s1');
    });
    expect(result.current.plan?.steps[0].status).toBe('pending');
    expect(sendTransactionAsync).not.toHaveBeenCalled();
  });

  it('has a pasted hash checked before it waits for it', async () => {
    const { result } = renderSeeded(lost());
    onChain.getTransaction.mockResolvedValue({
      ...other,
      to: APPROVE.to,
      input: APPROVE.data,
    });
    await act(async () => {
      await result.current.recoverStep('s1', '0xfound');
    });
    expect(lastFetchBody(0)).toMatchObject({ status: 'signing', txHash: '0xfound', verify: true });
    expect(result.current.plan?.steps[0]).toMatchObject({ status: 'confirmed', txHash: '0xfound' });
  });

  it('frees a step whose transaction was cancelled, and waits for nothing', async () => {
    const { result } = renderSeeded(lost());
    onChain.getTransaction.mockResolvedValue(other);
    onChain.getTransactionCount.mockResolvedValue(6);
    await act(async () => {
      await expect(result.current.recoverStep('s1', '0xcancel')).rejects.toThrow(
        'this step sent nothing',
      );
    });
    expect(result.current.plan?.steps[0].status).toBe('failed');
    expect(waitForTransactionReceipt).not.toHaveBeenCalled();
  });

  it('takes over what another tab has already sent, instead of failing the step', async () => {
    const { result } = renderSeeded(steps());
    saved = deserializeSequencePlan(
      steps({ status: 'signing', transactions: [{ unsignedTx: APPROVE, txHash: '0xother' }] }),
    );
    await act(async () => {
      await expect(result.current.executeStep('s1')).rejects.toThrow('Invalid status transition');
    });
    expect(result.current.plan?.steps[0]).toMatchObject({
      status: 'signing',
      transactions: [{ txHash: '0xother' }],
    });
    expect(sendTransactionAsync).not.toHaveBeenCalled();
  });
});

describe('useSequencer — network switch', () => {
  const onBase = () =>
    makeSerializedPlan([
      {
        chain: 'base',
        status: 'ready',
        transactions: [{ unsignedTx: { ...SERIALIZED_TX, chainId: 8453 } }],
        simulation: { success: true, simulatedAt: '2026-07-11T00:01:00.000Z' },
      },
    ]);

  it('asks for the switch before the wallet is asked to sign', async () => {
    const { result } = renderSeeded(onBase());
    sendTransactionAsync.mockResolvedValueOnce('0xtxhash');
    await act(async () => {
      await result.current.executeStep('s1');
    });
    expect(switchChainAsync).toHaveBeenCalledWith({ chainId: 8453 });
    expect(switchChainAsync.mock.invocationCallOrder[0]).toBeLessThan(
      sendTransactionAsync.mock.invocationCallOrder[0],
    );
  });

  it('leaves the step ready when the switch is refused', async () => {
    const { result } = renderSeeded(onBase());
    switchChainAsync.mockRejectedValueOnce(Object.assign(new Error('no'), { code: 4001 }));
    await act(async () => {
      await expect(result.current.executeStep('s1')).rejects.toThrow('Nothing was sent');
    });
    expect(result.current.plan?.steps[0].status).toBe('ready');
    expect(fetchWithTimeout).not.toHaveBeenCalled();
    expect(sendTransactionAsync).not.toHaveBeenCalled();
  });
});

describe('useSequencer — completeBridge', () => {
  it('unlocks the next step only once the arrival is saved', async () => {
    const { result } = renderSeeded(
      makeSerializedPlan([
        { status: 'bridging', txHash: '0xsent' },
        { id: 's2', dependsOn: ['s1'] },
      ]),
    );
    expect(result.current.currentStep).toBeNull();
    vi.mocked(fetchWithTimeout).mockResolvedValueOnce(jsonResponse({}, false));
    await act(async () => {
      await expect(result.current.completeBridge('s1')).rejects.toThrow('Your funds arrived');
    });
    expect(result.current.plan?.steps[0].status).toBe('bridging');

    await act(async () => {
      await result.current.completeBridge('s1');
    });
    expect(result.current.plan?.steps[0]).toMatchObject({ status: 'confirmed', txHash: '0xsent' });
    expect(result.current.currentStep?.id).toBe('s2');
  });
});

describe('useSequencer — setPlan, reset', () => {
  it('setPlan deserializes serialized plans, passes live plans through, and reset clears', () => {
    const { result } = renderHook(() => useSequencer());

    act(() => {
      result.current.setPlan(
        makeSerializedPlan([{ transactions: [{ unsignedTx: SERIALIZED_TX }] }]),
      );
    });
    expect(result.current.plan?.createdAt).toBeInstanceOf(Date);
    expect(result.current.plan?.steps[0].transactions?.[0].unsignedTx.value).toBe(
      1000000000000000000n,
    );

    const livePlan = result.current.plan;
    act(() => {
      result.current.setPlan(livePlan);
    });
    expect(result.current.plan).toBe(livePlan);

    act(() => {
      result.current.reset();
    });
    expect(result.current.plan).toBeNull();
  });
});
