const test=require('node:test'),assert=require('node:assert/strict');
const orders=require('../electron/services/assistant-orders.cjs');
test('orders are told from questions and writing requests',()=>{
  for(const q of ['shift my train thing a week','put down that i owe sam 200 by sunday','can u get rid of the bike one','push the lab report to friday'])assert.ok(orders.sounds(q),q);
  for(const q of ['what should i study for ct 1','write an email to move the meeting','did i finish the report?','explain hamming code'])assert.ok(!orders.sounds(q),q);
});
test('a reply cannot claim a change nobody confirmed',()=>{
  assert.ok(orders.claims('I have moved the train booking to Friday.','shift my train thing a week'));
  assert.ok(orders.claims('Added to your list.','put down that i owe sam 200'));
  assert.ok(!orders.claims('You have three tasks due.','what is due today'));
});
