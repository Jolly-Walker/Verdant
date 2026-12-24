import { describe, expect, it } from 'vitest';
import type { SequencePlan, SequenceStep, StepStatus } from '@/types/sequencer';
import type { ChainId } from '@/types/shared';
import {
  applyStepUpdate,
  canExecuteStep,
  canSimulateStep,
  computePlanStatus,
  currentTransaction,
  deserializeSequencePlan,
  getActiveStep,
  isRouteExpired,
  recordBroadcast,
  recordMined,
  recordVoided,
  serializeSequencePlan,
  validatePlan,
} from '../engine';

const createBasePlan = (): SequencePlan => ({
  id: '1',
  walletAddress: '0x123',
  createdAt: new Date('2026-05-17T00:00:00.000Z'),
  steps: [],
  status: 'draft',
  totalCostUsd: 0,
  description: 'Test Plan',
});

const createStep = (id: string, status: StepStatus, dependsOn: string[] = []): SequenceStep => ({
  id,
  label: `Step ${id}`,
  chain: 'ethereum',
  status,
  dependsOn,
  pluginId: 'aave',
  buildParams: {
    action: 'supply',
    protocol: 'aave',
    chain: 'ethereum',
    asset: 'USDC',
    amount: '100',
    userAddress: '0x123',
  },
  transactions: [
    {
      unsignedTx: {
        chainId: 'ethereum',
        to: '0xTo',
        data: '0xData',
        value: 1000000000000000000n, // 1 ETH
        description: 'Test Tx',
      },
    },
  ],
});

describe('Sequencer Engine', () => {
  describe('a step with several transactions', () => {
    const approveThenSupply = (): SequenceStep => {
      const step = createStep('1', 'signing');
      const [{ unsignedTx }] = step.transactions ?? [];
      step.simulation = { success: true, simulatedAt: new Date() };
      step.transactions = [
        { unsignedTx: { ...unsignedTx, description: 'Approve' } },
        { unsignedTx: { ...unsignedTx, description: 'Supply' } },
      ];
      return step;
    };

    it('goes back to be simulated until its last transaction is mined', () => {
      let step = approveThenSupply();
      step = { ...step, ...recordMined(step, '0xa') };
      expect(step.status).toBe('pending');
      expect(step.simulation).toBeUndefined();
      expect(step.txHash).toBeUndefined();
      expect(currentTransaction(step)?.unsignedTx.description).toBe('Supply');

      step = { ...step, status: 'signing', ...recordMined(step, '0xb') };
      expect(step.status).toBe('confirmed');
      expect(step.txHash).toBe('0xb');
      expect(step.transactions?.map((t) => t.txHash)).toEqual(['0xa', '0xb']);
      expect(currentTransaction(step)).toBeUndefined();
    });

    it('offers a transaction that did nothing again, and keeps the ones that were mined', () => {
      let step = approveThenSupply();
      step = { ...step, ...recordMined(step, '0xa') };
      step = { ...step, ...recordBroadcast(step, '0xb') };
      expect(currentTransaction(step)?.txHash).toBe('0xb');
      step = { ...step, ...recordVoided(step) };
      expect(step.status).toBe('failed');
      expect(step.transactions?.map((t) => t.txHash)).toEqual(['0xa', undefined]);
    });

    it('sends a bridge step on to wait for delivery, with the route it was signed for', () => {
      const step: SequenceStep = {
        ...createStep('1', 'signing'),
        pluginId: 'layerzero',
        buildParams: {
          fromChain: 'arbitrum',
          toChain: 'base',
          token: 'USDC',
          amount: '1',
          recipientAddress: '0x123',
          slippagePercent: 0.5,
        },
        route: {
          bridgeId: 'across',
          feeUsd: 0.9,
          estimatedTimeSeconds: 30,
          expiresAt: '2026-05-17T00:01:30.000Z',
        },
      };
      expect(recordMined(step, '0xa')).toMatchObject({
        status: 'bridging',
        txHash: '0xa',
        pluginId: 'across',
        buildParams: { feeUsd: 0.9 },
      });
      expect(isRouteExpired(step, Date.parse('2026-05-17T00:01:29.000Z'))).toBe(false);
      expect(isRouteExpired(step, Date.parse('2026-05-17T00:01:30.000Z'))).toBe(true);
    });
  });

  describe('Serialization', () => {
    it('correctly serializes and deserializes a plan with BigInts and Dates', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'pending')];
      plan.steps[0].simulation = {
        success: true,
        gasEstimate: 21000n,
        gasCostUsd: 0.5,
        simulatedAt: new Date('2026-05-17T01:00:00.000Z'),
      };

      const serialized = serializeSequencePlan(plan);

      // Check serialization
      expect(typeof serialized.createdAt).toBe('string');
      expect(typeof serialized.steps[0].transactions?.[0].unsignedTx.value).toBe('string');
      expect(serialized.steps[0].transactions?.[0].unsignedTx.value).toBe('1000000000000000000');
      expect(typeof serialized.steps[0].simulation?.gasEstimate).toBe('string');
      expect(serialized.steps[0].simulation?.gasEstimate).toBe('21000');
      expect(typeof serialized.steps[0].simulation?.simulatedAt).toBe('string');

      // Check deserialization
      const deserialized = deserializeSequencePlan(serialized);
      expect(deserialized.createdAt).toBeInstanceOf(Date);
      expect(deserialized.createdAt.toISOString()).toBe('2026-05-17T00:00:00.000Z');
      expect(typeof deserialized.steps[0].transactions?.[0].unsignedTx.value).toBe('bigint');
      expect(deserialized.steps[0].transactions?.[0].unsignedTx.value).toBe(1000000000000000000n);
      expect(typeof deserialized.steps[0].simulation?.gasEstimate).toBe('bigint');
      expect(deserialized.steps[0].simulation?.gasEstimate).toBe(21000n);
      expect(deserialized.steps[0].simulation?.simulatedAt).toBeInstanceOf(Date);
      expect(deserialized.steps[0].simulation?.simulatedAt.toISOString()).toBe(
        '2026-05-17T01:00:00.000Z',
      );
    });
  });

  describe('getActiveStep', () => {
    it('returns the first pending step with no dependencies', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'pending')];
      const active = getActiveStep(plan);
      expect(active?.id).toBe('1');
    });

    it('returns null if all steps are confirmed', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'confirmed')];
      const active = getActiveStep(plan);
      expect(active).toBeNull();
    });

    it('returns step whose dependencies are confirmed', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'confirmed'), createStep('2', 'pending', ['1'])];
      const active = getActiveStep(plan);
      expect(active?.id).toBe('2');
    });

    it('does not return step if dependencies are not confirmed', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'pending'), createStep('2', 'pending', ['1'])];
      // Active should be 1, because its dependencies are empty (all confirmed)
      const active = getActiveStep(plan);
      expect(active?.id).toBe('1');
    });
  });

  describe('canSimulateStep', () => {
    it('returns true if step is pending and dependencies are confirmed', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'confirmed'), createStep('2', 'pending', ['1'])];
      expect(canSimulateStep(plan, '2')).toBe(true);
    });

    it('returns false if step is not pending', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'ready')];
      expect(canSimulateStep(plan, '1')).toBe(false);
    });

    it('returns false if dependencies are not confirmed', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'ready'), createStep('2', 'pending', ['1'])];
      expect(canSimulateStep(plan, '2')).toBe(false);
    });
  });

  describe('canExecuteStep', () => {
    it('returns true if step is ready', () => {
      const plan = createBasePlan();
      const step = createStep('1', 'ready');
      step.simulation = {
        success: true,
        gasEstimate: 21000n,
        gasCostUsd: 0.5,
        simulatedAt: new Date(),
      };
      plan.steps = [step];
      expect(canExecuteStep(plan, '1')).toBe(true);
    });

    it('returns false if step is not ready', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'simulating')];
      expect(canExecuteStep(plan, '1')).toBe(false);
    });
  });

  describe('applyStepUpdate', () => {
    it('returns a new plan with updated step', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'pending')];

      const updated = applyStepUpdate(plan, '1', { status: 'ready' });

      expect(updated).not.toBe(plan); // Should be a new object
      expect(updated.steps[0].status).toBe('ready');
      expect(plan.steps[0].status).toBe('pending'); // Original untouched
    });
  });

  describe('computePlanStatus', () => {
    it('returns complete if all steps confirmed', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'confirmed'), createStep('2', 'confirmed')];
      expect(computePlanStatus(plan)).toBe('complete');
    });

    it('returns failed if any step failed', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'confirmed'), createStep('2', 'failed')];
      expect(computePlanStatus(plan)).toBe('failed');
    });

    it('returns in-progress if steps are mixed and not failed', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'confirmed'), createStep('2', 'pending')];
      expect(computePlanStatus(plan)).toBe('in-progress');
    });
  });

  describe('validatePlan', () => {
    it('returns false if no steps', () => {
      const plan = createBasePlan();
      const res = validatePlan(plan);
      expect(res.valid).toBe(false);
    });

    it('returns false if invalid chainId', () => {
      const plan = createBasePlan();
      const step = createStep('1', 'pending');
      step.chain = 'invalid_chain' as ChainId;
      plan.steps = [step];
      const res = validatePlan(plan);
      expect(res.valid).toBe(false);
    });

    it('detects circular dependencies', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'pending', ['2']), createStep('2', 'pending', ['1'])];
      const res = validatePlan(plan);
      expect(res.valid).toBe(false);
      expect(res.errors).toContain('Circular dependency detected in steps');
    });

    it('returns true for valid plan', () => {
      const plan = createBasePlan();
      plan.steps = [createStep('1', 'pending'), createStep('2', 'pending', ['1'])];
      const res = validatePlan(plan);
      expect(res.valid).toBe(true);
    });
  });
});
