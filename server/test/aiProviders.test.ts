import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accumulateOllamaNdjsonLine,
  buildOllamaOomRetryPlan,
  isOllamaOutOfMemoryError,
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

test('isOllamaOutOfMemoryError detects CUDA/VRAM allocation failures and ignores unrelated errors', () => {
  assert.equal(
    isOllamaOutOfMemoryError(
      500,
      'llama-server startup failed: cudaMalloc failed: out of memory\nerror loading model: unable to allocate CUDA0 buffer'
    ),
    true
  );
  assert.equal(
    isOllamaOutOfMemoryError(500, 'ggml_backend_buft_alloc_buffer_n_default: failed to allocate CUDA0 buffer'),
    true
  );
  assert.equal(isOllamaOutOfMemoryError(400, 'model does not support think=false'), false);
  assert.equal(isOllamaOutOfMemoryError(404, 'model not found'), false);
  assert.equal(isOllamaOutOfMemoryError(500, 'internal server timeout'), false);
});

test('buildOllamaOomRetryPlan produces partial-GPU then CPU-only profiles with clamped numCtx', () => {
  assert.deepEqual(buildOllamaOomRetryPlan(12288), [
    {
      label: 'reduced context + partial GPU offload (num_gpu=24)',
      numCtx: 6144,
      numGpu: 24,
    },
    {
      label: 'CPU-only fallback (num_gpu=0)',
      numCtx: 4096,
      numGpu: 0,
    },
  ]);

  assert.deepEqual(buildOllamaOomRetryPlan(3072), [
    {
      label: 'reduced context + partial GPU offload (num_gpu=24)',
      numCtx: 3072,
      numGpu: 24,
    },
    {
      label: 'CPU-only fallback (num_gpu=0)',
      numCtx: 3072,
      numGpu: 0,
    },
  ]);
});
