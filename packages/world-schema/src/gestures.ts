// Seconds on screen, independent of the underlying clip's loop length.
export const gestures={
  wave:['挥手',2.4],clap:['鼓掌',4.8],laugh:['大笑',9.8],shrug:['耸肩',2],point:['指向',2.8],talk:['交谈',10.3],
  look_around:['环顾',6.4],phone_talk:['打电话',12],texting:['看手机',10],pick_up:['弯腰拾取',9.6],
  seated:['坐下',30],sit_talk:['坐着聊天',15],lean:['倚靠',6.8],dance:['跳舞',18.6],
} as const;
export type Gesture=keyof typeof gestures;
export const isGesture=(key:unknown):key is Gesture=>typeof key==='string'&&Object.hasOwn(gestures,key);
export const paired={talk:'面对面聊天',dance:'一起跳舞',wave:'挥手合影',practice:'推防练习'} as const;
export type PairAction=keyof typeof paired;
export const socialRange=6;
export type SocialRequest={kind:'push'|'guard';active:boolean;yaw:number}|{kind:'play';action:Gesture}|{kind:'stop'}|{kind:'invite';target:string;action:PairAction}|{kind:'reply';invite:string;accept:boolean};
export type SocialNotice={message:string}|{invite:string;name:string;action:PairAction;until:number};
