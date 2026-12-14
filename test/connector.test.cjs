const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const { Mitchi } = require('../dist/nodes/Mitchi/Mitchi.node');
const { MitchiApi } = require('../dist/credentials/MitchiApi.credentials');
const { callRest, restRequest } = require('../dist/nodes/Mitchi/rest');
const { createDraft, getChannel, listChannels, postStatus, schedulePost, validateDraft } = require('../dist/nodes/Mitchi/operations');

const channel = { id: 'channel_1', provider: 'threads', state: 'connected' };
const row = { channelIds: [channel.id], title: 'Workflow QA', caption: 'A caption', sourceReference: 'source:row:1', imageId: '' };
const date = { at: '2030-01-15T10:00:00+02:00', timeZone: 'Africa/Cairo' };

function fixture({ publish = true } = {}) {
  const calls = [];
  const saved = new Map();
  const deliveries = [];
  const result = (body, statusCode = 200) => ({ body, statusCode });
  const call = (op, input) => callRest(async (request) => {
    calls.push({ op, request });
    assert.equal(request.disableFollowRedirect, true);
    assert.ok(request.url.startsWith('https://publisher.mitchi.app/v1/'));
    assert.equal(request.qs?.projectKey, undefined);
    assert.equal(request.body?.projectKey, undefined);
    const { qs, body } = request;
    const idempotency = request.headers['Idempotency-Key'];
    const key = `${op}:${idempotency}`;
    const previous = saved.get(key);
    if (previous) {
      if (previous.body !== JSON.stringify(body)) return result({ code: 'IDEMPOTENCY_CONFLICT' }, 409);
      return result(previous.value);
    }
    const remember = (value) => {
      saved.set(key, { body: JSON.stringify(body), value });
      return result(value);
    };
    switch (op) {
      case 'list_channels': return result(qs.cursor ? { items: [channel] } : {
        items: [{ ...channel, id: 'simulation_1', simulation: true }, { ...channel, id: 'unavailable_1', provider: 'tiktok' }], nextCursor: 'next',
      });
      case 'get_channel': return result(channel);
      case 'create_draft': return remember({ id: 'post_1', revision: 2, state: 'draft' });
      case 'get_draft': return result({ id: 'post_1', revision: 2, state: 'draft' });
      case 'validate_draft': return body.expectedRevision === 2
        ? remember({ postId: 'post_1', revision: 2, valid: true, validationToken: 'revision_2' })
        : result({ code: 'STALE_REVISION' }, 409);
      case 'submit_post': {
        if (!publish) return result({ code: 'INSUFFICIENT_SCOPE' }, 403);
        assert.equal(body.mode, 'schedule');
        assert.equal(body.expectedRevision, 2);
        assert.equal(body.validationToken, 'revision_2');
        assert.equal(new Date(body.schedule.at).toISOString(), '2030-01-15T08:00:00.000Z');
        assert.equal(body.schedule.timeZone, 'Africa/Cairo');
        deliveries.push({ id: 'delivery_1', state: 'queued', schedule: body.schedule });
        return remember({ id: 'submission_1', postId: 'post_1', postRevision: 2, deliveryIds: ['delivery_1'] });
      }
      case 'list_deliveries': return result({ items: deliveries });
      default: throw new Error('Unexpected operation');
    }
  }, op, input);
  return { call, calls, deliveries };
}

test('loads the packaged node and credential types and pairs output with its input', async () => {
  const mitchi = new Mitchi();
  const credential = new MitchiApi();
  assert.equal(mitchi.description.name, 'mitchi');
  assert.equal(credential.name, mitchi.description.credentials[0].name);
  assert.equal(credential.properties[0].typeOptions.password, true);
  assert.equal(credential.test.request.method, 'GET');
  assert.equal(credential.test.request.url, 'https://publisher.mitchi.app/v1/channels');
  assert.equal(credential.test.request.disableFollowRedirect, true);
  assert.deepEqual(credential.authenticate.properties, {
    headers: { Authorization: '=Bearer {{$credentials.apiKey.trim()}}' },
  });
  const [[item]] = await mitchi.execute.call({
    getInputData: () => [{ json: {} }],
    getNodeParameter: () => 'listChannels',
    helpers: { httpRequestWithAuthentication: async (type) => {
      assert.equal(type, credential.name);
      return { statusCode: 200, body: { items: [channel] } };
    } },
  });
  assert.deepEqual(item, { json: { items: [channel] }, pairedItem: { item: 0 } });
});

test('paginates connected channels and creates exactly one draft from an unchanged source row', async () => {
  const { call, calls } = fixture();
  assert.deepEqual(await listChannels(call), [channel]);
  assert.deepEqual(await getChannel(call, channel.id), channel);
  const first = await createDraft(call, row);
  assert.deepEqual(await createDraft(call, row), first);
  await assert.rejects(() => createDraft(call, { ...row, caption: 'Replaced caption' }), { code: 'IDEMPOTENCY_CONFLICT' });
  const writes = calls.filter(({ op }) => op === 'create_draft');
  assert.equal(new Set(writes.map(({ request }) => request.headers['Idempotency-Key'])).size, 1);
  assert.deepEqual(writes[0].request.body.targets, [{ channelId: channel.id, settings: { provider: 'threads' } }]);
});

test('validates a revision, repeats a schedule receipt and reads queued delivery status', async () => {
  const { call, deliveries } = fixture();
  const input = { postId: 'post_1', expectedRevision: 2, sourceReference: row.sourceReference };
  const validation = await validateDraft(call, input);
  await assert.rejects(() => validateDraft(call, { ...input, expectedRevision: 1, sourceReference: 'stale' }), { code: 'STALE_REVISION' });
  const schedule = { ...input, ...date, validationToken: validation.validationToken };
  const submission = await schedulePost(call, schedule);
  assert.deepEqual(await schedulePost(call, schedule), submission);
  assert.equal(deliveries.length, 1);
  assert.deepEqual((await postStatus(call, input.postId)).deliveries, deliveries);
  await assert.rejects(() => schedulePost(call, { ...schedule, at: '2030-01-15T11:00:00+02:00' }), { code: 'IDEMPOTENCY_CONFLICT' });
});

test('rejects malformed inputs, rejects draft-only scheduling and hides upstream secrets', async () => {
  const { call, deliveries } = fixture({ publish: false });
  const input = { postId: 'post_1', expectedRevision: 2, sourceReference: row.sourceReference, validationToken: 'revision_2', ...date };
  await assert.rejects(() => schedulePost(call, input), { code: 'INSUFFICIENT_SCOPE' });
  await assert.rejects(() => schedulePost(call, { ...input, at: '2030-01-15T10:00:00' }), /UTC offset|numeric offset/);
  await assert.rejects(() => schedulePost(call, { ...input, timeZone: 'Plot/Twist' }), /IANA time zone/);
  assert.throws(() => restRequest('get_draft', { postId: '../../scope' }), /resource ID/);
  assert.equal(deliveries.length, 0);
  await assert.rejects(() => callRest(async () => { throw new Error('fake_sensitive_token'); }, 'list_channels'), (error) => error.code === 'UNKNOWN_OUTCOME' && !error.message.includes('fake_sensitive_token'));
  await assert.rejects(() => callRest(async () => ({ statusCode: 401 }), 'list_channels'), { code: 'UNAUTHORIZED' });
  const upstreamSecret = 'synthetic-test-header';
  for (const response of [
    () => { throw new Error(upstreamSecret); },
    async () => ({ statusCode: 302, body: { message: upstreamSecret } }),
    async () => ({ statusCode: 403, body: { code: upstreamSecret, message: upstreamSecret } }),
  ]) {
    await assert.rejects(() => callRest(response, 'list_channels'), (error) => {
      assert.doesNotMatch(error.message, /synthetic-test-header/);
      assert.equal(error.cause, undefined);
      return true;
    });
  }
});

test('the native MCP example is inactive, has no embedded credentials and gates scheduling', () => {
  const file = readFileSync(new URL('../examples/mitchi-draft-via-mcp.json', `file://${__filename}`), 'utf8');
  const workflow = JSON.parse(file);
  assert.equal(workflow.active, false);
  assert.equal(workflow.nodes.some((node) => node.credentials), false);
  const approval = workflow.nodes.find((node) => node.name === 'Approved Source Row');
  assert.match(approval.parameters.jsCode, /approved: false/);
  assert.match(approval.parameters.jsCode, /scheduleApproved: false/);
  for (const node of workflow.nodes.filter((node) => node.parameters.endpointUrl)) {
    assert.equal(node.parameters.endpointUrl, 'https://mcp.mitchi.app/');
  }
  const [trueBranch, falseBranch] = workflow.connections['Schedule Approved?'].main;
  assert.equal(trueBranch[0].node, 'Schedule Validated Revision');
  assert.equal(falseBranch[0].node, 'Get Post');
});
