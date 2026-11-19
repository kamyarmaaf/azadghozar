/** Bound both the fetch and response body, while respecting caller cancellation. */
export async function withRequestTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  parentSignal?: AbortSignal | null,
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort(parentSignal?.reason);
  if (parentSignal?.aborted) cancel();
  else parentSignal?.addEventListener('abort', cancel, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await operation(controller.signal);
  } catch (error) {
    if (timedOut) throw new Error('پاسخ سرور بیش از حد طول کشید؛ لطفاً دوباره تلاش کنید.');
    if (!controller.signal.aborted && error instanceof TypeError) {
      throw new Error('ارتباط با سرور برقرار نشد. چند لحظه بعد دوباره تلاش کنید.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', cancel);
  }
}
