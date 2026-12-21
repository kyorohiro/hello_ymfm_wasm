// SPDX-License-Identifier: BSD-3-Clause
export function okiRhythm(early,alternating,tempo=96,fm=0,nextTempo,gates=192,fmMasks,offset=0){
  const hit=early?'NOTE 13, 1':'NOTE 12, 1';
  const rhythm=[...Array(8).fill(hit),...Array(5).fill('REST 1'),...Array(4).fill(hit)];
  const channels=Array.isArray(fm)?fm:Array.from({length:fm},(_,i)=>i+1);
  const offsets=Array.isArray(offset)?offset:channels.map(()=>offset);
  const tracks=channels.map((channel,i)=>[
    'TRACK FM'+channel,'INSTR 0','OCTAVE 3','GATE '+(Array.isArray(gates)?gates[i]:gates),
    ...(offsets[i]?['TOGGLE_TABLE','REST '+(offsets[i]/2),'TOGGLE_TABLE']:[]),
    ...rhythm.map((row,beat)=>(fmMasks?fmMasks[beat]&(1<<i):row===hit)?'NOTE '+(13+i)+', 1':'REST 1'),'END'
  ]).flat();
  return tracks.concat((alternating?[0,1]:[0]).flatMap(voice=>[
    'TRACK OKI'+(voice+1),...(voice?[]:['TEMPO '+tempo]),'INSTR 1',
    ...rhythm.flatMap((row,i)=>[
      ...(!voice && i===4 && nextTempo?['TEMPO '+nextTempo]:[]),
      alternating && (i<8?i:i-5)%2!==voice?'REST 1':row
    ]),'END'
  ])).join('\n');
}
