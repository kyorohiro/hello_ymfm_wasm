// SPDX-License-Identifier: BSD-3-Clause
import {readPreset} from './preset.js';
import {createGameboyChannelBank} from './channel_bank.js?v=dmg-vgm-manual-1';

export const autoPath='/presets/auto.dmg.json';
export const channelPaths=Array.from({length:4},(_,i)=>'/presets/ch'+(i+1)+'.dmg.json');

export function channelPreset(value,ch){
  const preset=readPreset(value);
  const target=createGameboyChannelBank(preset)[ch];
  if(!target||target.source!==preset.source)
    throw Error('CH'+(ch+1)+' needs a '+target?.source+' preset.');
  return target;
}

// Send only controls belonging to this hardware voice. A portable preset
// also contains settings for the two other sources, and a document name.
export function channelDisplay(current,value,ch){
  const next=readPreset(current),target=channelPreset(value,ch);
  next[target.source]=target[target.source];
  next.pan=target.pan;
  return next;
}

// Populate only brand new cassettes. The editable Auto/CH files are created
// on first write so a stock CH file cannot override a restored common sound.
export function addStarterPresets(project){
  const bank=createGameboyChannelBank(project.settings);
  project.importFiles([[0,'Pulse'],[2,'Wave'],[3,'Noise']].map(([ch,name])=>({
    path:'/presets/'+name+'.dmg.json',type:'text',
    data:JSON.stringify({...bank[ch],name},null,2)+'\n'
  })));
}
