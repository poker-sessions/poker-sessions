import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { retrying } from '../src/update';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const offline = () => Promise.reject(new TypeError('no connection'));

test('one look is enough when it works', async () => {
  const look = vi.fn(() => Promise.resolve());
  retrying(look, () => true)();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(look).toHaveBeenCalledTimes(1);
});

test('without a connection it tries again, and stops once it works', async () => {
  const look = vi.fn(offline).mockImplementationOnce(offline).mockImplementationOnce(offline).mockImplementationOnce(() => Promise.resolve() as Promise<never>);
  retrying(look, () => true)();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(look).toHaveBeenCalledTimes(3);
});

test('it gives up after a few tries, and does nothing while the app is not in front', async () => {
  const look = vi.fn(offline);
  let front = true;
  const check = retrying(look, () => front);
  check();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(look).toHaveBeenCalledTimes(4);
  front = false;
  check();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(look).toHaveBeenCalledTimes(4);
});

test('a look that never answers does not block the next one', async () => {
  const look = vi.fn(() => new Promise<void>(() => {}));
  const check = retrying(look, () => true);
  check();
  check();
  await vi.advanceTimersByTimeAsync(1000);
  expect(look).toHaveBeenCalledTimes(2);
});
