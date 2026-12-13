import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accumulateOllamaNdjsonLine,
  selectOllamaNumCtx,
  type OllamaChatState,
} from '../src/extractors/aiProviders.js';

test('selectOllamaNumCtx scales context window cleanly with prompt size, images, and env override', () => {
  const prev = process.env.OLLAMA_NUM_CTX;
  try {
    delete process.env.OLLAMA_NUM_CTX;
    assert.equal(selectOllamaNumCtx(4000, false), 8192);
    assert.equal(selectOllamaNumCtx(20000, false), 12288);
    assert.equal(selectOllamaNumCtx(35000, false), 16384);
    assert.equal(selectOllamaNumCtx(12000, true), 12288);

    process.env.OLLAMA_NUM_CTX = '10240';
    assert.equal(selectOllamaNumCtx(4000, false), 10240);
  } finally {
    if (prev === undefined) delete process.env.OLLAMA_NUM_CTX;
    else process.env.OLLAMA_NUM_CTX = prev;
  }
});

test('accumulateOllamaNdjsonLine aggregates streamed chunks, thinking, token counts, and errors', () => {
  const state: OllamaChatState = { content: '', thinking: '', response: '' };

  assert.equal(
    accumulateOllamaNdjsonLine(state, JSON.stringify({ message: { content: '{"title":' } })),
    true
  );
  assert.equal(
    accumulateOllamaNdjsonLine(state, JSON.stringify({ message: { content: '"Brownies"}' } })),
    true
  );
  assert.equal(
    accumulateOllamaNdjsonLine(
      state,
      JSON.stringify({
        done: true,
        done_reason: 'stop',
        prompt_eval_count: 1500,
        eval_count: 420,
      })
    ),
    false
  );
  assert.equal(accumulateOllamaNdjsonLine(state, ''), false);
  assert.equal(accumulateOllamaNdjsonLine(state, 'not json'), false);

  assert.equal(state.content, '{"title":"Brownies"}');
  assert.equal(state.done_reason, 'stop');
  assert.equal(state.prompt_eval_count, 1500);
  assert.equal(state.eval_count, 420);

  accumulateOllamaNdjsonLine(state, JSON.stringify({ error: 'model crashed' }));
  assert.equal(state.error, 'model crashed');
});
