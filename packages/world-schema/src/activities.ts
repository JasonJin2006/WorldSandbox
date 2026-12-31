import {places} from './exploration.js';
export type ActivityKind='race'|'hunt';
export type ActivityPhase='lobby'|'countdown'|'playing'|'results';
export interface Contestant {id:string;name:string;ready:boolean;score:number;time?:number}
export interface Activity {
  reverse?:boolean;id:string;host:string;region:string;kind:ActivityKind;phase:ActivityPhase;
  people:Contestant[];start:number;end:number;found:Record<string,string>;outcome:string;
}
export type ActivityCommand={kind:'list'|'leave'|'ready'|'start'|'again'}|{kind:'create';game:ActivityKind}|{kind:'join';id:string}|{kind:'collect';id:string};
export type ActivityEvent={now:number;mine?:Activity;open:Activity[];notice?:string};
export const campus='cn-bj-tsinghua';
export const games={race:'林荫道竞速',hunt:'城市寻宝'};
export const startingLine={name:'二校门站',x:0,z:-26,radius:12};
export const course=[
  {name:'林荫道南段',x:0,z:-82,radius:10},
  {name:'清华学堂路口',x:26,z:-128,radius:12},
  {name:'中央草坪',x:0,z:-201,radius:13},
  {name:'大礼堂南侧',x:-2,z:-269,radius:16},
];
export function treasures(region:string){return places.filter(p=>p.region===region);}
export const timeLimit={race:120,hunt:300};
export const capacity={race:2,hunt:6};
export function distance(a:{x:number;z:number},b:{x:number;z:number}){return Math.hypot(a.x-b.x,a.z-b.z);}

export function raceRoute(reverse=false){
  const route=[startingLine,...course];
  if(reverse)route.reverse();
  return {start:route[0],gates:route.slice(1)};
}
