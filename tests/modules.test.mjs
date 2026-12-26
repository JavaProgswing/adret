import test from 'node:test';
import assert from 'node:assert/strict';
import {MODULES,normalizeRoute,activeModule,navigationModules} from '../src/lib/modules.mjs';
test('all pages have a distinct purpose and a next action',()=>{assert.equal(new Set(MODULES.map(m=>m.id)).size,MODULES.length);for(const m of MODULES){assert.ok(m.purpose.length>20);assert.ok(m.next.length>10);assert.equal(normalizeRoute(m.id),m.id);}});
test('legacy links land in the right module and keep navigation selected',()=>{for(const route of ['insights','daily-detail','activity','focus-activity','focus-accountability','reminders'])assert.equal(activeModule(route),'focus');assert.equal(activeModule('schedule'),'plan');assert.equal(normalizeRoute('harbor'),'assistant');assert.equal(normalizeRoute('unknown'),'today');});
test('optional navigation can be hidden without hiding core workflows',()=>{const ids=navigationModules(['network','today']).map(m=>m.id);assert.equal(ids.includes('network'),false);assert.equal(ids.includes('today'),true);assert.equal(ids.includes('focus'),true);});
