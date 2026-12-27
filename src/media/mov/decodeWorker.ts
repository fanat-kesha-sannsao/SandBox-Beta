/** Decodes movie frames off the main thread (0.4.0): `work.ts` behind messages. */

import wasmUrl from './prores.wasm?url';
import { FrameWorker, type WorkerAnswer, type WorkerRequest } from './work.ts';

const worker = new FrameWorker(() => fetch(wasmUrl).then((r) => { if (!r.ok) throw new Error('The ProRes decoder could not be loaded'); return r.arrayBuffer(); }));
const scope = self as unknown as { onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null; postMessage(m: WorkerAnswer, transfer?: Transferable[]): void };
// One at a time, in the order they came: an Animation frame changes the one before it.
let last: Promise<unknown> = Promise.resolve();
scope.onmessage = ({ data }) => {
  if ('end' in data) { last = last.then(() => worker.end(data.end)); return; }
  last = last.then(async () => {
    try {
      const frame = await worker.decode(data.frame);
      scope.postMessage({ id: data.id, frame }, [frame.rgba.buffer]);
    } catch (e) {
      scope.postMessage({ id: data.id, error: (e as Error).message || 'The frame could not be decoded' });
    }
  });
};
