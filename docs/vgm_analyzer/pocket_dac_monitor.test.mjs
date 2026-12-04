// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePocketDacLog,fillDacWindow} from './pocket_dac_monitor.js';

test('DAC scopes hold each byte independently, including on backward seek',()=>{
  const [left,right]=parsePocketDacLog('tick,side,value\r\n1,L,192\r\n1,R,64\r\n1,L,160\r\n4,R,128\r\n');
  const output=new Float64Array(4);
  fillDacWindow(right,5,output);
  assert.deepEqual([...output],[-.1,-.1,0,0]);
  fillDacWindow(left,2,output);
  assert.deepEqual([...output],[0,0,.05,.05]);
  assert.throws(()=>parsePocketDacLog('tick,side,value\n2,L,255\n1,L,0'));
  assert.throws(()=>parsePocketDacLog('tick,side,value\n0,R,256'));
});
