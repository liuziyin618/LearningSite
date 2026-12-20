export type TaskDictationQueue = {
  queue: string[];
  index: number;
  revision: number;
  lastCorrect: boolean | null;
};
export type TaskDictationState = TaskDictationQueue & { review?: TaskDictationQueue; reviewStrengthened?: Record<string, number>; reviewExcluded?: string[] };
export type DictationPhase = "review" | "new";

export function taskPhaseDictation(saved: unknown, words: { wordId: string; kind: string }[], phase: DictationPhase): TaskDictationQueue {
  const savedReview = (saved as TaskDictationState | null)?.review;
  const raw = phase === "review" ? savedReview ?? saved : saved;
  const previous = raw as TaskDictationQueue | null;
  const completed = new Set(previous?.queue.slice(0, previous.index) ?? []);
  const excluded = new Set((saved as TaskDictationState | null)?.reviewExcluded ?? []);
  // 原卡片未提交时，其中已学新词再次到期，也可直接听写，保留原新词归属及奖励。
  const ids = words.filter(w => phase === "new" ? w.kind === "new" : (w.kind !== "new" || savedReview?.queue.includes(w.wordId)) && (!excluded.has(w.wordId) || completed.has(w.wordId))).map(w => w.wordId);
  // 兼容升级前的混合队列：分别保留两类词已通过的位置和错词追加。
  if (!raw) return initialTaskDictation(ids);
  const state = raw as TaskDictationQueue;
  const allowed = new Set(ids);
  const queue = state.queue.filter(id => allowed.has(id));
  const index = state.queue.slice(0, state.index).filter(id => allowed.has(id)).length;
  const missing = ids.filter(id => !queue.includes(id));
  const changed = queue.length !== state.queue.length || missing.length > 0;
  return { queue: [...queue, ...missing], index, revision: state.revision + (changed ? 1 : 0), lastCorrect: changed ? null : state.lastCorrect };
}

export function taskPhaseComplete(saved: unknown, words: { wordId: string; kind: string }[], phase: DictationPhase) {
  const state = taskPhaseDictation(saved, words, phase);
  return state.index === state.queue.length;
}

export function initialTaskDictation(wordIds: string[]): TaskDictationState {
  return { queue: [...wordIds], index: 0, revision: 0, lastCorrect: null };
}

export function taskDictationState(saved: unknown, wordIds: string[]): TaskDictationState {
  if (!saved) return initialTaskDictation(wordIds);
  const state = saved as TaskDictationState;
  const missing = wordIds.filter(id => !state.queue.includes(id));
  return missing.length ? { ...state, queue: [...state.queue, ...missing] } : state;
}

export function advanceTaskDictation(state: TaskDictationState, correct: boolean): TaskDictationState {
  if (state.index >= state.queue.length) throw new Error("听写已全部完成");
  return {
    queue: correct ? [...state.queue] : [...state.queue, state.queue[state.index]],
    index: state.index + (correct ? 1 : 0),
    revision: state.revision + 1,
    lastCorrect: correct
  };
}

export function taskDictationComplete(saved: unknown, wordIds: string[]) {
  const state = taskDictationState(saved, wordIds);
  return state.index === state.queue.length;
}
