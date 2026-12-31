import { atTill, basketLimit, groceries, martLocal, type Receipt } from '@worldsandbox/world-schema';
import { inMart } from './regions/mongkok-mart';
import { showToast } from './ui/components';
import type { PlayerLifeStore } from './life';
import type { WorldNetClient } from './net';

type Point={x:number;z:number};
function station(p:Point){
  const {u,v}=martLocal(p.x,p.z);
  if(atTill(u,v))return 'till';
  if(v< -5.58&&u<.28)return groceries[2];
  if(v< -1.72&&v> -6.42&&u< -1.3)return groceries[0];
  if(v< -3.01&&u>1.31)return groceries[1];
  if(Math.abs(u)<1.32&&v< -2.06&&v> -5.57)return groceries[3];
}

export class MartShopping {
  private basket: (typeof groceries[number])[]=[];
  private pending='';
  private retryAt=0;
  private hint=document.getElementById('martHint')!;
  private previous='';
  constructor(private life:PlayerLifeStore,private net:WorldNetClient){}
  private get total(){return this.basket.reduce((sum,item)=>sum+item.price,0);}
  receipt(result:Receipt){
    if(!this.pending||this.pending!==result.order)return;
    this.pending='';
    if(result.error||!result.life){showToast(result.error||'结账失败');return;}
    if(this.life.applyMartReceipt(result.life)){
      showToast(`多谢惠顾！${this.basket.length} 件已放入背包，余额 ${result.life.coins} 游戏币`,3000);
    }else showToast('订单已结算，请重新进入核对背包');
    this.basket=[];
  }
  key(code:string,p:Point,online:boolean){
    if(!inMart(p.x,p.z)||!['KeyG','KeyR'].includes(code))return false;
    const spot=station(p);
    if(!this.pending&&code==='KeyR'){
      const last=this.basket.pop();if(last)showToast(`已放回${last.name}`,1000);
    }else if(code==='KeyG'&&spot==='till'&&this.basket.length){
      if(!online){showToast('结账需要连接世界服务器，尚未扣款');return true;}
      if(this.pending&&performance.now()<this.retryAt)return true;
      this.pending ||= `${Date.now()}-${crypto.getRandomValues(new Uint32Array(2)).join('-')}`;
      this.retryAt=performance.now()+6000;
      this.net.checkoutMart(this.pending,this.basket.map(g=>g.id));
    }else if(!this.pending&&code==='KeyG'&&spot&&spot!=='till'){
      if(this.basket.length>=basketLimit)showToast(`购物篮最多放 ${basketLimit} 件`);
      else {this.basket.push(spot);showToast(`已选 ${spot.name}  ·  去门边收银台结账`,1300);}
    }
    return true;
  }
  update(p:Point,local:boolean,hud:boolean,online:boolean){
    const inside=local&&inMart(p.x,p.z);
    this.hint.hidden=!inside||!hud;
    if(!inside&&!this.pending&&this.basket.length){this.basket=[];showToast('已离店，未结账商品已放回');}
    if(this.hint.hidden)return;
    const spot=station(p),n=this.basket.length;
    const lines:[string,string][]=[];
    if(this.pending){
      if(performance.now()<this.retryAt)lines.push(['','正在结账…']);
      else if(spot==='till'&&online)lines.push(['G','重新核对订单']);
      else lines.push(['','订单待核对 · 联机后回收银台确认']);
    }else{
      if(spot==='till'){
        lines.push(['',n?`余额 ${this.life.getState().coins} 游戏币`:'欢迎光临，请到货架选购']);
        if(n)lines.push(['G',online?`确认支付 ${this.total} 游戏币`:'结账需联网']);
      }else if(spot)lines.push(['G',`选取${spot.name} · ${spot.price} 游戏币`]);
      else lines.push(['',n?'到门边收银台结账':'靠近货架选购']);
      if(n)lines.push(['R',`放回${this.basket[n-1].name}`]);
    }
    const summary=n?`购物篮 ${n} 件 · ${this.total} 游戏币`:'';
    const key=summary+JSON.stringify(lines);
    if(this.previous===key)return;
    this.previous=key;this.hint.replaceChildren();
    if(summary){const text=document.createElement('span');text.textContent=summary;this.hint.append(text);}
    for(const [shortcut,label] of lines){
      const item=document.createElement('span');
      if(shortcut){const k=document.createElement('kbd');k.textContent=shortcut;item.append(k);}
      item.append(label);this.hint.append(item);
    }
  }
}
