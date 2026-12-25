// One finite element analysis off the UI thread.
import { solve, type FeaJob } from './fea/solve';

onmessage = (e: MessageEvent<FeaJob>) => postMessage(solve(e.data));
