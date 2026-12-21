// SPDX-License-Identifier: BSD-3-Clause
export function okiRhythm(early,alternating){
  const hit=early?'NOTE 13, 1':'NOTE 12, 1';
  const rhythm=[...Array(8).fill(hit),...Array(5).fill('REST 1'),...Array(4).fill(hit)];
  return (alternating?[0,1]:[0]).flatMap(voice=>[
    'TRACK OKI'+(voice+1),...(voice?[]:['TEMPO 96']),'INSTR 1',
    ...rhythm.map((row,i)=>alternating && (i<8?i:i-5)%2!==voice?'REST 1':row),'END'
  ]).join('\n');
}
