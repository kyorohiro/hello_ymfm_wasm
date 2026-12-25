// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {outputEngine,outputTrace,measure} from './output.mjs';

for(const rate of [32768,44100,48000]){
  test('CH2 park, resumed pulse, DAC cut and end cleanup at '+rate+' Hz',async()=>{
    const engine=await outputEngine(rate);
    try{
      const render=(duty,mode,legend=false)=>measure(engine,outputTrace(legend,duty,mode));
      for(let d=0;d<4;d++){
        const rest=render(d,'rest');
        assert(rest.before.ac>0.15&&rest.after.ac>0.15);
        assert(Math.abs(rest.during.mean-[0.1875,0.125,0,-0.125][d])<0.0001);
        assert(rest.during.ac<0.021);
        assert.deepEqual(render(d,'cut').during,{mean:0,ac:0,peak:0});
        assert(render(d,'hold').during.ac>0.15);
      }
      const rest=render(2,'rest'),end=render(2,'end'),late=render(2,'late',true);
      const expected={32768:0,44100:0.00229827,48000:0.01974076};
      assert(Math.abs(rest.during.ac-expected[rate])<1e-6);
      assert.deepEqual(end.during,rest.during);
      assert.deepEqual(late.during,rest.during);
      assert(end.after.ac<0.021);
      const cleanup=render(2,'end',true);
      for(const w of [cleanup.during,late.tail]){
        assert(w.mean>0.245&&w.mean<0.247&&w.ac<0.001);
      }
    }finally{engine.dispose();}
  });
}
