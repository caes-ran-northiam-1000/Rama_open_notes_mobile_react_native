import type { VerifyResult } from "./cryptoNotes";

export type PinVerifier = (
  pin: string,
  salt: string,
  expectedHash: string,
  signal: AbortSignal,
) => Promise<VerifyResult>;

export interface PinVerificationController {
  readonly active: boolean;
  submit(pin: string, salt: string, expectedHash: string): Promise<VerifyResult>;
  cancel(): void;
}

interface PendingVerification {
  pin: string;
  salt: string;
  expectedHash: string;
  resolve: (result: VerifyResult | PromiseLike<VerifyResult>) => void;
  reject: (reason?: unknown) => void;
}

interface ActiveVerification {
  id: number;
  controller: AbortController;
  rejectCancellation: () => void;
}

export class PinVerificationBusyError extends Error {
  constructor() {
    super("A PIN verification is already active");
    this.name = "PinVerificationBusyError";
  }
}

function abortError(): Error {
  const error = new Error("PIN verification cancelled");
  error.name = "AbortError";
  return error;
}

export function isPinVerificationAbort(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

/**
 * Single-flight PIN verification. Same-turn submissions coalesce to the newest
 * PIN; once started, a job cannot be replaced until it settles or is cancelled.
 */
export function createPinVerificationController(verify: PinVerifier): PinVerificationController {
  let active: ActiveVerification | null = null;
  let pending: PendingVerification | null = null;
  let scheduled = false;
  let sequence = 0;

  const start = (request: PendingVerification): void => {
    const id = ++sequence;
    const controller = new AbortController();
    const cancellation = new Promise<never>((_resolve, reject) => {
      active = {
        id,
        controller,
        rejectCancellation: () => reject(abortError()),
      };
    });

    const operation = (async (): Promise<VerifyResult> => {
      if (controller.signal.aborted) throw abortError();
      const result = await verify(request.pin, request.salt, request.expectedHash, controller.signal);
      // Fence providers that ignore AbortSignal or finish after cancellation.
      if (active?.id !== id || controller.signal.aborted) throw abortError();
      return result;
    })();

    request.resolve(Promise.race([operation, cancellation]).finally(() => {
      if (active?.id === id) active = null;
    }));
  };

  return {
    get active() {
      return active !== null;
    },

    submit(pin, salt, expectedHash) {
      if (active) return Promise.reject(new PinVerificationBusyError());
      return new Promise<VerifyResult>((resolve, reject) => {
        if (pending) pending.reject(abortError());
        pending = { pin, salt, expectedHash, resolve, reject };
        if (scheduled) return;
        scheduled = true;
        void Promise.resolve().then(() => {
          scheduled = false;
          const request = pending;
          pending = null;
          if (request) start(request);
        });
      });
    },

    cancel() {
      const request = pending;
      pending = null;
      request?.reject(abortError());
      const requestToCancel = active;
      active = null;
      if (!requestToCancel) return;
      requestToCancel.controller.abort();
      requestToCancel.rejectCancellation();
    },
  };
}
