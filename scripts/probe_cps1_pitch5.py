# SPDX-License-Identifier: BSD-3-Clause
"""Compare 5.x FM1 key and pitch writes per update with the local Z80."""
import json
from pathlib import Path
import subprocess
import sys
from probe_cps1_vibrato import run

PREVIEW = """
import {PlaybackClock} from './audition-clock.js';
import {eventsForTick} from './dispatch.js';
import {Cps1Score} from './score.js';
const [version,source,tempo]=JSON.parse(process.argv[1]);
const score=new Cps1Score([{slot:'FM1',bytes:Uint8Array.from(source)}],{version});
const clock=new PlaybackClock();
clock.tempo=tempo;
const writes=[];
for(let frame; (frame=clock.advance(score,{live:true}));)
  for(const event of eventsForTick(frame))
    for(const w of event.fmPreview?.writes??[])
      if([8,40,48].includes(w.register))
        writes.push([Math.round(frame.timeMs/clock.updateMs),w.register,w.value]);
console.log(JSON.stringify(writes.filter(w=>w[0]<Number(process.argv[2]))));
"""

# All events end with a selector-1 note or rest (three ticks).
CASES = [
    [[9,3,6,192,13,32,1,45],[46],[1,45],[12,32,45],[12,255,46],
     [13,255,12,128,44],[12,127,45],[1,46],[32],[1,45]],
    [[9,0,33],[12,128,33],[9,8,12,0,34],[35],[9,3,13,1,45],[54],[46],
     [13,64,45],[46],[45]],
    [[9,3,6,0,45],[6,1,45],[6,255,45],[6,128,13,128,46],[13,129,44],
     [27,69,29,97,30,1,1,45],[46],[1,47],[32],[45]],
]


def compare(root, game, version, tempo, notes):
    # Include the boundary fetch so a last gate expiry is visible. A guard REST
    # keeps END cleanup outside both traces. The timer tag occupies one byte.
    track = [b for note in notes for b in note] + [32,23]
    count = 1 + (len(notes)*3*256+tempo-1)//tempo
    if count > 256:
        raise ValueError("Update tag would wrap")
    _, actual = run(root,game,track,tempo,count,keys=True)
    preview = json.loads(subprocess.check_output(
        ['node','--input-type=module','-e',PREVIEW,json.dumps([version,track,tempo]),str(count)],
        cwd=Path(__file__).resolve().parents[1]/'docs/synth-cps1/sequencer'))
    if not actual or actual != preview:
        i = next((n for n,pair in enumerate(zip(actual,preview)) if pair[0]!=pair[1]),min(len(actual),len(preview)))
        raise ValueError((game,tempo,i,actual[i:i+6],preview[i:i+6]))
    print(game,tempo,len(actual),'writes matched',flush=True)


if __name__ == '__main__':
    for game,version in [('qtono2j','5.00'),('megaman','5.02')]:
        for tempo in (128,96,256,32,100):
            for notes in CASES:
                compare(Path(sys.argv[1]),game,version,tempo,notes)
