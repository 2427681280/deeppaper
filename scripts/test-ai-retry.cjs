const assert = require('node:assert/strict');
const { AiService } = require('../dist-electron/main/ai-service.js');

const config = {
  aiEnabled: true,
  apiKey: 'test-key',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-reasoner',
};

function successfulResponse(payload) {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
  };
}

async function testReasoningRetry() {
  const requests = [];
  global.fetch = async (_url, init) => {
    requests.push(JSON.parse(init.body));
    if (requests.length === 1) {
      return successfulResponse({
        choices: [{
          finish_reason: 'length',
          message: { content: '', reasoning_content: 'thinking' },
        }],
      });
    }
    return successfulResponse({
      choices: [{ finish_reason: 'stop', message: { content: 'OK' } }],
    });
  };

  await new AiService().test(config);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].max_tokens, 2048);
  assert.equal(requests[1].max_tokens, 4096);
}

async function testEmptyJsonRetry() {
  const requests = [];
  global.fetch = async (_url, init) => {
    requests.push(JSON.parse(init.body));
    if (requests.length === 1) {
      return successfulResponse({
        choices: [{ finish_reason: 'stop', message: { content: null } }],
      });
    }
    return successfulResponse({
      choices: [{
        finish_reason: 'stop',
        message: {
          content: JSON.stringify({ innovation: 'I', method: 'M', overview: 'O' }),
        },
      }],
    });
  };

  const result = await new AiService().summarize(config, 'paper');
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0].response_format, { type: 'json_object' });
  assert.equal('response_format' in requests[1], false);
  assert.equal(requests[0].max_tokens, 8192);
  assert.equal(requests[1].max_tokens, 16384);
  assert.equal(result.innovation, 'I');
}

async function testLongDocumentSummary() {
  const requests = [];
  global.fetch = async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return successfulResponse({
      choices: [{
        finish_reason: 'stop',
        message: {
          content: JSON.stringify({ innovation: 'I', method: 'M', overview: 'O' }),
        },
      }],
    });
  };

  const result = await new AiService().summarizeDocument(config, 'A'.repeat(46_000), 'Long paper');
  assert.equal(requests.length, 3);
  assert.equal(result.overview, 'O');
}

(async () => {
  await testReasoningRetry();
  await testEmptyJsonRetry();
  await testLongDocumentSummary();
  console.log('DeepSeek retry regression tests passed.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
