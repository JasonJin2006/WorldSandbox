import {places} from './exploration.js';
import type {SkillKey,PlayerLifeState,InventoryItem} from './life.js';

export type Objective='interact'|'ride'|'photo'|'quiz'|'letter';
export interface Question {prompt:string; options:string[]; correct:number; hint:string}
function quiz(question:Question){
  return {...step('thu-school','学堂快答','quiz'),question};
}
// Adapted from the supplied Reboot Tsinghua quest and encounter data.
export const libraryLetters = [
  {label:'翻开手稿，读到最后一页',outcome:'纸页间夹着一张夜宵收据。背面写着：“翻不过去的那一页，明天再读也行。”',
    item:{id:'thu_lamp',name:'老馆台灯徽章',description:'老馆守夜人送的台灯徽章。灯下刻着：明天再读也行。'}},
  {label:'写张回信，夹进手稿',outcome:'你写下“今天从二校门一路走到这里”。守夜人把一片压平的银杏叶放在你的掌心。',
    item:{id:'thu_leaf',name:'老馆银杏书签',description:'给下一位读者留过一张回信。叶脉间还留着一小点墨迹。'}},
] as const;
export function letterReward(index:number):InventoryItem {
  return {...libraryLetters[index].item,category:'souvenir',quantity:1};
}

function step(id:string,label:string,kind:Objective='interact'){
  const place=places.find(p=>p.id===id);
  if(!place)throw Error('Missing quest place: '+id);
  return {place,label,kind};
}
export interface Quest {
  id:string; title:string; client:string; summary:string; reward:number; skill:SkillKey; xp:number;
  steps:(ReturnType<typeof step> & {question?:Question})[];
}
export const quests:Quest[]=[
  {id:'thu-first-day',title:'重启清华园 · 第一封回信',client:'清华园 · 新生手记',summary:'从二校门出发，拍两张校园明信片，在学堂答三题。老馆有一份留给后来人的手稿。',reward:60,skill:'exploration',xp:40,
    steps:[step('thu-gate','拍下报到留影','photo'),
      quiz({prompt:'刚才二校门上的“清华园”三字是谁题写的？',options:['梅贻琦','那桐','梁启超'],correct:1,hint:'题字人是清末的那桐。'}),
      quiz({prompt:'下列哪一组是清华早期的“四大建筑”？',options:['二校门、主楼、六教、清华学堂','工字厅、古月堂、同方部、清华学堂','大礼堂、老图书馆、科学馆、西体育馆'],correct:2,hint:'四座建筑分别与集会、阅读、科学和体育有关。'}),
      quiz({prompt:'同学说去“万人食堂”吃饭，你该找哪块招牌？',options:['观畴园','紫荆园','桃李园'],correct:0,hint:'名字里有一个“畴”字。'}),
      step('thu-hall','拍下大礼堂明信片','photo'),step('thu-library','翻阅老馆手稿','letter')]},
  {id:'campus-post',title:'赶在开场前',client:'清华园 · 学生剧社',summary:'从二校门取走节目单，骑车送到大礼堂南侧。',reward:45,skill:'cycling',xp:35,
    steps:[step('thu-gate','领取节目单'),step('thu-hall','骑车送达节目单','ride')]},
  {id:'market-order',title:'街坊的下午茶',client:'旺角 · 雨記茶檔',summary:'市集摊主订了下午茶。带上茶档预留的外卖袋，送回市集。',reward:30,skill:'exploration',xp:20,
    steps:[step('mk-rain-tea','取预留的外卖袋'),step('mk-market','交给市集摊主')]},
  {id:'canal-postcards',title:'砖墙与水光',client:'阿姆斯特丹 · 明信片编辑部',summary:'为城市明信片拍一对照片，先拍砖房街，再拍运河。照片只存入自己的相册。',reward:50,skill:'photography',xp:30,
    steps:[step('ams-street','拍摄砖房街','photo'),step('ams-canal','拍摄运河畔','photo')]},
];
export interface QuestProgress {id:string;step:number;claimed:boolean}
export type QuestCommand={id:string;kind:'accept'|'advance'|'cancel'|'claim';step:number;choice?:number};
export type QuestReply={message:string;life?:PlayerLifeState};
export function questHere(goal:Quest['steps'][number],region:string,x:number,z:number){
  const p=goal.place;
  return p.region===region&&Math.hypot(x-p.x,z-p.z)<=p.radius;
}
