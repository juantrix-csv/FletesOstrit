import test from 'node:test';
import assert from 'node:assert/strict';

// The settings handler imports the DB module, but these validation checks do not connect.
process.env.POSTGRES_URL ??= 'postgres://unused:unused@localhost:5432/unused';
const { parseSettingValue, resolveSettingKey } = await import('../api/v1/settings/[key].js');

test('assistant payment setting keys resolve to their stored values', () => {
  assert.equal(resolveSettingKey('assistant-juan-job-pay'), 'assistantJuanJobPay');
  assert.equal(resolveSettingKey('assistant-other-driver-job-pay'), 'assistantOtherDriverJobPay');
  assert.equal(resolveSettingKey('assistant-long-distance-rate'), 'assistantLongDistanceRate');
});

test('assistant payment values validate money and percentage limits', () => {
  assert.equal(parseSettingValue('assistantJuanJobPay', 6000), 6000);
  assert.equal(parseSettingValue('assistantOtherDriverJobPay', 0), 0);
  assert.equal(parseSettingValue('assistantLongDistanceRate', 0.045), 0.045);
  assert.equal(parseSettingValue('assistantLongDistanceRate', 1), 1);
  assert.ok(Number.isNaN(parseSettingValue('assistantJuanJobPay', -1)));
  assert.ok(Number.isNaN(parseSettingValue('assistantLongDistanceRate', 1.01)));
  assert.equal(parseSettingValue('assistantJuanJobPay', null), null);
});
