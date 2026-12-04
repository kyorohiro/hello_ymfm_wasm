// SPDX-License-Identifier: BSD-3-Clause
const continuous=new WeakMap();
export function registerContinuousDriver(buffer, factory) {continuous.set(buffer, factory);}
export function useContinuousDriver(parser,buffer){
  const factory=continuous.get(buffer);
  if(!factory)return parser;
  const reset=parser.reset.bind(parser);
  let next,events,index;
  parser.header={...parser.header,totalSamples:0};
  parser.reset=()=>{reset();next=factory();events=[];index=0;};
  parser.step=()=>{if(index===events.length){events=next();index=0;}return events[index++];};
  parser.reset();return parser;
}
