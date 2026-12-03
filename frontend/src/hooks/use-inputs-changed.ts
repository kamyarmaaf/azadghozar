import { useState } from 'react';

/**
 * Guard a same-component state reset when query inputs change. Reset during
 * render so children never receive the previous query's data for one frame;
 * effects can focus on starting/cancelling I/O and applying async results.
 * Call unconditionally, then use the boolean to guard only React state setters.
 */
export function useInputsChanged(inputs: readonly unknown[]): boolean {
  const [previous, setPrevious] = useState<readonly unknown[] | null>(null);
  if (previous === null || previous.length !== inputs.length || inputs.some((value, index) => !Object.is(value, previous[index]))) {
    setPrevious(inputs);
    return true;
  }
  return false;
}
