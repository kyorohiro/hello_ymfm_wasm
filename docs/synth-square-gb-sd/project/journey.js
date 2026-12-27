// SPDX-License-Identifier: BSD-3-Clause
// Original FFL2 sketches. Expand the compact bar notation once at creation.
// Octaves are driver values (Wave sounds one octave below Pulse).
const field={
  title:'Field · Across the Spillway',tempo:108,beats:4,
  lead:[
    'F#3:18 A3:6 E3:12 D3:12 A2:24 R:12 D3:12',
    'B2:18 D3:6 G3:24 F#3:12 E3:12 D3:24',
    'C#3:12 E3:12 A3:36 G3:12 E3:12 C#3:12',
    'D3:36 A2:12 B2:24 R:24',
    'F#3:18 A3:6 E3:12 D3:12 B3:24 A3:12 F#3:12',
    'G3:36 B2:12 D3:18 E3:6 F#3:24',
    'E3:12 G3:12 B3:12 A3:12 G3:18 E3:6 C#3:24',
    'D3:48 R:12 A2:12 C#3:12 E3:12'
  ],
  answer:[
    'R:24 A2:12 F#2:12 D2:12 F#2:12 A2:24',
    'G2:24 R:12 B2:12 D3:24 B2:24',
    'A2:24 C#3:12 E3:12 R:12 C#3:12 A2:24',
    'F#2:24 D2:24 G2:12 B2:12 D3:12 E3:12',
    'D3:24 A2:24 F#3:24 D3:24',
    'B2:24 D3:24 G2:12 B2:12 D3:24',
    'G2:24 D3:24 E3:24 A2:24',
    'A2:12 F#2:12 D2:12 F#2:12 A2:24 R:24'
  ],
  bass:[
    'D2:36 A1:12 D2:24 F#2:24','G1:36 D2:12 G2:24 D2:24',
    'A1:36 E2:12 A2:24 E2:24','B1:24 F#2:24 G1:24 A1:24',
    'B1:36 F#2:12 B2:24 A2:24','G1:36 D2:12 G2:24 F#2:24',
    'E2:24 B1:24 A1:24 C#2:24','D2:36 A1:12 D2:24 A1:24'
  ]
};

const battle={
  title:'Battle · Countercharge',tempo:148,beats:4,
  lead:[
    'R:12 B2:6 E3:6 G3:18 F#3:6 E3:12 B2:12 D3:12 E3:12',
    'G3:12 A3:12 F#3:24 R:12 D3:12 A2:12 D3:12',
    'E3:18 G3:6 B3:12 G3:12 E3:12 D3:12 C3:24',
    'D#3:12 F#3:12 B2:12 R:12 B3:18 A3:6 F#3:24',
    'G3:12 E3:12 B2:12 E3:12 A3:18 G3:6 E3:24',
    'C4:18 B3:6 A3:12 E3:12 G3:24 E3:12 C3:12',
    'F#3:12 A3:12 C4:12 A3:12 B3:24 D#3:24',
    'E3:36 R:12 G3:12 F#3:12 D#3:12 B2:12'
  ],
  answer:[
    'E2:6 B2:6 G2:6 B2:6 E2:6 B2:6 G2:6 B2:6 R:12 G2:12 B2:24',
    'D3:24 A2:12 D3:12 F#3:12 E3:12 D3:24',
    'C2:6 G2:6 E2:6 G2:6 C2:6 G2:6 E2:6 G2:6 C3:24 G2:24',
    'B2:24 R:12 D#3:12 F#3:24 D#3:24',
    'B2:24 G2:24 C3:24 B2:24','E3:24 C3:24 R:12 G2:12 C3:24',
    'D3:24 F#3:24 D#3:24 B2:24','B2:12 G2:12 E2:12 B2:12 E3:24 R:24'
  ],
  bass:['E1 B1 E2','D1 A1 D2','C1 G1 C2','B1 F#2 B2','A1 E2 A2','C1 G1 C2','B1 F#2 B2','E1 B1 E2']
    .map(chord=>{
      const [root,fifth,high]=chord.split(' ');
      return `${root}:12 ${root}:6 R:6 ${high}:12 ${fifth}:12 ${root}:18 ${root}:6 ${fifth}:12 ${high}:12`;
    })
};

const town={
  title:'Town · Lantern Market',tempo:80,beats:3,
  lead:[
    'A2:12 C3:12 G3:18 F3:6 E3:24','D3:36 C3:12 A2:24',
    'A#2:12 D3:12 F3:24 D3:12 A#2:12','G2:36 R:12 E2:12 G2:12',
    'A2:12 C3:12 A3:18 G3:6 F3:24','E3:24 C3:12 A2:12 G2:24',
    'A#2:12 A2:12 G2:12 C3:12 E3:12 D3:12','F3:36 R:12 C3:12 G2:12'
  ],
  answer:[
    'R:24 A2:12 C3:12 G2:24','R:24 F2:12 A2:12 D3:24',
    'R:24 A#2:12 F2:12 A#2:24','E2:12 G2:12 C3:24 R:24',
    'R:24 F3:12 C3:12 A2:24','R:24 E2:12 G2:12 C3:24',
    'D2:24 G2:24 A#2:24','A2:12 G2:12 F2:24 R:24'
  ],
  bass:[
    'F1:24 C2:24 E2:24','D2:36 A1:12 F1:24','A#1:24 F2:24 D2:24','C2:36 G1:12 C2:24',
    'F1:24 A1:24 C2:24','A1:36 E2:12 C2:24','G1:24 D2:24 C2:24','F1:36 C2:12 F2:24'
  ]
};

function score(song,part,setup){
  const lines=['; '+song.title+' / '+part,...setup,'again:'];
  for(const [i,bar] of song[part].entries()){
    lines.push('; Bar '+(i+1));
    let total=0,octave;
    for(const token of bar.split(' ')){
      const [key,length]=token.split(':');
      total+=Number(length);
      if(key==='R')lines.push('REST '+length);
      else{
        if(octave!==key.at(-1))lines.push('OCTAVE '+(octave=key.at(-1)));
        lines.push('NOTE '+key.slice(0,-1)+', '+length);
      }
    }
    if(total!==24*song.beats)throw Error(song.title+' '+part+' bar '+(i+1));
  }
  return [...lines,'JUMP again'].join('\n');
}

// One cell is a sixteenth note. Pulse MIDI 36 is driver C0. The same
// register period on Wave already sounds one octave lower.
function grid(bar){
  const cells=[];
  for(const token of bar.split(' ')){
    const [key,length]=token.split(':');
    cells.push(key==='R'?'.':key.slice(0,-1)+(Number(key.at(-1))+2));
    cells.push(...Array(Number(length)/6-1).fill('-'));
  }
  return cells.map((v,i)=>(i&&i%4===0?'  ':'')+v.padEnd(3)).join(' ').trimEnd();
}

function liveCode(song,answerDuty,leadDuty){
  // One beat spans 12 driver ticks. The wrapper calls PLAY once per VBlank.
  const bpm=60*4194304/70224*song.tempo/(256*12);
  const bars=song.lead.map((_,i)=>{
    const rows=['lead','answer','bass'].map(part=>'    "'+grid(song[part][i])+'"');
    return '  [ // Bar '+(i+1)+'\n'+rows.join(',\n')+'\n  ]';
  });
  return `// ${song.title} · ${song.beats}/4
const gb = await useSoundChip("square-gb");
setBpm(${bpm.toFixed(3)});

gb.setInstrument(CH2, { duty: ${leadDuty}, volume: "melody", vibrato: "shimmer" });
gb.setInstrument(CH1, { duty: ${answerDuty}, volume: "echo", vibrato: "steady" });
gb.setInstrument(CH3, { wave: "round", level: 64, vibrato: "steady" });

// Rows: CH2 lead, CH1 answer, CH3 bass. Four cells per beat.
// A4 = attack, - = hold, . = release. Wave sounds an octave lower.
const bars = [
${bars.join(',\n')}
];

let bar = 0;
liveLoop("journey", async () => {
  const rows = bars[bar].map(row => row.trim().split(/\\s+/));
  if (rows.some(row => row.length !== ${song.beats*4})) {
    throw Error("Expected ${song.beats*4} cells per row in bar " + (bar + 1));
  }
  const channels = [CH2, CH1, CH3];
  for (let step = 0; step < ${song.beats*4}; step++) {
    for (const [i, ch] of channels.entries()) {
      const key = rows[i][step];
      if (key === ".") gb.noteOff(ch);
      else if (key !== "-") gb.noteOn(ch, key);
    }
    await beat(0.25);
  }
  bar = (bar + 1) % bars.length;
});
`;
}

export function journeySongs(){
  return [field,battle,town].map((song,i)=>{
    const answerDuty=song===field?0:1,leadDuty=song===town?2:1;
    return {
      name:['01-field','02-battle','03-town'][i],
      code:liveCode(song,answerDuty,leadDuty),
      parts:{
        1:{base:0x5000,text:score(song,'answer',['DUTY '+answerDuty*64,'VOLUME echo','VIBRATO steady'])},
        2:{base:0x6000,text:score(song,'lead',['TEMPO '+song.tempo,'DUTY '+leadDuty*64,'VOLUME melody','VIBRATO shimmer'])},
        3:{base:0x7000,text:score(song,'bass',['WAVE round','VOLUME $40','VIBRATO steady'])}
      }
    };
  });
}
